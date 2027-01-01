import { afterEach, describe, expect, it } from 'bun:test';
import { join } from 'node:path';
import { MemoryLogger, useTempDir } from 'dmg-core/testing';
import { REPLACED_CLOSE_MS } from '../../web-app/sign-in/open-sockets';
import { PersonPasses } from '../../web-app/sign-in/person-passes';
import { SIGN_IN_WORDS } from '../../web-app/sign-in/sign-in-words.const';
import { startStand } from '../../web-app/sign-in-stand/telegram-stand';
import { rawGet } from '../../web-app/sign-in-stand/telegram-stand.fixture.test';
import { EXAMPLE_PEOPLE } from '../common/example-people.const';
import { WEB_COOKIE } from '../common/web.const';
import { PAGES_PRODUCT } from './web-product';
import { WebServer } from './web-server';

// Настоящий вход у `WebServer` (`WebProduct.signIn`): те же адреса, что у
// `servePage`, пропуск вошедшего рядом с гостевым.

const tmp = useTempDir('web-server-sign-in-');
const stops: (() => Promise<void> | void)[] = [];

afterEach(async () => {
  for (const stop of stops.splice(0).reverse()) await stop();
});

const ANNA = EXAMPLE_PEOPLE[0]?.uuid ?? '';

const serve = async () => {
  const stand = await startStand({
    id: '42',
    secret: 'stand-secret',
    redirect: '',
  });
  stops.push(() => stand.stop());
  const passes = PersonPasses.open(join(tmp().path, 'person-passes.db'));
  stops.push(() => passes.close());
  const logger = new MemoryLogger();
  const server = await WebServer.start({
    port: 0,
    dataDir: tmp().path,
    delayMs: 0,
    logger,
    product: {
      ...PAGES_PRODUCT,
      links: [],
      assets: async () => ({ code: 'entry', styles: '.a{}' }),
      open: true,
      signIn: {
        clientId: '42',
        clientSecret: 'stand-secret',
        person: async () => ({ kind: 'known', uuid: ANNA }),
        passes,
        words: SIGN_IN_WORDS,
        telegram: stand.origin,
      },
    },
  });
  stops.push(() => server.stop());
  // Не `localhost`: сервер слушает только 127.0.0.1, а порт на ::1 может
  // занимать чужой.
  const origin = `http://127.0.0.1:${server.port}`;
  stand.redirect = `${origin}/_enter/back`;
  const ask = (path: string, cookie?: string, method = 'GET') =>
    fetch(new URL(path, origin), {
      method,
      redirect: 'manual',
      headers: {
        ...(cookie === undefined ? {} : { Cookie: cookie }),
        ...(method === 'POST' ? { Origin: origin } : {}),
      },
    });
  const me = async (cookie?: string) => (await ask('/_me', cookie)).json();
  return { server, stand, passes, origin, ask, me, logger };
};

/** `имя=значение` из `Set-Cookie` с таким концом имени. */
const cookieOf = (response: Response, name: (name: string) => boolean) =>
  response.headers
    .getSetCookie()
    .map((line) => line.split(';')[0] ?? '')
    .find((pair) => name(pair.split('=')[0] ?? '')) ?? '';

const socket = async (origin: string, cookie: string) => {
  const raw = new WebSocket(`${origin.replace('http', 'ws')}/_socket`, {
    headers: { Origin: origin, Cookie: cookie },
  });
  const opened = Promise.withResolvers<void>();
  const closed = Promise.withResolvers<number>();
  raw.addEventListener('open', () => opened.resolve());
  raw.addEventListener('close', ({ code }) => closed.resolve(code));
  stops.push(() => raw.close());
  await opened.promise;
  return { closed: closed.promise };
};

describe('WebServer с signIn', () => {
  it('/_enter/back — no-referrer и на отказе, и на 405, и на сбое', async () => {
    const s = await serve();

    const refused = await s.ask('/_enter/back?code=c&state=s');
    const wrong = await s.ask('/_enter/back', undefined, 'POST');
    s.logger.warn = () => {
      throw new Error('страж-возврата');
    };
    const broken = await s.ask('/_enter/back?code=c&state=s');

    expect([refused.status, wrong.status, broken.status]).toEqual([
      303, 405, 303,
    ]);
    expect(broken.headers.get('location')).toBe('/_enter/out?why=ours');
    for (const sent of [refused, wrong, broken]) {
      expect(sent.headers.get('referrer-policy')).toBe('no-referrer');
    }
    expect(JSON.stringify(s.logger.records)).not.toContain('страж');
  });

  it('cookie соседа с байтом A0 перед именем — не наша', async () => {
    const s = await serve();
    const own = s.passes.issue(ANNA);
    const alien = s.passes.issue(EXAMPLE_PEOPLE[1]?.uuid ?? '');
    const me = async (cookie: string) =>
      JSON.parse(await rawGet(s.server.port, '/_me', cookie));

    expect(await me(`\u00a0${WEB_COOKIE}=${alien}`)).toEqual({ who: 'none' });
    expect(
      await me(`${WEB_COOKIE}=${own}; \u00a0${WEB_COOKIE}=${alien}`),
    ).toEqual({ who: 'user', uuid: ANNA });
  });

  it('вход целиком: в Telegram и обратно, дальше пропуск вошедшего', async () => {
    const s = await serve();

    const gone = await s.ask('/_enter', undefined, 'POST');
    const attempt = cookieOf(gone, (name) => name.endsWith('_try'));
    const auth = gone.headers.get('location') ?? '';
    expect(gone.status).toBe(303);
    const page = await (await fetch(auth)).text();
    const yes = /id="yes" href="([^"]+)"/.exec(page)?.[1] ?? '';
    const back = await s.ask(yes.replaceAll('&amp;', '&'), attempt);
    const pass = cookieOf(back, (name) => !name.endsWith('_try'));

    expect(auth.startsWith(`${s.stand.origin}/auth?`)).toBe(true);
    expect(await s.me(pass)).toEqual({ who: 'user', uuid: ANNA });
  });

  it('form-action страницы пускает форму в Telegram', async () => {
    const s = await serve();

    const csp = (await s.ask('/')).headers.get('content-security-policy');

    expect(csp).toContain(`form-action 'self' ${s.stand.origin};`);
  });

  it('/_guest продлевает пропуск вошедшего, а не заводит гостя', async () => {
    const s = await serve();
    const token = s.passes.issue(ANNA);

    const answer = await s.ask('/_guest', `${WEB_COOKIE}=${token}`, 'POST');

    expect(answer.status).toBe(204);
    expect(answer.headers.get('set-cookie')).toBe(
      `${WEB_COOKIE}=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${s.passes.ttlS}`,
    );
  });

  it('выход удаляет пропуск и закрывает его соединение', async () => {
    const s = await serve();
    const cookie = `${WEB_COOKIE}=${s.passes.issue(ANNA)}`;
    const open = await socket(s.origin, cookie);

    const left = await s.ask('/_leave', cookie, 'POST');

    expect(left.status).toBe(303);
    expect(await open.closed).toBe(1000);
    expect(await s.me(cookie)).toEqual({ who: 'none' });
  });

  it('вход поверх живого входа: прежний пропуск снят, сокет — после срока', async () => {
    const s = await serve();
    const old = `${WEB_COOKIE}=${s.passes.issue(ANNA)}`;
    const open = await socket(s.origin, old);
    const gone = await s.ask('/_enter', old, 'POST');
    const attempt = cookieOf(gone, (name) => name.endsWith('_try'));
    expect(gone.status).toBe(303);
    const page = await (await fetch(gone.headers.get('location') ?? '')).text();
    const yes = /id="yes" href="([^"]+)"/.exec(page)?.[1] ?? '';
    const started = performance.now();

    await s.ask(yes.replaceAll('&amp;', '&'), attempt);

    expect(await s.me(old)).toEqual({ who: 'none' });
    expect(await open.closed).toBe(1000);
    expect(performance.now() - started).toBeGreaterThanOrEqual(
      REPLACED_CLOSE_MS - 10,
    );
  }, 10_000);

  it('recheck() после forgetPerson закрывает соединение', async () => {
    const s = await serve();
    const open = await socket(
      s.origin,
      `${WEB_COOKIE}=${s.passes.issue(ANNA)}`,
    );

    s.passes.forgetPerson(ANNA);
    await s.server.recheck();

    expect(await open.closed).toBe(1000);
  });
});

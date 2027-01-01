import { afterEach, describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import { useTempDir } from 'dmg-core/testing';
import { kindOf } from './journal';
import { probeMode, startProbe } from './server';

const tmp = useTempDir('phone-probe-');
const stops: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const stop of stops.splice(0).reverse()) await stop();
});

const ENV = {
  TG_CLIENT_ID: '1000001',
  TG_CLIENT_SECRET: 'made-up-secret',
  PROBE_ORIGIN: 'https://probe.example',
};

const IPHONE_APP =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';
const IPHONE_SAFARI =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';

const started = async (
  env: Record<string, string> = { PROBE_STAND: '1' },
  dir = tmp().path,
) => {
  const lines: string[] = [];
  const probe = await startProbe({
    mode: probeMode(env),
    dir,
    port: 0,
    print: (line) => lines.push(line),
  });
  let stopped = false;
  const stop = async () => {
    if (!stopped) await probe.stop();
    stopped = true;
  };
  stops.push(stop);
  return {
    ...probe,
    stop,
    lines,
    origin: `http://localhost:${probe.server.port}`,
  };
};

const cookieOf = (response: Response, name: string): string =>
  response.headers
    .getSetCookie()
    .find((cookie) => cookie.startsWith(`${name}=`))
    ?.split(';')[0] ?? '';

/** Вход на подставном Telegram по HTTP; `person` — какая ссылка на странице. */
const signIn = async (origin: string, person = 0, agent = IPHONE_SAFARI) => {
  const entered = await fetch(`${origin}/_enter`, {
    method: 'POST',
    headers: { Origin: origin, 'User-Agent': agent },
    redirect: 'manual',
  });
  const page = await (
    await fetch(entered.headers.get('location') ?? '')
  ).text();
  const href = [...page.matchAll(/href="([^"]+)" data-person/g)][person]?.[1];
  const back = (href ?? '').replaceAll('&amp;', '&');
  const returned = await fetch(back, {
    headers: {
      Cookie: cookieOf(entered, 'probe_pass_try'),
      'User-Agent': agent,
    },
    redirect: 'manual',
  });
  return { back, pass: cookieOf(returned, 'probe_pass') };
};

const me = async (origin: string, cookie: string) =>
  (await fetch(`${origin}/_me`, { headers: { Cookie: cookie } })).json();

const ANNA = '00000000-0000-4000-8000-000000000001';
const BORIS = '00000000-0000-4000-8000-000000000002';

describe('окружение', () => {
  test.each([
    ['TG_CLIENT_ID', { TG_CLIENT_ID: '' }],
    ['TG_CLIENT_SECRET', { TG_CLIENT_SECRET: ' ' }],
    ['PROBE_ORIGIN', { PROBE_ORIGIN: '' }],
    ['PROBE_ORIGIN', { PROBE_ORIGIN: 'http://probe.example' }],
    ['PROBE_ORIGIN', { PROBE_ORIGIN: 'https://probe.example/path' }],
    ['PROBE_ORIGIN', { PROBE_ORIGIN: 'probe.example' }],
  ])('негодная %s названа без значения', (name, broken) => {
    const env = { ...ENV, ...broken };
    let text = '';
    try {
      probeMode(env);
    } catch (error) {
      text = String(error);
    }
    expect(text).toContain(name);
    for (const value of Object.values(env)) {
      if (value.trim() !== '') expect(text).not.toContain(value);
    }
  });
});

test.each([
  [IPHONE_APP, 'iPhone · без Version/'],
  [IPHONE_SAFARI, 'iPhone · Safari'],
  [
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/130.0 Mobile/15E148 Safari/604.1',
    'iPhone · Chrome',
  ],
  [
    'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36',
    'Android · Chrome',
  ],
  [
    'Mozilla/5.0 (Linux; Android 14; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/130.0 Mobile Safari/537.36 Telegram-Android/11.0',
    'Android · Telegram',
  ],
  [null, 'другое · другой'],
])('род клиента %#', (agent, kind) => {
  expect(kindOf(agent)).toBe(kind);
});

test('POST /_enter уводит в Telegram с адресом возврата на своём домене', async () => {
  const { origin } = await started(ENV);

  const response = await fetch(`${origin}/_enter`, {
    method: 'POST',
    headers: { Origin: ENV.PROBE_ORIGIN },
    redirect: 'manual',
  });

  expect(response.status).toBe(303);
  const to = new URL(response.headers.get('location') ?? '');
  expect(`${to.origin}${to.pathname}`).toBe('https://oauth.telegram.org/auth');
  expect(to.searchParams.get('redirect_uri')).toBe(
    'https://probe.example/_enter/back',
  );
  expect(response.headers.getSetCookie()[0]).toStartWith(
    '__Host-probe_pass_try=',
  );
});

test('каждому аккаунту свой постоянный uuid', async () => {
  const { origin } = await started();

  const first = await signIn(origin, 0);
  const second = await signIn(origin, 1);
  const again = await signIn(origin, 0);

  expect(await me(origin, first.pass)).toEqual({ who: 'user', uuid: ANNA });
  expect(await me(origin, second.pass)).toEqual({ who: 'user', uuid: BORIS });
  expect(await me(origin, again.pass)).toEqual({ who: 'user', uuid: ANNA });
});

test('перезапуск сервера входа не теряет', async () => {
  const before = await started();
  const { pass } = await signIn(before.origin);
  await before.stop();

  const after = await started();

  expect(await me(after.origin, pass)).toEqual({ who: 'user', uuid: ANNA });
});

test('Enter забывает входы', async () => {
  const probe = await started();
  const { pass } = await signIn(probe.origin);

  await probe.forget();

  expect(await me(probe.origin, pass)).toEqual({ who: 'none' });
});

test('в журнале исход и род клиента и ничего личного', async () => {
  const probe = await started();
  const { back, pass } = await signIn(probe.origin, 0, IPHONE_APP);
  // Возврат без cookie попытки — как в другом браузере.
  await fetch(back, {
    headers: { 'User-Agent': IPHONE_SAFARI },
    redirect: 'manual',
  });

  const log = await Bun.file(join(tmp().path, 'probe.log')).text();

  expect(log).toContain('уход в Telegram · iPhone · без Version/');
  expect(log).toContain('вход: done · iPhone · без Version/');
  expect(log).toContain('вход: lost (attempt) · iPhone · Safari');
  const query = new URL(back).searchParams;
  for (const secret of [
    'Анна',
    'anna_t',
    '987654321',
    ANNA,
    query.get('code') ?? '',
    query.get('state') ?? '',
    pass.split('=')[1] ?? '',
    '?',
    'Mozilla',
  ]) {
    expect(secret).not.toBe('');
    expect(log).not.toContain(secret);
  }
  expect(probe.lines.join('\n')).toBe(log.trimEnd());
});

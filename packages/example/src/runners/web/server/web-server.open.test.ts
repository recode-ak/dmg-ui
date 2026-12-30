import { afterEach, describe, expect, test } from 'bun:test';
import { MemoryLogger, useTempDir } from 'dmg-core/testing';
import { PageBrowserSocket, PageSocketEnd } from 'dmg-ui/web-ui';
import { EXAMPLE_PEOPLE } from '../common/example-people.const';
import { WEB_COOKIE, WEB_PATHS } from '../common/web.const';
import { PAGES_PRODUCT } from './web-product';
import { WebServer } from './web-server';
import type { WebProduct } from './web-server.types';

// Раннер, открытый без входа (`WebProduct.open`, D-UI-237): кто пришёл,
// выдача пропуска гостя, вход и выход с возвратом на место.

const tmp = useTempDir('web-server-open-');
const stops: (() => Promise<void>)[] = [];

afterEach(async () => {
  await Promise.all(stops.splice(0).map((stop) => stop()));
});

const assets = async () => ({ code: 'entry', styles: '.a{}' });
const CLOSED: WebProduct = { ...PAGES_PRODUCT, links: [], assets };
const OPEN: WebProduct = {
  ...CLOSED,
  open: true,
};

const start = async (product = OPEN) => {
  const logger = new MemoryLogger();
  const server = await WebServer.start({
    port: 0,
    dataDir: tmp().path,
    delayMs: 0,
    logger,
    product,
  });
  stops.push(() => server.stop());
  const origin = server.origins[0] ?? '';
  const ask = (
    path: string,
    {
      method = 'GET',
      cookie,
      from = method === 'POST' ? origin : null,
      referer,
    }: {
      method?: string;
      cookie?: string | undefined;
      from?: string | null;
      referer?: string;
    } = {},
  ) =>
    fetch(`${origin}${path}`, {
      method,
      redirect: 'manual',
      headers: {
        ...(cookie === undefined ? {} : { Cookie: cookie }),
        ...(from === null ? {} : { Origin: from }),
        ...(referer === undefined ? {} : { Referer: referer }),
      },
    });
  const me = async (cookie?: string) => (await ask('/_me', { cookie })).json();
  return { server, origin, ask, me, logger };
};

/** `имя=значение` из `Set-Cookie` ответа — для заголовка `Cookie`. */
const cookieOf = (response: Response): string => {
  const [pair] = (response.headers.getSetCookie()[0] ?? '').split(';');
  return pair ?? '';
};

describe('WebServer с open — кто пришёл', () => {
  test('без cookie — none; cookie не ставит', async () => {
    const s = await start();

    const response = await s.ask('/_me');

    expect(await response.json()).toEqual({ who: 'none' });
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.getSetCookie()).toEqual([]);
  });

  test('POST /_guest — пропуск гостя на сутки; /_me называет гостя и его uuid', async () => {
    const s = await start();

    const response = await s.ask('/_guest', { method: 'POST' });
    const set = response.headers.getSetCookie()[0] ?? '';
    const cookie = cookieOf(response);

    expect(response.status).toBe(204);
    expect(set).toContain('HttpOnly');
    expect(set).toContain('SameSite=Strict');
    expect(set).toContain('Max-Age=86400');
    expect(await s.me(cookie)).toMatchObject({
      who: 'guest',
      uuid: cookie.split('.')[1],
    });
  });

  test('POST /_guest с годным пропуском гостя или человека — cookie не меняет', async () => {
    const s = await start();
    const guest = cookieOf(await s.ask('/_guest', { method: 'POST' }));
    const person = cookieOf(await s.ask('/_enter/anna', { method: 'POST' }));

    for (const cookie of [guest, person]) {
      const response = await s.ask('/_guest', { method: 'POST', cookie });

      expect(response.status).toBe(204);
      expect(response.headers.getSetCookie()).toEqual([]);
    }
    expect(await s.me(person)).toMatchObject({
      who: 'user',
      uuid: EXAMPLE_PEOPLE[0]?.uuid,
    });
  });

  test('POST с чужим источником или без него — 403 и без cookie', async () => {
    const s = await start();

    for (const path of ['/_guest', '/_enter/anna', '/_leave']) {
      for (const from of ['http://evil.example', null]) {
        const response = await s.ask(path, { method: 'POST', from });

        expect(response.status).toBe(403);
        expect(response.headers.getSetCookie()).toEqual([]);
      }
    }
  });

  test('не тот метод — 405 у входных адресов, 404 у GET /_guest', async () => {
    const s = await start();

    expect((await s.ask('/_leave')).status).toBe(405);
    expect((await s.ask('/_me', { method: 'POST' })).status).toBe(405);
    expect((await s.ask('/_guest')).status).toBe(404);
  });
});

describe('WebServer с open — вход и выход возвращают на место', () => {
  test.each([['/_enter/anna'], ['/_leave']])(
    '%s — Location из Referer своего источника',
    async (path) => {
      const s = await start();
      const place = `${s.origin}/announcements?page=1`;

      const response = await s.ask(path, { method: 'POST', referer: place });

      expect(response.status).toBe(303);
      expect(response.headers.get('location')).toBe(place);
    },
  );

  test('чужой источник, нет Referer, служебный адрес — на корень', async () => {
    const s = await start();

    for (const referer of [
      'http://evil.example/announcements',
      `${s.origin}/_me`,
      'not-a-url',
      undefined,
    ]) {
      const response = await s.ask('/_leave', {
        method: 'POST',
        ...(referer === undefined ? {} : { referer }),
      });

      expect(response.headers.get('location')).toBe(`${s.origin}/`);
    }
  });

  test('путь с двумя косыми — полный адрес своего источника, не чужой сайт', async () => {
    const s = await start();

    const response = await s.ask('/_leave', {
      method: 'POST',
      referer: `${s.origin}//evil.example/x`,
    });

    expect(response.headers.get('location')).toBe(
      `${s.origin}//evil.example/x`,
    );
  });

  test('выход закрывает соединения своего пропуска, чужие живы', async () => {
    const s = await start();
    const anna = cookieOf(await s.ask('/_enter/anna', { method: 'POST' }));
    const boris = cookieOf(await s.ask('/_enter/boris', { method: 'POST' }));
    const socket = async (cookie: string) => {
      const raw = new WebSocket(`ws://127.0.0.1:${s.server.port}/_socket`, {
        headers: { Origin: s.origin, Cookie: cookie },
      });
      const hello = Promise.withResolvers<void>();
      raw.onmessage = () => hello.resolve();
      const closed = Promise.withResolvers<number>();
      raw.onclose = ({ code }) => closed.resolve(code);
      await hello.promise;
      return { raw, closed: closed.promise };
    };
    const mine = await socket(anna);
    const other = await socket(boris);

    await s.ask('/_leave', { method: 'POST', cookie: anna });

    expect(await mine.closed).toBe(1000);
    expect(other.raw.readyState).toBe(WebSocket.OPEN);
    other.raw.close();
  });

  test('выход стирает cookie', async () => {
    const s = await start();

    const response = await s.ask('/_leave', { method: 'POST' });

    expect(response.headers.getSetCookie()[0]).toStartWith(`${WEB_COOKIE}=;`);
    expect(response.headers.getSetCookie()[0]).toContain('Max-Age=0');
  });

  test('в логе нет ни пропуска, ни номера гостя', async () => {
    const s = await start();
    const cookie = cookieOf(await s.ask('/_guest', { method: 'POST' }));

    await s.ask('/_guest', {
      method: 'POST',
      cookie,
      from: 'http://evil.example',
    });

    const text = JSON.stringify(s.logger.records);
    expect(text).not.toContain(cookie.split('.')[1]);
    expect(text).not.toContain('evil');
  });
});

describe('WebServer с open — страница', () => {
  test('всем один HTML: скрипт клиента, без имён и форм', async () => {
    const s = await start();
    const person = cookieOf(await s.ask('/_enter/anna', { method: 'POST' }));

    const anonymous = await (await s.ask('/announcements')).text();
    const anna = await (await s.ask('/', { cookie: person })).text();

    expect(anonymous).toBe(anna);
    expect(anonymous).toContain(`src="${WEB_PATHS.app}"`);
    expect(anonymous).not.toContain('<form');
    expect(anonymous).not.toContain('Анна');
  });
});

describe('WebServer с open — сокет', () => {
  test('пропуск гостя открывает соединение: hello без субъекта; мусор — отказ', async () => {
    const s = await start();
    const cookie = cookieOf(await s.ask('/_guest', { method: 'POST' }));
    const connect = (value: string) =>
      PageSocketEnd.connect(
        new PageBrowserSocket(
          new WebSocket(`ws://127.0.0.1:${s.server.port}${WEB_PATHS.socket}`, {
            headers: { Origin: s.origin, Cookie: value },
          }),
        ),
      );

    const guest = await connect(cookie);
    const forged = await connect(
      `${cookie.slice(0, -1)}${cookie.endsWith('A') ? 'B' : 'A'}`,
    );

    if (!guest.ok) throw new Error('гость не соединился');
    expect(guest.value.context.subject).toBeUndefined();
    expect(forged.ok).toBe(false);
    guest.value.close();
  });
});

describe('WebServer с open — смена прав', () => {
  const connect = async (
    s: Awaited<ReturnType<typeof start>>,
    cookie: string,
  ) => {
    const connected = await PageSocketEnd.connect(
      new PageBrowserSocket(
        new WebSocket(`ws://127.0.0.1:${s.server.port}${WEB_PATHS.socket}`, {
          headers: { Origin: s.origin, Cookie: cookie },
        }),
      ),
    );
    if (!connected.ok) throw new Error('не соединился');
    return connected.value;
  };

  test('POST /_rights — 204 и context открытому соединению; повтор снимает право', async () => {
    const s = await start();
    const cookie = cookieOf(await s.ask('/_enter/boris', { method: 'POST' }));
    const uuid = EXAMPLE_PEOPLE[1]?.uuid;
    const end = await connect(s, cookie);
    const inbox: Parameters<Parameters<typeof end.onMessage>[0]>[0][] = [];
    let arrived = Promise.withResolvers<void>();
    end.onMessage((message) => {
      inbox.push(message);
      arrived.resolve();
    });

    for (const roles of [['admin'], []]) {
      arrived = Promise.withResolvers<void>();
      const response = await s.ask('/_rights', { method: 'POST', cookie });
      await arrived.promise;

      expect(response.status).toBe(204);
      expect(response.headers.getSetCookie()).toEqual([]);
      expect(inbox.at(-1)).toMatchObject({
        kind: 'context',
        context: { subject: { uuid, roles } },
      });
    }
    end.close();
  });

  test('гостю и без пропуска — 403; чужой источник — 403, права не меняет', async () => {
    const s = await start();
    const guest = cookieOf(await s.ask('/_guest', { method: 'POST' }));
    const person = cookieOf(await s.ask('/_enter/boris', { method: 'POST' }));

    for (const cookie of [guest, undefined]) {
      const response = await s.ask('/_rights', { method: 'POST', cookie });
      expect(response.status).toBe(403);
    }
    for (const from of ['http://evil.example', null]) {
      const response = await s.ask('/_rights', {
        method: 'POST',
        cookie: person,
        from,
      });
      expect(response.status).toBe(403);
    }
    const end = await connect(s, person);
    expect(end.context.subject).toMatchObject({ roles: [] });
    end.close();
    expect((await s.ask('/_rights', { cookie: person })).status).toBe(405);
    const text = JSON.stringify(s.logger.records);
    expect(text).not.toContain(person.split('=')[1]);
    expect(text).not.toContain('evil');
  });
});

describe('WebServer без open — прежний раннер', () => {
  test('адресов гостя нет; вход ведёт на корень', async () => {
    const s = await start(CLOSED);

    expect((await s.ask('/_me')).status).toBe(404);
    expect((await s.ask('/_guest', { method: 'POST' })).status).toBe(405);
    expect((await s.ask('/_leave', { method: 'POST' })).status).toBe(405);
    expect((await s.ask('/_rights', { method: 'POST' })).status).toBe(405);
    const entered = await s.ask('/_enter/anna', {
      method: 'POST',
      referer: `${s.origin}/x`,
    });
    expect(entered.headers.get('location')).toBe('/');
    expect(await (await s.ask('/')).text()).toContain('Кто ты?');
  });
});

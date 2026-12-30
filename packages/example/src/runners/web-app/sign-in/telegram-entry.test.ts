import { afterEach, describe, expect, it } from 'bun:test';
import { join } from 'node:path';
import { MemoryLogger, useTempDir } from 'dmg-core/testing';
import { PERSON, startStand } from '../sign-in-stand/telegram-stand';
import { STAND_CLIENT } from '../sign-in-stand/telegram-stand.fixture.test';
import { hashOf, PersonPasses } from './person-passes';
import type { SignInPerson, SignInWhy, TelegramPerson } from './sign-in.types';
import { SIGN_IN_WORDS } from './sign-in-words.const';
import { TelegramEntry, type TelegramEntrySpec } from './telegram-entry';

const tmp = useTempDir('telegram-entry-');
const stops: (() => Promise<void> | void)[] = [];

afterEach(async () => {
  for (const stop of stops.splice(0).reverse()) await stop();
});

const APP = 'http://127.0.0.1:7000';
const LOCAL = 'http://localhost:7000';
const DOMAIN = 'https://school.example';
const PLACE = `${APP}/announcements?page=2`;
const ANNA = 'uuid-anna-secret';

type Options = {
  readonly person?: (who: TelegramPerson) => Promise<SignInPerson>;
  readonly telegram?: string;
  readonly domain?: string;
  readonly limits?: TelegramEntrySpec['limits'];
  readonly logger?: MemoryLogger;
};

/** Приложение без сервера: запросы браузера строятся руками. */
const setup = async ({
  person,
  telegram,
  domain,
  limits,
  logger = new MemoryLogger(),
}: Options = {}) => {
  const app = domain ?? APP;
  const cookie = domain === undefined ? 'example_pass' : '__Host-pass';
  const stand = await startStand({
    ...STAND_CLIENT,
    redirect: `${app}/_enter/back`,
  });
  stops.push(() => stand.stop());
  const clock = { ms: Date.now() };
  const passes = PersonPasses.open(
    join(tmp().path, `${crypto.randomUUID()}.db`),
  );
  stops.push(() => passes.close());
  const issued: string[] = [];
  const issue = passes.issue.bind(passes);
  passes.issue = (uuid) => {
    const pass = issue(uuid);
    issued.push(pass);
    return pass;
  };
  const asked: TelegramPerson[] = [];
  /** Отпечатки прежних пропусков, чьи соединения велено закрыть. */
  const replaced: string[] = [];
  const entry = new TelegramEntry({
    signIn: {
      clientId: STAND_CLIENT.id,
      clientSecret: STAND_CLIENT.secret,
      person:
        person ??
        (async (who) => {
          asked.push(who);
          return { kind: 'known', uuid: ANNA };
        }),
      passes,
      words: SIGN_IN_WORDS,
      telegram: telegram ?? stand.origin,
    },
    logger,
    cookie,
    secure: domain !== undefined,
    ...(domain === undefined ? {} : { domain }),
    passCookie: (pass, age) => `${cookie}=${pass}; Max-Age=${age}`,
    replaced: (hash) => void replaced.push(hash),
    origins: () => (domain === undefined ? [APP, LOCAL] : [domain, APP, LOCAL]),
    page: {
      title: 'Задачи <1>',
      sheet: '/_app-1.css',
      theme: { text: '/*theme*/', hash: "'sha256-theme'" },
    },
    now: () => clock.ms,
    ...(limits === undefined ? {} : { limits }),
  });

  /** «Войти»: куда уводят и с какой cookie попытки. */
  const enter = (
    referer: string | null = `${app}/announcements?page=2`,
    to?: string,
    held?: string,
  ) => {
    const sent = entry.enter(
      new Request(
        `${app}/_enter${to === undefined ? '' : `?${new URLSearchParams({ to })}`}`,
        {
          method: 'POST',
          headers: {
            ...(referer === null ? {} : { referer }),
            ...(held === undefined ? {} : { cookie: held }),
          },
        },
      ),
      app,
    );
    const set = sent.headers.get('set-cookie') ?? '';
    const auth = new URL(sent.headers.get('location') ?? '');
    return {
      sent,
      set,
      auth,
      cookie: set.split(';')[0] ?? '',
      state: auth.searchParams.get('state') ?? '',
    };
  };

  /** Подтвердил в подставном Telegram: адрес возврата. */
  const confirm = async (auth: URL, link: 'yes' | 'no' = 'yes') => {
    const page = await (await fetch(auth)).text();
    const found = new RegExp(`id="${link}" href="([^"]+)"`).exec(page)?.[1];
    return (found ?? '').replaceAll('&amp;', '&');
  };

  const back = (url: string, cookies: string, host = new URL(app).host) =>
    entry.back(new Request(url, { headers: { cookie: cookies, host } }));

  /** Возврат без Telegram: код выдуман, `state` — попытки. */
  const forged = (state: string, cookies: string, code = 'code-secret') =>
    back(`${app}/_enter/back?${new URLSearchParams({ code, state })}`, cookies);

  const signIn = async () => {
    const started = enter();
    return back(await confirm(started.auth), started.cookie);
  };

  /** Вход при живой cookie пропуска `held`: заголовок `Cookie` у «Войти». */
  const signInOver = async (held: string, link: 'yes' | 'no' = 'yes') => {
    const started = enter(undefined, undefined, held);
    const url = await confirm(started.auth, link);
    return { started, url, sent: await back(url, started.cookie) };
  };

  return {
    app,
    cookie,
    stand,
    entry,
    passes,
    issued,
    asked,
    logger,
    clock,
    enter,
    confirm,
    back,
    forged,
    signIn,
    signInOver,
    replaced,
  };
};

/** Подставной ответ обмена и ключей: чего стенд не умеет. */
const telegramAnswering = (answer: () => Response | Promise<Response>) => {
  const calls = { token: 0 };
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch: (request) => {
      if (new URL(request.url).pathname !== '/token') {
        return new Response('', { status: 404 });
      }
      calls.token += 1;
      return answer();
    },
  });
  stops.push(() => server.stop(true));
  return { origin: `http://127.0.0.1:${server.port}`, calls };
};

const location = (response: Response) =>
  new URL(response.headers.get('location') ?? '', APP);

/** `why` страницы исхода; удачный вход — `done`. */
const why = (response: Response) =>
  location(response).pathname === '/_enter/out'
    ? location(response).searchParams.get('why')
    : 'done';

const cookies = (response: Response) => response.headers.getSetCookie();

/** Забирает одну попытку и отвечает на неё кодом, не доходя до Telegram. */
const exchanged = async (options: Options) => {
  const s = await setup(options);
  const started = s.enter();
  return { s, sent: await s.forged(started.state, started.cookie) };
};

describe('enter — уход в Telegram', () => {
  it('303 на /auth с PKCE, попытка — Lax-cookie на час', async () => {
    const s = await setup();

    const { sent, set, auth } = s.enter();

    expect(sent.status).toBe(303);
    expect(sent.headers.get('cache-control')).toBe('no-store');
    expect(`${auth.origin}${auth.pathname}`).toBe(`${s.stand.origin}/auth`);
    const query = Object.fromEntries(auth.searchParams);
    expect(query).toMatchObject({
      client_id: '42',
      redirect_uri: `${APP}/_enter/back`,
      response_type: 'code',
      scope: 'openid profile',
      code_challenge_method: 'S256',
    });
    const value = /^example_pass_try=([A-Za-z0-9_-]+)/.exec(set)?.[1] ?? '';
    expect(set).toEndWith('; HttpOnly; SameSite=Lax; Path=/; Max-Age=3600');
    const attempt = JSON.parse(Buffer.from(value, 'base64url').toString());
    expect(attempt).toMatchObject({
      state: query.state,
      nonce: query.nonce,
      place: PLACE,
      at: s.clock.ms,
    });
    expect(query.code_challenge).toBe(
      new Bun.CryptoHasher('sha256')
        .update(attempt.verifier)
        .digest('base64url'),
    );
    for (const key of ['state', 'nonce', 'verifier']) {
      expect(attempt[key]).toMatch(/^[A-Za-z0-9_-]{43}$/);
    }
    expect(new Set([attempt.state, attempt.nonce, attempt.verifier]).size).toBe(
      3,
    );
  });

  it('свой домен под HTTPS: Secure, имя с __Host-, redirect_uri домена', async () => {
    const s = await setup({ domain: DOMAIN });

    const { set, auth } = s.enter();

    expect(set).toStartWith('__Host-pass_try=');
    expect(set).toEndWith('; Max-Age=3600; Secure');
    expect(auth.searchParams.get('redirect_uri')).toBe(`${DOMAIN}/_enter/back`);
  });

  it('место — ?to=, иначе Referer; только своего источника запроса', async () => {
    const s = await setup();
    const placeOf = ({ cookie }: { cookie: string }) =>
      JSON.parse(
        Buffer.from(cookie.split('=')[1] ?? '', 'base64url').toString(),
      ).place;

    expect(placeOf(s.enter(`${APP}/a`, `${APP}/b`))).toBe(`${APP}/b`);
    expect(placeOf(s.enter(null))).toBe(`${APP}/`);
    expect(placeOf(s.enter('https://evil.example/x'))).toBe(`${APP}/`);
    // Другой свой источник: cookie попытки туда не придёт.
    expect(placeOf(s.enter(`${APP}/a`, `${LOCAL}/b`))).toBe(`${APP}/`);
  });
});

describe('back — удачный вход', () => {
  it('303 на место, новый пропуск, попытка стёрта', async () => {
    const s = await setup();

    const sent = await s.signIn();

    expect(sent.status).toBe(303);
    expect(sent.headers.get('location')).toBe(PLACE);
    expect(sent.headers.get('cache-control')).toBe('no-store');
    const [pass = ''] = s.issued;
    expect(s.passes.person(pass)).toBe(ANNA);
    expect(cookies(sent)).toEqual([
      `example_pass=${pass}; Max-Age=7776000`,
      'example_pass_try=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0',
    ]);
    expect(s.asked).toEqual([
      { id: PERSON.id, name: PERSON.name, username: PERSON.nick },
    ]);
  });

  it('каждый вход — новый пропуск', async () => {
    const s = await setup();

    await s.signIn();
    await s.signIn();

    expect(new Set(s.issued).size).toBe(2);
  });

  it('два возврата разом — один обмен, один пропуск; без cookie позже — lost', async () => {
    const s = await setup();
    const started = s.enter();
    const url = await s.confirm(started.auth);

    const [first, second] = await Promise.all([
      s.back(url, started.cookie),
      s.back(url, started.cookie),
    ]);
    // Третий — после того, как браузер стёр попытку.
    const third = await s.back(url, '');

    expect(s.stand.tokenCalls).toBe(1);
    expect(s.issued).toHaveLength(1);
    for (const sent of [first, second]) {
      expect(sent.headers.get('location')).toBe(PLACE);
      expect(cookies(sent)[0]).toStartWith(`example_pass=${s.issued[0]};`);
    }
    expect(why(third)).toBe('lost');
    expect(s.stand.tokenCalls).toBe(1);
  });

  it('знающий state своей cookie чужой пропуск не получает', async () => {
    const s = await setup();
    const started = s.enter();
    const url = await s.confirm(started.auth);
    await s.back(url, started.cookie);
    const forged = Buffer.from(
      JSON.stringify({
        state: started.state,
        nonce: started.state,
        verifier: started.state,
        place: PLACE,
        at: s.clock.ms,
      }),
    ).toString('base64url');

    const sent = await s.back(url, `example_pass_try=${forged}`);

    expect(why(sent)).toBe('late');
    expect(cookies(sent).join()).not.toContain(s.issued[0] ?? '?');
  });

  it('спустя минуту исход забыт: код идёт в Telegram снова — late', async () => {
    const s = await setup();
    const started = s.enter();
    const url = await s.confirm(started.auth);
    await s.back(url, started.cookie);

    s.clock.ms += 60_001;
    const again = await s.back(url, started.cookie);

    expect(why(again)).toBe('late');
    expect(s.stand.tokenCalls).toBe(2);
  });
});

describe('back — попытка', () => {
  it('нет её, чужой state, два имени, не по схеме — lost без обмена', async () => {
    const s = await setup();
    const { cookie, state } = s.enter();
    const encoded = (value: unknown) =>
      `example_pass_try=${Buffer.from(JSON.stringify(value)).toString('base64url')}`;
    const attempt = JSON.parse(
      Buffer.from(cookie.split('=')[1] ?? '', 'base64url').toString(),
    );

    const refused = [
      await s.forged(state, ''),
      await s.forged('чужой', cookie),
      await s.forged(state, `${cookie}; ${cookie}`),
      await s.forged(state, 'example_pass_try=%%%'),
      await s.forged(state, encoded({ ...attempt, verifier: 'x' })),
      await s.forged(state, encoded({ ...attempt, at: 'вчера' })),
      await s.forged(state, encoded({ ...attempt, place: 'x'.repeat(1025) })),
      await s.forged(state, encoded(null)),
      await s.back(`${APP}/_enter/back?code=c`, cookie),
    ];

    for (const sent of refused) {
      expect(sent.status).toBe(303);
      expect(location(sent).searchParams.get('why')).toBe('lost');
      expect(location(sent).searchParams.get('to')).toBe(`${APP}/`);
      // Чужой возврат свою начатую попытку не стирает.
      expect(cookies(sent)).toEqual([]);
    }
    expect(s.stand.tokenCalls).toBe(0);
  });

  it('старше 10 минут — late без обмена, попытка стёрта', async () => {
    const s = await setup();
    const started = s.enter();

    s.clock.ms += 10 * 60 * 1000 + 1;
    const sent = await s.forged(started.state, started.cookie);

    expect(why(sent)).toBe('late');
    expect(location(sent).searchParams.get('to')).toBe(PLACE);
    expect(cookies(sent)[0]).toContain('Max-Age=0');
    expect(s.stand.tokenCalls).toBe(0);
  });

  it('место в cookie подменено на чужой сайт — корень', async () => {
    const s = await setup();
    const started = s.enter();
    const url = await s.confirm(started.auth);
    const attempt = JSON.parse(
      Buffer.from(started.cookie.split('=')[1] ?? '', 'base64url').toString(),
    );
    const tampered = Buffer.from(
      JSON.stringify({ ...attempt, place: 'https://evil.example/x' }),
    ).toString('base64url');

    const sent = await s.back(url, `example_pass_try=${tampered}`);

    expect(sent.headers.get('location')).toBe(`${APP}/`);
  });

  it('redirect_uri обмена — от источника места', async () => {
    const s = await setup();
    s.stand.redirect = `${LOCAL}/_enter/back`;
    const sent = s.entry.enter(
      new Request(`${LOCAL}/_enter`, { method: 'POST' }),
      LOCAL,
    );
    const url = await s.confirm(new URL(sent.headers.get('location') ?? ''));

    const done = await s.back(
      url,
      (sent.headers.get('set-cookie') ?? '').split(';')[0] ?? '',
      'localhost:7000',
    );

    expect(done.headers.get('location')).toBe(`${LOCAL}/`);
  });
});

describe('back — отказы', () => {
  it('access_denied — denied, прочая ошибка и пустой возврат — ours; без обмена', async () => {
    const s = await setup();
    const returned = async (query: Record<string, string>) => {
      const { cookie, state } = s.enter();
      return s.back(
        `${APP}/_enter/back?${new URLSearchParams({ ...query, state })}`,
        cookie,
      );
    };

    expect(why(await returned({ error: 'access_denied' }))).toBe('denied');
    expect(why(await returned({ error: 'server_error' }))).toBe('ours');
    expect(why(await returned({ error: 'access_denied', code: 'c' }))).toBe(
      'denied',
    );
    expect(why(await returned({}))).toBe('ours');
    expect(why(await returned({ code: '' }))).toBe('ours');
    expect(s.stand.tokenCalls).toBe(0);
  });

  it('отказ в подставном Telegram — denied, место прежнее', async () => {
    const s = await setup();
    const started = s.enter();

    const sent = await s.back(
      await s.confirm(started.auth, 'no'),
      started.cookie,
    );

    expect(why(sent)).toBe('denied');
    expect(location(sent).searchParams.get('to')).toBe(PLACE);
  });

  const ANSWERS: readonly [string, () => Response, SignInWhy][] = [
    [
      'invalid_grant, 200',
      () => Response.json({ error: 'invalid_grant' }),
      'late',
    ],
    [
      'invalid_grant, 400',
      () => Response.json({ error: 'invalid_grant' }, { status: 400 }),
      'late',
    ],
    [
      'invalid_client, 200',
      () => Response.json({ error: 'invalid_client' }),
      'ours',
    ],
    ['ошибка не строкой', () => Response.json({ error: null }), 'ours'],
    [
      'ошибка с 502',
      () => Response.json({ error: 'server_error' }, { status: 502 }),
      'silent',
    ],
    ['502 без тела', () => new Response('', { status: 502 }), 'silent'],
    ['400 без поля error', () => Response.json({}, { status: 400 }), 'ours'],
    ['пустое тело, 200', () => new Response(''), 'ours'],
    ['не JSON', () => new Response('<html>'), 'ours'],
    ['без id_token', () => Response.json({ access_token: 'a' }), 'ours'],
    ['id_token не строка', () => Response.json({ id_token: 5 }), 'ours'],
  ];

  for (const [name, answer, expected] of ANSWERS) {
    it(`обмен: ${name} — ${expected}, пропуска нет`, async () => {
      const fake = telegramAnswering(answer);

      const { s, sent } = await exchanged({ telegram: fake.origin });

      expect(why(sent)).toBe(expected);
      expect(s.issued).toEqual([]);
      expect(fake.calls.token).toBe(1);
    });
  }

  it('обмен: переадресация — silent, по ней не идут', async () => {
    const elsewhere = telegramAnswering(() =>
      Response.json({ error: 'invalid_grant' }),
    );
    const fake = telegramAnswering(() =>
      Response.redirect(`${elsewhere.origin}/token`, 307),
    );

    const { sent } = await exchanged({ telegram: fake.origin });

    expect(why(sent)).toBe('silent');
    expect(elsewhere.calls.token).toBe(0);
  });

  it('обмен молчит дольше срока — silent', async () => {
    const fake = telegramAnswering(() => new Promise<Response>(() => {}));

    const { sent } = await exchanged({
      telegram: fake.origin,
      limits: { exchangeMs: 100 },
    });

    expect(why(sent)).toBe('silent');
  });

  it('никто не слушает — silent', async () => {
    const { sent } = await exchanged({ telegram: 'http://127.0.0.1:1' });

    expect(why(sent)).toBe('silent');
  });

  it('ошибка при верном токене — всё равно не вход', async () => {
    for (const [error, expected] of [
      ['invalid_grant', 'late'],
      ['invalid_client', 'ours'],
    ] as const) {
      const s = await setup();
      const started = s.enter();
      const url = await s.confirm(started.auth);
      const real = globalThis.fetch;
      // Настоящий ответ стенда, к которому добавлено поле error.
      globalThis.fetch = (async (input: string | URL, init?: RequestInit) => {
        const answer = await real(input, init);
        return String(input).endsWith('/token')
          ? Response.json({
              ...((await answer.json()) as object),
              error,
            })
          : answer;
      }) as typeof fetch;
      try {
        const sent = await s.back(url, started.cookie);

        expect(why(sent)).toBe(expected);
        expect(s.issued).toEqual([]);
      } finally {
        globalThis.fetch = real;
      }
    }
  });

  it('токен не прошёл — ours, шаг в логе', async () => {
    for (const [mode, step] of [
      ['bad-nonce', 'nonce'],
      ['bad-aud', 'aud'],
      ['expired', 'exp'],
      ['bad-signature', 'signature'],
    ] as const) {
      const s = await setup();
      s.stand.mode = mode;

      const sent = await s.signIn();

      expect(why(sent)).toBe('ours');
      expect(s.issued).toEqual([]);
      expect(s.logger.records.at(-1)).toMatchObject({
        level: 'error',
        meta: { why: 'ours', step },
      });
    }
  });

  it('ключи не читаются — silent', async () => {
    // Токен настоящий по форме, а ключей у отвечающего нет (404).
    const head = Buffer.from('{"alg":"RS256","kid":"k"}').toString('base64url');
    const fake = telegramAnswering(() =>
      Response.json({ id_token: `${head}.e30.AA` }),
    );

    const { s, sent } = await exchanged({ telegram: fake.origin });

    expect(why(sent)).toBe('silent');
    expect(s.issued).toEqual([]);
  });

  it('больше 50 незаконченных обменов — silent без запроса', async () => {
    const s = await setup({ limits: { exchangeMs: 500 } });
    s.stand.mode = 'silent';
    const hanging = Array.from({ length: 50 }, () => {
      const { cookie, state } = s.enter();
      return s.forged(state, cookie);
    });
    const { cookie, state } = s.enter();

    const extra = await s.forged(state, cookie);
    const calls = s.stand.tokenCalls;
    await Promise.all(hanging);
    // Освободились — обмен снова идёт.
    s.stand.mode = 'good';
    const later = await s.signIn();

    expect(why(extra)).toBe('silent');
    expect(calls).toBeLessThanOrEqual(50);
    expect(s.stand.tokenCalls).toBe(51);
    expect(why(later)).toBe('done');
  });
});

describe('back — person', () => {
  const answering = async (
    person: (who: TelegramPerson) => Promise<SignInPerson>,
  ) => {
    const s = await setup({ person, limits: { personMs: 50 } });
    return { s, sent: await s.signIn() };
  };

  it('unknown и busy — свои исходы, пропуска нет', async () => {
    for (const kind of ['unknown', 'busy'] as const) {
      const { s, sent } = await answering(async () => ({ kind }));

      expect(why(sent)).toBe(kind);
      expect(s.issued).toEqual([]);
    }
  });

  it('молчит дольше срока — busy, поздний ответ пропуска не выдаёт', async () => {
    const answer = Promise.withResolvers<SignInPerson>();

    const { s, sent } = await answering(() => answer.promise);
    answer.resolve({ kind: 'known', uuid: ANNA });
    await Bun.sleep(20);

    expect(why(sent)).toBe('busy');
    expect(cookies(sent).join()).not.toContain('example_pass=');
    expect(s.issued).toEqual([]);
  });

  it('бросил — сразу или обещанием — ours', async () => {
    for (const person of [
      async () => {
        throw new Error('нет связи');
      },
      () => {
        throw new Error('сломано');
      },
    ]) {
      const { s, sent } = await answering(person);

      expect(why(sent)).toBe('ours');
      expect(s.issued).toEqual([]);
      expect(s.logger.records.at(-1)?.meta).toMatchObject({ step: 'person' });
    }
  });

  it('непонятный ответ — ours, а не вход', async () => {
    for (const answer of [
      undefined,
      {},
      { kind: 'admin', uuid: ANNA },
      { kind: 'known' },
      { kind: 'known', uuid: '' },
    ]) {
      const { s, sent } = await answering(
        async () => answer as unknown as SignInPerson,
      );

      expect(why(sent)).toBe('ours');
      expect(s.issued).toEqual([]);
    }
  });

  it('пропуск не записался — ours', async () => {
    const s = await setup();
    s.passes.close();

    const sent = await s.signIn();

    expect(why(sent)).toBe('ours');
    expect(cookies(sent).join()).not.toContain('example_pass=');
  });
});

describe('out — страница «не вышло»', () => {
  const open = async (query: string, host = '127.0.0.1:7000') => {
    const s = await setup();
    const sent = s.entry.out(
      new Request(`${APP}/_enter/out${query}`, { headers: { host } }),
    );
    return { s, sent, html: await sent.text() };
  };

  it('каждый исход — свои слова; кнопка на /_enter?to= и ссылка на место', async () => {
    for (const [outcome, words] of Object.entries(SIGN_IN_WORDS.outcomes)) {
      const { html } = await open(
        `?${new URLSearchParams({ why: outcome, to: PLACE })}`,
      );

      expect(html).toContain(`<h1 class="dmg-say">${words.heading}</h1>`);
      expect(html).toContain(`<p class="dmg-sub">${words.text}</p>`);
      expect(html).toContain(
        `<a class="dmg-alt" href="${PLACE}">Открыть приложение</a>`,
      );
      const form = `<form method="post" action="/_enter?${new URLSearchParams({ to: PLACE })}">`;
      if (outcome === 'unknown') {
        expect(html).not.toContain('<form');
        expect(html).not.toContain(SIGN_IN_WORDS.leaving);
      } else {
        expect(html).toContain(form);
        expect(html).toContain('>Войти ещё раз</button>');
        expect(html).toContain(SIGN_IN_WORDS.leaving);
      }
    }
  });

  it('заголовки и каркас: стили приложения, скрипт темы, ни одного своего', async () => {
    const { s, sent, html } = await open('?why=late');

    expect(sent.status).toBe(200);
    expect(sent.headers.get('referrer-policy')).toBe('same-origin');
    expect(sent.headers.get('cache-control')).toBe('no-store');
    expect(sent.headers.get('x-content-type-options')).toBe('nosniff');
    expect(sent.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(sent.headers.get('content-security-policy')).toBe(
      `default-src 'none'; script-src 'sha256-theme'; style-src 'self'; img-src 'self'; font-src 'self'; form-action 'self' ${s.stand.origin}; base-uri 'none'; frame-ancestors 'none'`,
    );
    expect(html).toContain('<title>Задачи &lt;1&gt;</title>');
    expect(html).toContain('<link rel="stylesheet" href="/_app-1.css">');
    expect(html).toContain('<main class="app-lost">');
    expect(html.match(/<script/g)).toHaveLength(1);
    expect(html).toContain('<script>/*theme*/</script>');
  });

  it('чужой why — lost, чужой to — корень, разметка из адреса не попадает', async () => {
    const { html } = await open(
      `?${new URLSearchParams({ why: '<script>alert(1)</script>', to: 'https://evil.example/"><script>' })}`,
    );

    expect(html).toContain(SIGN_IN_WORDS.outcomes.lost.heading);
    expect(html).toContain(`<a class="dmg-alt" href="${APP}/">`);
    expect(html).not.toContain('alert');
    expect(html).not.toContain('evil');
    expect((await open('?why=__proto__')).html).toContain(
      SIGN_IN_WORDS.outcomes.lost.heading,
    );
  });

  it('без to — корень того источника, где открыта', async () => {
    const { html } = await open('?why=lost', 'localhost:7000');

    expect(html).toContain(`<a class="dmg-alt" href="${LOCAL}/">`);
  });
});

describe('поле telegram — только петля', () => {
  it('чужой и неканонический адрес — бросок при сборке, без секрета в тексте', async () => {
    for (const telegram of [
      'https://evil.example',
      'https://oauth.telegram.org',
      'http://127.0.0.1.evil.example',
      'http://127.0.0.2:80',
      'http://[::1]:5000',
      'http://user@127.0.0.1:5000',
      'http://127.0.0.1:5000/',
      'http://127.0.0.1:5000/x',
      'ws://127.0.0.1:5000',
      'localhost:5000',
      '',
    ]) {
      const refused = await setup({ telegram }).then(
        () => undefined,
        (error: Error) => error,
      );

      expect(refused?.message).toContain('signIn.telegram');
      expect(refused?.message).not.toContain(STAND_CLIENT.secret);
    }
  });

  it('localhost и 127.0.0.1 — можно', async () => {
    for (const telegram of ['http://localhost:5000', 'http://127.0.0.1:5000']) {
      const s = await setup({ telegram });

      expect(s.enter().auth.origin).toBe(telegram);
    }
  });
});

describe('лог', () => {
  it('по всем исходам — только исход, шаг, статус, код OAuth и миллисекунды', async () => {
    const logger = new MemoryLogger();
    const secrets = new Set<string>([
      STAND_CLIENT.secret,
      PERSON.name,
      PERSON.nick,
      String(PERSON.id),
      ANNA,
      'code-secret',
      'leaky',
    ]);
    /** Всё секретное попытки: запоминается, чтобы искать потом. */
    const keep = <T extends { cookie: string; state: string }>(
      started: T,
    ): T => {
      const value = started.cookie.split('=')[1] ?? '';
      const attempt = JSON.parse(Buffer.from(value, 'base64url').toString());
      for (const text of [
        value,
        attempt.state,
        attempt.nonce,
        attempt.verifier,
      ])
        secrets.add(text);
      return started;
    };
    const run = async (options: Options, query?: Record<string, string>) => {
      const s = await setup({ ...options, logger });
      const started = keep(s.enter());
      if (query !== undefined) {
        await s.back(
          `${APP}/_enter/back?${new URLSearchParams({ state: started.state, ...query })}`,
          started.cookie,
        );
        return s;
      }
      const url = await s.confirm(started.auth);
      secrets.add(new URL(url).searchParams.get('code') ?? '');
      await s.back(url, started.cookie);
      for (const pass of s.issued) secrets.add(pass);
      return s;
    };
    const throwing = async (who: TelegramPerson): Promise<SignInPerson> => {
      throw new Error(`leaky ${who.name} ${who.username} ${who.id}`);
    };

    await run({});
    await run({}, { error: 'access_denied' });
    await run({}, { error: 'leaky' });
    await run({}, { code: 'code-secret', state: 'leaky' });
    await run({ person: async () => ({ kind: 'unknown' }) });
    await run({ person: async () => ({ kind: 'busy' }) });
    await run({ person: throwing });
    for (const answer of [
      () => Response.json({ error: 'invalid_grant', leaky: 'leaky' }),
      () => Response.json({ error: 'leaky' }, { status: 401 }),
      () => new Response('leaky', { status: 503 }),
      () => Response.json({ id_token: 'leaky.leaky.leaky' }),
    ]) {
      await run(
        { telegram: telegramAnswering(answer).origin },
        { code: 'code-secret' },
      );
    }

    const text = JSON.stringify(logger.records);
    for (const secret of secrets) expect(text).not.toContain(secret);
    const metas = logger.records.map((record) => record.meta ?? {});
    expect(new Set(metas.map((meta) => meta.why))).toEqual(
      new Set([
        'done',
        'denied',
        'silent',
        'late',
        'lost',
        'ours',
        'busy',
        'unknown',
      ]),
    );
    for (const meta of metas) {
      for (const key of Object.keys(meta)) {
        expect(['why', 'step', 'status', 'error', 'ms']).toContain(key);
      }
      expect(meta.ms).toBeNumber();
    }
    for (const { level, meta } of logger.records) {
      expect(level).toBe(
        meta?.why === 'ours' ? 'error' : meta?.why === 'done' ? 'info' : 'warn',
      );
    }
    expect(metas).toContainEqual(
      expect.objectContaining({
        why: 'late',
        step: 'exchange',
        status: 200,
        error: 'invalid_grant',
      }),
    );
  });

  it('упавшая база пропусков не выносит своего текста наружу', async () => {
    const s = await setup();
    s.passes.issue = () => {
      throw new Error(`диск: ${STAND_CLIENT.secret}`);
    };

    const sent = await s.signIn();

    expect(why(sent)).toBe('ours');
    expect(JSON.stringify(s.logger.records)).not.toContain(STAND_CLIENT.secret);
  });
});

describe('вход поверх живого входа', () => {
  const BORIS = 'uuid-boris';

  /** Под cookie уже Анна; приложение отвечает на новый вход `answer`. */
  const over = async (
    answer: SignInPerson = { kind: 'known', uuid: BORIS },
    link: 'yes' | 'no' = 'yes',
  ) => {
    const s = await setup({ person: async () => answer });
    const old = s.passes.issue(ANNA);
    const done = await s.signInOver(`${s.cookie}=${old}`, link);
    return { s, old, ...done };
  };

  it('в попытке отпечаток прежнего пропуска, самого пропуска нет', async () => {
    const { old, started } = await over();
    const held = Buffer.from(
      started.cookie.slice(started.cookie.indexOf('=') + 1),
      'base64url',
    ).toString();

    expect(JSON.parse(held).prior).toBe(hashOf(old));
    expect(held).not.toContain(old);
  });

  it.each([
    ['другой человек', BORIS],
    ['тот же человек', ANNA],
  ])('%s: прежняя строка удалена, новая жива', async (_, uuid) => {
    const { s, old, sent } = await over({ kind: 'known', uuid });
    const next = s.issued.at(-1) ?? '';

    expect(why(sent)).toBe('done');
    expect(s.passes.person(old)).toBeUndefined();
    expect(s.passes.person(next)).toBe(uuid);
    expect(s.replaced).toEqual([hashOf(old)]);
  });

  it.each([
    ['отказ в Telegram', { kind: 'known', uuid: BORIS }, 'no', 'denied'],
    ['незнакомый', { kind: 'unknown' }, 'yes', 'unknown'],
    ['сервис людей молчит', { kind: 'busy' }, 'yes', 'busy'],
  ] as const)('%s — прежний вход жив', async (_, answer, link, outcome) => {
    const { s, old, sent } = await over(answer, link);

    expect(why(sent)).toBe(outcome);
    expect(s.passes.person(old)).toBe(ANNA);
    expect(s.replaced).toEqual([]);
  });

  it('повторный возврат — тот же ответ, прежний снят один раз', async () => {
    const { s, sent, url, started } = await over();

    const again = await s.back(url, started.cookie);

    expect(cookies(again)).toEqual(cookies(sent));
    expect(s.passes.person(s.issued.at(-1) ?? '')).toBe(BORIS);
    expect(s.replaced).toHaveLength(1);
  });

  it('в cookie не пропуск вошедшего (гость) — вход идёт, закрывать нечего', async () => {
    const s = await setup();

    const { sent } = await s.signInOver(`${s.cookie}=guest-pass`);

    expect(why(sent)).toBe('done');
    expect(s.replaced).toEqual([]);
  });

  it('cookie пропуска дважды — прежний не угадывается', async () => {
    const s = await setup();
    const old = s.passes.issue(ANNA);

    await s.signInOver(`${s.cookie}=${old}; ${s.cookie}=another`);

    expect(s.passes.person(old)).toBe(ANNA);
  });

  it('прежний пропуск не по форме отпечатка — попытка не читается', async () => {
    const s = await setup();
    const started = s.enter();
    const value = started.cookie.slice(started.cookie.indexOf('=') + 1);
    const forged = Buffer.from(
      JSON.stringify({
        ...JSON.parse(Buffer.from(value, 'base64url').toString()),
        prior: 'x',
      }),
    ).toString('base64url');

    const sent = await s.forged(started.state, `${s.cookie}_try=${forged}`);

    expect(why(sent)).toBe('lost');
  });
});

describe('отзыв, пока приложение узнаёт человека', () => {
  it.each([
    ['того же человека', ANNA],
    ['другого: счётчик общий', 'uuid-other'],
  ])('forgetPerson %s — busy, пропуска нет', async (_, forgotten) => {
    const logger = new MemoryLogger();
    const s: Awaited<ReturnType<typeof setup>> = await setup({
      logger,
      person: async () => {
        s.passes.forgetPerson(forgotten);
        return { kind: 'known', uuid: ANNA };
      },
    });

    const sent = await s.signIn();

    expect(why(sent)).toBe('busy');
    expect(s.issued).toEqual([]);
    expect(
      logger.records.map(({ level, meta }) => [level, meta?.step]),
    ).toEqual([['warn', 'revoked']]);
  });

  it('отзыв до «кто это» входу не мешает', async () => {
    const s = await setup();
    s.passes.forgetPerson(ANNA);

    expect(why(await s.signIn())).toBe('done');
  });

  it('незнакомый остаётся незнакомым и при отзыве', async () => {
    const s: Awaited<ReturnType<typeof setup>> = await setup({
      person: async () => {
        s.passes.forgetPerson(ANNA);
        return { kind: 'unknown' };
      },
    });

    expect(why(await s.signIn())).toBe('unknown');
  });
});

describe('настройка, с которой вход не работает, — бросок при старте', () => {
  it.each(['clientId', 'clientSecret'] as const)(
    'пустой %s — в тексте имя поля, не значение',
    async (field) => {
      const s = await setup();
      const signIn = {
        clientId: 'id-value',
        clientSecret: 'secret-value',
        person: async () => ({ kind: 'unknown' }) as const,
        passes: s.passes,
        words: SIGN_IN_WORDS,
        [field]: '',
      };

      const start = () =>
        new TelegramEntry({
          signIn,
          logger: new MemoryLogger(),
          cookie: 'example_pass',
          secure: false,
          passCookie: () => '',
          replaced: () => {},
          origins: () => [APP],
          page: { title: '', sheet: '', theme: { text: '', hash: '' } },
        });

      expect(start).toThrow(`signIn.${field}: пусто`);
      expect(start).not.toThrow('value');
    },
  );
});

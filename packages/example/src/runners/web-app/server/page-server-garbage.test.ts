import { afterEach, describe, expect, it } from 'bun:test';
import { resolve } from 'node:path';
import { useTempDir } from 'dmg-core/testing';
import { ListTasksUcDef } from 'dmg-core/testing/example';
import type { VictimOrder, VictimWord } from './page-server-garbage.fixture';

// Мусор и обрывы по HTTP и сокету процесс не убивают. Сервер — отдельным
// процессом: непойманный отказ убил бы и тест. Ждём только ответа, закрытия
// или сообщения процесса.

const tmp = useTempDir('page-server-garbage-');
const children: Bun.Subprocess[] = [];

afterEach(async () => {
  for (const child of children.splice(0)) {
    child.kill('SIGKILL');
    await child.exited;
  }
});

const COOKIE = 'example_pass';

/** Запустить жертву; `word` — следующее её сообщение, смерть — отказ. */
const victim = async (...flags: string[]) => {
  const words: VictimWord[] = [];
  let heard = Promise.withResolvers<void>();
  const child = Bun.spawn(
    [
      process.execPath,
      resolve(import.meta.dir, 'page-server-garbage.fixture.ts'),
      tmp().path,
      ...flags,
    ],
    {
      stdin: 'ignore',
      stdout: 'pipe',
      stderr: 'pipe',
      ipc: (word: VictimWord) => {
        words.push(word);
        heard.resolve();
      },
    },
  );
  children.push(child);
  const output = Promise.all([child.stdout.text(), child.stderr.text()]);
  const word = async (): Promise<VictimWord> => {
    while (words.length === 0) {
      const dead = await Promise.race([
        heard.promise.then(() => false),
        child.exited.then(() => true),
      ]);
      if (dead && words.length === 0) {
        throw new Error(`жертва умерла: ${(await output)[1]}`);
      }
      heard = Promise.withResolvers();
    }
    return words.shift() as VictimWord;
  };
  const order = (order: VictimOrder) => child.send(order);
  /** Следующий `what` задержится; разрешается, когда жертва это знает. */
  const arm = async (what: VictimOrder['what']) => {
    order({ kind: 'arm', what });
    expect(await word()).toEqual({ kind: 'armed', what });
  };
  const started = async (what: VictimOrder['what']) => {
    expect(await word()).toEqual({ kind: 'started', what });
  };
  const release = (what: VictimOrder['what']) =>
    order({ kind: 'release', what });
  const ready = await word();
  if (ready.kind !== 'ready') throw new Error('жертва не представилась');
  const { port } = ready;
  const origin = `http://127.0.0.1:${port}`;
  return { child, output, port, origin, arm, started, release };
};

type Victim = Awaited<ReturnType<typeof victim>>;

/**
 * Байты по TCP как есть. Ответ — код состояния первой строки, `0` — закрыто
 * без ответа. `wait: false` — оборвать сразу после отправки.
 */
const raw = async (
  port: number,
  bytes: string | Uint8Array,
  wait = true,
): Promise<number> => {
  const done = Promise.withResolvers<number>();
  let answer = '';
  const code = () => Number(/^HTTP\/1\.\d (\d{3})/.exec(answer)?.[1] ?? 0);
  const socket = await Bun.connect({
    hostname: '127.0.0.1',
    port,
    socket: {
      data: (_, chunk) => {
        answer += Buffer.from(chunk).toString('latin1');
        if (answer.includes('\r\n\r\n')) done.resolve(code());
      },
      close: () => done.resolve(code()),
      error: () => done.resolve(code()),
    },
  });
  socket.write(
    typeof bytes === 'string' ? Buffer.from(bytes, 'latin1') : bytes,
  );
  const result = wait ? await done.promise : 0;
  socket.end();
  return result;
};

/** Запрос целиком; `Connection: close`, чтобы соединение не копилось. */
const request = (
  line: string,
  headers: readonly string[] = [],
  host?: string,
) =>
  [
    `${line} HTTP/1.1`,
    ...(host === undefined ? [] : [`Host: ${host}`]),
    ...headers,
    'Connection: close',
    '',
    '',
  ].join('\r\n');

/** Открытый сокет: ждём `hello`, ответы и закрытие. */
const socket = async ({ port, origin }: Victim, cookie: string) => {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/_socket`, {
    headers: { Origin: origin, Cookie: cookie },
  });
  type Said = { kind: string; [key: string]: unknown };
  const queue: (Said | undefined)[] = [];
  let heard = Promise.withResolvers<void>();
  const push = (said: Said | undefined) => {
    queue.push(said);
    heard.resolve();
  };
  ws.addEventListener('message', ({ data }) => push(JSON.parse(String(data))));
  ws.addEventListener('close', () => push(undefined));
  /** Следующее сообщение сервера; `undefined` — закрыт. */
  const next = async () => {
    while (queue.length === 0) {
      await heard.promise;
      heard = Promise.withResolvers();
    }
    return queue.shift();
  };
  /** Читать до сообщения этого вида; `undefined` — закрылся раньше. */
  const until = async (kind: string) => {
    for (;;) {
      const said = await next();
      if (said === undefined || said.kind === kind) return said;
    }
  };
  return { ws, next, until };
};

/** Подписанный вход: `POST /_enter` и ссылка возврата от подставного. */
const goEnter = async ({ origin }: Victim) => {
  const left = await fetch(`${origin}/_enter`, {
    method: 'POST',
    redirect: 'manual',
    headers: { Origin: origin },
  });
  const attempt = left.headers.get('set-cookie')?.split(';')[0] ?? '';
  const page = await (await fetch(left.headers.get('location') ?? '')).text();
  const link = /id="yes" href="([^"]+)"/.exec(page)?.[1] ?? '';
  const back = new URL(link.replaceAll('&amp;', '&'));
  return { attempt, back };
};

const signIn = async (victim: Victim): Promise<string> => {
  const { attempt, back } = await goEnter(victim);
  const returned = await fetch(back, {
    redirect: 'manual',
    headers: { Cookie: attempt },
  });
  return returned.headers.get('set-cookie')?.split(';')[0] ?? '';
};

const METHODS = ['GET', 'HEAD', 'POST', 'PUT', 'OPTIONS'];
const PATHS = [
  '/',
  '/_guest',
  '/_enter',
  '/_enter/back',
  '/_enter/out',
  '/_me',
  '/_leave',
  '/_socket',
  '/health',
  '/favicon.ico',
  '/_nope',
];

/** Мусорные запросы: все собраны целиком и ждут ответа или закрытия. */
const garbage = (origin: string): string[] => {
  const host = origin.slice('http://'.length);
  const own = `Origin: ${origin}`;
  const hosts = ['', 'a b', '[', '%', ':', 'x:999999', 'évil', `${host}, b`];
  const paths = [
    '//',
    '/%',
    '/%zz',
    '/%00',
    '/../../etc/passwd',
    'http://evil.example/',
    'http://[/',
    '*',
    '',
    '/\u00ff\u00fe',
    '/_enter/back?code=%zz&state=%',
    '/_enter/back?error[]=1',
    '/_enter/out?why=__proto__&to=%zz',
    '/_enter?to=http://[',
    `/_enter?to=${'a'.repeat(9000)}`,
    `/${'a'.repeat(70_000)}`,
  ];
  const cookies = [
    'example_pass=%',
    'example_pass=',
    `example_pass=${'a'.repeat(9000)}`,
    'example_pass=a; example_pass=b',
    'example_pass_try=%%%',
    `example_pass_try=${Buffer.from('{"state":1}').toString('base64url')}`,
    '=;;;=',
    'example_pass=\u00a0\u00ff',
  ];
  const headers = [
    'Upgrade: websocket',
    'Upgrade: h2c',
    'Content-Length: -1',
    'Content-Length: abc',
    'Content-Length: 99999999999',
    'Content-Length: 5000',
    'Transfer-Encoding: nonsense',
    'Expect: 100-continue',
    'Origin: null',
    'Referer: http://[',
    'bad header without colon',
    `X-Long: ${'a'.repeat(70_000)}`,
  ];
  const upgrades = [
    ['Upgrade: websocket', 'Connection: Upgrade'],
    [
      'Upgrade: websocket',
      'Connection: Upgrade',
      'Sec-WebSocket-Key: x',
      'Sec-WebSocket-Version: 99',
    ],
  ];
  return [
    ...METHODS.flatMap((method) =>
      PATHS.map((path) => request(`${method} ${path}`, [], host)),
    ),
    ...METHODS.flatMap((method) =>
      PATHS.map((path) => request(`${method} ${path}`, [own], host)),
    ),
    ...hosts.flatMap((bad) =>
      ['/', '/_socket', '/_enter/back', '/_me'].map((path) =>
        request(`GET ${path}`, [], bad),
      ),
    ),
    request('GET /'),
    request('GET /', [`Host: ${host}`, 'Host: other'], host),
    ...paths.map((path) => request(`GET ${path}`, [], host)),
    ...paths.map((path) => request(`POST ${path}`, [own], host)),
    ...cookies.flatMap((cookie) => [
      request('GET /_me', [`Cookie: ${cookie}`], host),
      request('POST /_guest', [own, `Cookie: ${cookie}`], host),
      request('POST /_leave', [own, `Cookie: ${cookie}`], host),
      request('POST /_enter', [own, `Cookie: ${cookie}`], host),
      request('GET /_enter/back?state=a&code=b', [`Cookie: ${cookie}`], host),
      request('GET /_socket', [own, `Cookie: ${cookie}`], host),
    ]),
    ...headers.flatMap((header) => [
      request('GET /_socket', [own, header], host),
      request('POST /_guest', [own, header], host),
    ]),
    ...upgrades.map((extra) => request('GET /_socket', [own, ...extra], host)),
    'GARBAGE\r\n\r\n',
    '\r\n\r\n',
    '\x00\x01\x02\xff\xfe\r\n\r\n',
    'GET / HTTP/9.9\r\n\r\n',
    'PRI * HTTP/2.0\r\n\r\nSM\r\n\r\n',
  ];
};

const deep = `${'['.repeat(30_000)}${']'.repeat(30_000)}`;
const proto = '{"__proto__":{"polluted":1},"constructor":{"prototype":1}}';
const uc = { module: 'todo', uc: ListTasksUcDef.name };
const call = (input: string, names: { module: string; uc: string } = uc) =>
  `{"kind":"call","id":"g","call":{"module":${JSON.stringify(names.module)},"uc":${JSON.stringify(names.uc)},"requestId":"r","input":${input}}}`;

const FRAMES: (string | Uint8Array)[] = [
  '',
  '{',
  'null',
  '[]',
  '"ping"',
  '1e999',
  '{"kind":"nope"}',
  '{"kind":1e999}',
  '{"kind":"call"}',
  '{"kind":"ping","extra":1}',
  proto,
  deep,
  `{"kind":"${'a'.repeat(70_000)}"}`,
  new Uint8Array([0, 255, 1, 254]),
  ...['1e999', proto, deep, 'null', `"${'a'.repeat(60_000)}"`].map((input) =>
    call(input),
  ),
  ...['__proto__', 'constructor', 'toString', 'hasOwnProperty'].flatMap(
    (name) => [
      call('{}', { module: name, uc: name }),
      call('{}', { module: uc.module, uc: name }),
      `{"kind":"watch","watch":"${name}","address":{"screen":"${name}","params":${proto}}}`,
      `{"kind":"watch-plug","watch":"p-${name}","plug":"${name}","given":${deep}}`,
      `{"kind":"unwatch","watch":"${name}"}`,
    ],
  ),
  '{"kind":"watch","watch":"d","address":{"screen":"x","params":1e999}}',
];

describe('servePage под мусором — отдельным процессом', () => {
  it('поток мусора и обрывы по HTTP и сокету процесс не убивают', async () => {
    const server = await victim();
    const { port, origin, child } = server;

    // HTTP: каждый запрос — до ответа или закрытия, пачками.
    const requests = garbage(origin);
    const codes: number[] = [];
    for (let from = 0; from < requests.length; from += 20) {
      codes.push(
        ...(await Promise.all(
          requests.slice(from, from + 20).map((bytes) => raw(port, bytes)),
        )),
      );
    }
    expect(codes.filter((code) => code === 500)).toEqual([]);
    // Обрезанные запросы и обрыв до ответа.
    await Promise.all(
      requests
        .filter((_, index) => index % 5 === 0)
        .flatMap((bytes) => [
          raw(port, bytes.slice(0, bytes.length >> 1), false),
          raw(port, bytes, false),
        ]),
    );

    // Сокет: после каждого кадра `ping` — ответ `pong` или закрытие.
    const cookie = await signIn(server);
    let end = await socket(server, cookie);
    expect((await end.next())?.kind).toBe('hello');
    for (const frame of FRAMES) {
      end.ws.send(frame);
      end.ws.send('{"kind":"ping"}');
      if ((await end.until('pong')) !== undefined) continue;
      end = await socket(server, cookie);
      expect((await end.next())?.kind).toBe('hello');
    }
    // Больше, чем принимает сам сервер сокетов: закрытие.
    end.ws.send('a'.repeat(300_000));
    expect(await end.until('pong')).toBeUndefined();

    // Кадр, не дожидаясь `hello`.
    const early = await socket(server, cookie);
    early.ws.addEventListener('open', () => {
      early.ws.send('{');
      early.ws.send('{"kind":"ping"}');
    });
    await early.until('pong');
    early.ws.terminate();

    // Обрыв посреди вызова: действие кончается уже без спросившего.
    const calling = await socket(server, cookie);
    expect((await calling.next())?.kind).toBe('hello');
    await server.arm('call');
    calling.ws.send(call('{}'));
    await server.started('call');
    calling.ws.terminate();
    expect(await calling.next()).toBeUndefined();
    server.release('call');

    // Обрыв посреди входа: `person` отвечает, когда спросившего уже нет.
    const { attempt, back } = await goEnter(server);
    await server.arm('person');
    const gone = await Bun.connect({
      hostname: '127.0.0.1',
      port,
      socket: { data: () => {} },
    });
    gone.write(
      request(
        `GET ${back.pathname}${back.search}`,
        [`Cookie: ${attempt}`],
        back.host,
      ),
    );
    await server.started('person');
    gone.terminate();
    server.release('person');

    // Обрыв рукопожатия: половина запроса и запрос без чтения ответа.
    const hello = request(
      'GET /_socket',
      [
        `Origin: ${origin}`,
        `Cookie: ${cookie}`,
        'Upgrade: websocket',
        'Connection: Upgrade',
        'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==',
        'Sec-WebSocket-Version: 13',
      ],
      `127.0.0.1:${port}`,
    ).replace('Connection: close\r\n', '');
    for (let turn = 0; turn < 5; turn += 1) {
      await raw(port, hello.slice(0, hello.length >> 1), false);
      await raw(port, hello, false);
    }

    // Процесс жив и делает своё дело.
    expect(child.exitCode).toBeNull();
    const after = await socket(server, cookie);
    expect((await after.next())?.kind).toBe('hello');
    after.ws.send(call('{}'));
    expect(await after.until('result')).toMatchObject({
      id: 'g',
      result: { ok: true },
    });
    after.ws.close();
    expect((await fetch(`${origin}/health`)).status).toBe(200);
    child.kill('SIGTERM');
    expect(await child.exited).toBe(0);
    expect(await server.output).toEqual(['', '']);
  }, 30_000);

  it('контроль: непойманный отказ в person — процесс умер с кодом 1', async () => {
    const server = await victim('--crash');
    const { attempt, back } = await goEnter(server);

    await fetch(back, {
      redirect: 'manual',
      headers: { Cookie: attempt },
    }).catch(() => 'оборван');

    expect(await server.child.exited).toBe(1);
    expect((await server.output)[1]).toContain('контрольный отказ');
  }, 30_000);
});

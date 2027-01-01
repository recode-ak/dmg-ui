import { afterEach, describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import { launchBot } from './bot';

const TOKEN = '1000001:made-up_token';
const ORIGIN = 'https://probe.example';

const stops: (() => Promise<unknown>)[] = [];

afterEach(async () => {
  for (const stop of stops.splice(0).reverse()) await stop();
});

type Call = { method: string; body: Record<string, unknown> };

/** Подставной Bot API на петле. */
const fakeApi = ({
  username = 'probe_bot',
  refused = [] as string[],
  updates = [] as unknown[],
} = {}) => {
  const calls: Call[] = [];
  let pending = updates;
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch: async (request) => {
      const method = new URL(request.url).pathname.split('/').at(-1) ?? '';
      const body = (await request.json()) as Record<string, unknown>;
      calls.push({ method, body });
      if (refused.includes(method)) {
        // Настоящий отказ мог бы повторить присланное, в том числе токен.
        return Response.json(
          { ok: false, description: `нет: ${request.url}` },
          { status: 401 },
        );
      }
      if (method === 'getUpdates') {
        const result = pending;
        pending = [];
        if (result.length === 0) await Bun.sleep(20);
        return Response.json({ ok: true, result });
      }
      return Response.json({
        ok: true,
        result: method === 'getMe' ? { username } : true,
      });
    },
  });
  stops.push(() => server.stop(true));
  return { calls, url: `http://127.0.0.1:${server.port}` };
};

const launch = async (api: string, env: Record<string, string> = {}) => {
  const lines: string[] = [];
  const bot = await launchBot(
    { TG_BOT_TOKEN: TOKEN, PROBE_ORIGIN: ORIGIN, ...env },
    { api, port: 0, print: (line) => lines.push(line) },
  );
  if (bot !== undefined) stops.push(() => bot.stop());
  return { bot, lines };
};

const MESSAGE = {
  update_id: 1,
  message: {
    chat: { id: 555000111 },
    from: { first_name: 'Незнакомец' },
    text: 'тайный текст',
  },
};
const PRESS = {
  update_id: 2,
  callback_query: { id: 'q1', message: { chat: { id: 555000111 } } },
};

const until = async (done: () => boolean) => {
  for (let left = 200; left > 0 && !done(); left -= 1) await Bun.sleep(10);
  expect(done()).toBe(true);
};

const clean = (lines: readonly string[]) => {
  const text = lines.join('\n');
  for (const secret of [TOKEN, 'made-up', '/bot', 'http://127.0.0.1']) {
    expect(text).not.toContain(secret);
  }
  for (const personal of ['Незнакомец', 'тайный', '555000111']) {
    expect(text).not.toContain(personal);
  }
};

const sent = (calls: readonly Call[]) =>
  calls.filter(({ method }) => method === 'sendMessage');

describe('бот школы', () => {
  test.each([
    ['o_scl_bot', ''],
    ['O_Scl_Bot', '1'],
  ])('%s: отказ до любых других вызовов', async (username, webhook) => {
    const api = fakeApi({ username });

    const { bot, lines } = await launch(api.url, { BOT_WEBHOOK: webhook });

    expect(bot).toBeUndefined();
    expect(api.calls.map(({ method }) => method)).toEqual(['getMe']);
    expect(lines.join()).toContain('на этом боте работают люди');
  });

  test('процесс с негодным окружением выходит с кодом 1', async () => {
    const child = Bun.spawn(
      [process.execPath, join(import.meta.dir, 'bot.ts')],
      {
        env: { TG_BOT_TOKEN: 'made-up-not-a-token' },
        stdin: 'ignore',
        stdout: 'pipe',
        stderr: 'pipe',
      },
    );

    const out = `${await new Response(child.stdout).text()}${await new Response(child.stderr).text()}`;

    expect(await child.exited).toBe(1);
    expect(out).toContain('TG_BOT_TOKEN');
    expect(out).not.toContain('made-up');
  });
});

describe('токен не выходит наружу', () => {
  test.each(['getMe', 'deleteWebhook'])('отказ %s', async (method) => {
    const api = fakeApi({ refused: [method] });

    const { bot, lines } = await launch(api.url);

    expect(bot).toBeUndefined();
    expect(lines.join()).toContain(`${method}: отказ 401`);
    clean(lines);
  });

  test('отказ setWebhook', async () => {
    const api = fakeApi({ refused: ['setWebhook'] });

    const { bot, lines } = await launch(api.url, { BOT_WEBHOOK: '1' });

    expect(bot).toBeUndefined();
    clean(lines);
  });

  test('отказ ответа на сообщение', async () => {
    const api = fakeApi({ refused: ['sendMessage'], updates: [MESSAGE] });

    const { lines } = await launch(api.url);

    await until(() => lines.some((line) => line.includes('sendMessage')));
    clean(lines);
  });

  test('Bot API недоступен', async () => {
    const { bot, lines } = await launch('http://127.0.0.1:1');

    expect(bot).toBeUndefined();
    expect(lines).toEqual(['Bot API, getMe: не дозвались']);
  });
});

test('опрос: снимает webhook и отвечает на сообщение и на кнопку', async () => {
  const api = fakeApi({ updates: [MESSAGE, PRESS] });

  const { lines } = await launch(api.url);

  await until(() => lines.includes('отвечено на кнопку'));
  expect(api.calls.map(({ method }) => method).slice(0, 2)).toEqual([
    'getMe',
    'deleteWebhook',
  ]);
  expect(sent(api.calls).map(({ body }) => body.text)).toEqual([
    'Бот отвечает на сообщение. Режим: опрос',
    'Кнопка работает. Режим: опрос',
  ]);
  expect(sent(api.calls)[0]?.body.reply_markup).toBeDefined();
  expect(api.calls.some((c) => c.method === 'answerCallbackQuery')).toBe(true);
  clean(lines);
});

test('webhook: чужой запрос — 401, свой отвечен, при остановке снят', async () => {
  const api = fakeApi();
  const { bot, lines } = await launch(api.url, { BOT_WEBHOOK: '1' });
  const set = api.calls.find((call) => call.method === 'setWebhook')?.body;
  const hook = `http://127.0.0.1:${bot?.port}/_bot`;
  const post = (secret: string | undefined, update: unknown) =>
    fetch(hook, {
      method: 'POST',
      headers:
        secret === undefined
          ? {}
          : { 'X-Telegram-Bot-Api-Secret-Token': secret },
      body: JSON.stringify(update),
    });

  expect(set?.url).toBe(`${ORIGIN}/_bot`);
  expect((await post(undefined, MESSAGE)).status).toBe(401);
  expect((await post('not-the-secret', MESSAGE)).status).toBe(401);
  expect(sent(api.calls)).toEqual([]);

  const secret = String(set?.secret_token);
  expect((await post(secret, MESSAGE)).status).toBe(200);
  expect((await post(secret, PRESS)).status).toBe(200);
  expect(sent(api.calls).map(({ body }) => body.text)).toEqual([
    'Бот отвечает на сообщение. Режим: webhook',
    'Кнопка работает. Режим: webhook',
  ]);

  await stops.pop()?.();
  expect(api.calls.at(-1)?.method).toBe('deleteWebhook');
  clean(lines);
});

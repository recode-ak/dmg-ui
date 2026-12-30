// Проверка пробного бота до и после переключения BotFather на OpenID Connect
// Login: отвечает ли он на сообщение и на кнопку — опросом и через webhook.
//
// Токен входит в адрес Bot API. Поэтому ни адрес, ни исходная ошибка запроса
// наружу не идут: все отказы — своими словами. Имён, id и текстов сообщений
// бот не пишет.

/** Бот школы: на нём работают люди, проба его не трогает. */
const FORBIDDEN = 'o_scl_bot';
const TELEGRAM_API = 'https://api.telegram.org';
const HOOK_PATH = '/_bot';
const SECRET_HEADER = 'x-telegram-bot-api-secret-token';
const UPDATES = ['message', 'callback_query'];
const POLL_S = 30;

export type BotMode = 'опрос' | 'webhook';

type Update = {
  readonly update_id: number;
  readonly message?: { readonly chat: { readonly id: number } };
  readonly callback_query?: {
    readonly id: string;
    readonly message?: { readonly chat: { readonly id: number } };
  };
};

/** Отказ, текст которого можно показать: токена в нём нет. */
export class BotError extends Error {}

const HINTS: Record<number, string> = {
  401: ' — проверь токен',
  409: ' — этого бота уже опрашивает другой процесс',
};

const apiOf =
  (base: string, token: string) =>
  async <T>(
    method: string,
    body: Record<string, unknown> = {},
    signal?: AbortSignal,
  ): Promise<T> => {
    let status: number;
    let answer: { ok?: boolean; result?: T };
    try {
      const response = await fetch(`${base}/bot${token}/${method}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        redirect: 'error',
        signal: signal ?? AbortSignal.timeout(15_000),
      });
      status = response.status;
      answer = (await response.json()) as typeof answer;
    } catch {
      throw new BotError(`Bot API, ${method}: не дозвались`);
    }
    if (answer.ok !== true) {
      throw new BotError(
        `Bot API, ${method}: отказ ${status}${HINTS[status] ?? ''}`,
      );
    }
    return answer.result as T;
  };

export type BotSpec = {
  readonly token: string;
  /** Нет — опрос; есть — webhook на этом `https`-адресе. */
  readonly origin?: string;
  readonly port?: number;
  /** Адрес Bot API: подменяют только тесты. */
  readonly api?: string;
  readonly print?: (line: string) => void;
};

export const startBot = async ({
  token,
  origin,
  port = 8787,
  api = TELEGRAM_API,
  print = console.log,
}: BotSpec) => {
  if (!/^\d+:[\w-]+$/.test(token)) {
    throw new BotError('TG_BOT_TOKEN: не похоже на токен бота');
  }
  const call = apiOf(api, token);
  const me = await call<{ username: string }>('getMe');
  if (me.username.toLowerCase() === FORBIDDEN) {
    throw new BotError(
      `@${me.username}: на этом боте работают люди, проба его не трогает. Возьми пустой бот`,
    );
  }
  const mode: BotMode = origin === undefined ? 'опрос' : 'webhook';
  const say = (chat: number, text: string) =>
    call('sendMessage', {
      chat_id: chat,
      text: `${text}. Режим: ${mode}`,
      reply_markup: {
        inline_keyboard: [[{ text: 'Кнопка', callback_data: 'probe' }]],
      },
    });
  const reason = (error: unknown): string =>
    error instanceof BotError ? error.message : 'сбой обработки';

  /** Не бросает: отказ ответа — строка в консоли, бот работает дальше. */
  const handle = async (update: Update): Promise<void> => {
    try {
      const { message, callback_query: pressed } = update;
      if (message !== undefined) {
        print('получено: сообщение');
        await say(message.chat.id, 'Бот отвечает на сообщение');
        print('отвечено на сообщение');
      }
      if (pressed !== undefined) {
        print('получено: кнопка');
        await call('answerCallbackQuery', { callback_query_id: pressed.id });
        if (pressed.message !== undefined) {
          await say(pressed.message.chat.id, 'Кнопка работает');
        }
        print('отвечено на кнопку');
      }
    } catch (error) {
      print(reason(error));
    }
  };

  const started = () => print(`Бот @${me.username} запущен, режим: ${mode}`);
  // Накопившееся отбрасывается: ответ на старое сообщение выдал бы себя за
  // свежую проверку.
  const drop = { drop_pending_updates: true };

  if (origin === undefined) {
    await call('deleteWebhook', drop);
    const halt = new AbortController();
    const poll = async (): Promise<void> => {
      let offset = 0;
      while (!halt.signal.aborted) {
        try {
          const updates = await call<Update[]>(
            'getUpdates',
            { offset, timeout: POLL_S, allowed_updates: UPDATES },
            AbortSignal.any([
              halt.signal,
              AbortSignal.timeout((POLL_S + 10) * 1000),
            ]),
          );
          for (const update of updates) {
            offset = update.update_id + 1;
            await handle(update);
          }
        } catch (error) {
          if (halt.signal.aborted) return;
          print(reason(error));
          await Bun.sleep(2000);
        }
      }
    };
    started();
    const polling = poll();
    return {
      port: undefined,
      async stop(): Promise<void> {
        halt.abort();
        await polling;
      },
    };
  }

  const secret = crypto.randomUUID();
  let server: ReturnType<typeof Bun.serve>;
  try {
    server = Bun.serve({
      hostname: '127.0.0.1',
      port,
      fetch: async (request) => {
        if (request.headers.get(SECRET_HEADER) !== secret) {
          return new Response(null, { status: 401 });
        }
        if (
          request.method !== 'POST' ||
          new URL(request.url).pathname !== HOOK_PATH
        ) {
          return new Response(null, { status: 404 });
        }
        const update = (await request.json()) as Update;
        await handle(update);
        return new Response(null, { status: 200 });
      },
      // Текст броска в ответ и консоль не идёт.
      error: () => new Response(null, { status: 500 }),
    });
  } catch {
    throw new BotError(
      `Порт ${port} занят: останови сервер пробы, потом запускай бота`,
    );
  }
  try {
    await call('setWebhook', {
      url: `${origin}${HOOK_PATH}`,
      secret_token: secret,
      allowed_updates: UPDATES,
      ...drop,
    });
  } catch (error) {
    await server.stop(true);
    throw error;
  }
  started();
  return {
    port: server.port,
    async stop(): Promise<void> {
      try {
        await call('deleteWebhook');
      } finally {
        await server.stop(true);
      }
    },
  };
};

/** Окружение → бот; отказ — своими словами и `undefined`. */
export const launchBot = async (
  env: Readonly<Record<string, string | undefined>>,
  {
    api,
    port,
    print = console.log,
  }: Pick<BotSpec, 'api' | 'port' | 'print'> = {},
) => {
  try {
    const token = env.TG_BOT_TOKEN?.trim();
    if (!token) throw new BotError('TG_BOT_TOKEN: не задана');
    let origin: string | undefined;
    if (env.BOT_WEBHOOK === '1') {
      origin = env.PROBE_ORIGIN?.trim().replace(/\/$/, '');
      if (
        !origin?.startsWith('https://') ||
        !URL.canParse(origin) ||
        new URL(origin).origin !== origin
      ) {
        throw new BotError(
          'PROBE_ORIGIN: нужен адрес вида https://домен, без пути',
        );
      }
    }
    return await startBot({
      token,
      ...(origin === undefined ? {} : { origin }),
      ...(api === undefined ? {} : { api }),
      ...(port === undefined ? {} : { port }),
      print,
    });
  } catch (error) {
    print(error instanceof BotError ? error.message : 'Бот не запустился');
    return undefined;
  }
};

if (import.meta.main) {
  const bot = await launchBot(process.env);
  if (bot === undefined) process.exit(1);
  console.log('Ctrl+C — остановить.');
  let stopping = false;
  const shutdown = async (): Promise<void> => {
    if (stopping) process.exit(1);
    stopping = true;
    try {
      await bot.stop();
    } catch (error) {
      console.error(error instanceof BotError ? error.message : 'Сбой');
      process.exit(1);
    }
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());
}

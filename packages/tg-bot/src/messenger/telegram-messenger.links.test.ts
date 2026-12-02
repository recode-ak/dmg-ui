import { describe, expect, test } from 'bun:test';
import { ok } from 'dmg-core';
import { MemoryLogger } from 'dmg-core/testing';
import {
  type Message,
  type MessageLink,
  type MessageOption,
  TextBuilder,
} from 'dmg-ui/chat-ui';
import { MemoryBotApi } from '../../testing';
import { TelegramMessenger } from './telegram-messenger';

// Кнопка-ссылка в Telegram (D-UI-142): `Message.links` → URL-кнопки
// `{ text, url }` первыми рядами над вариантами в `reply_markup` показа,
// правки и уведомления; уход экрана снимает клавиатуру целиком, и ссылки
// вместе с ней. Небезопасный адрес отбрасывается на краю мессенджера: одна
// запись `warn` без адреса, остальные ссылки и варианты на месте, броска нет.

const PEER = '42';
const CHAT = 42;

const JOIN: MessageLink = {
  label: 'Войти в группу',
  url: 'https://example.org/join',
};
const HELP: MessageLink = { label: 'Справка', url: 'https://example.org/help' };
const OPTIONS: readonly MessageOption[] = [
  { ref: 'r1', label: 'Сделано' },
  { ref: 'r2', label: 'Отмена' },
];

const message = (
  options: readonly MessageOption[] = [],
  links: readonly MessageLink[] = [],
): Message => ({
  kind: 'text',
  text: TextBuilder.of('Войди'),
  options,
  ...(links.length > 0 ? { links } : {}),
});

const setup = () => {
  const api = new MemoryBotApi();
  const logger = new MemoryLogger();
  return { api, logger, messenger: new TelegramMessenger({ api, logger }) };
};

const warns = (logger: MemoryLogger) =>
  logger.records.filter((record) => record.level === 'warn');

const JOIN_ROW = [{ text: JOIN.label, url: JOIN.url }];
const HELP_ROW = [{ text: HELP.label, url: HELP.url }];
const URL_ROWS = [JOIN_ROW, HELP_ROW];
const OPTION_ROWS = [
  [{ text: 'Сделано', callback_data: 'r1' }],
  [{ text: 'Отмена', callback_data: 'r2' }],
];

describe('TelegramMessenger — кнопка-ссылка в показе', () => {
  test('show: ссылки — первыми рядами над вариантами, в sendMessage и в клавиатуре чата', async () => {
    const { api, messenger } = setup();

    expect(await messenger.show(PEER, message(OPTIONS, [JOIN, HELP]))).toEqual(
      ok('1'),
    );

    const [call] = api.journal;
    expect(call?.method).toBe('sendMessage');
    expect(call?.method === 'sendMessage' && call.params.reply_markup).toEqual({
      inline_keyboard: [...URL_ROWS, ...OPTION_ROWS],
    });
    expect(api.chat(CHAT)[0]?.keyboard).toEqual([...URL_ROWS, ...OPTION_ROWS]);
  });

  test('show только со ссылкой, без вариантов — reply_markup есть', async () => {
    const { api, messenger } = setup();

    await messenger.show(PEER, message([], [JOIN]));

    expect(api.chat(CHAT)[0]?.keyboard).toEqual([JOIN_ROW]);
  });

  test('notify со ссылкой — тот же sendMessage с URL-кнопкой', async () => {
    const { api, messenger } = setup();

    expect(await messenger.notify(PEER, message(OPTIONS, [JOIN]))).toEqual(
      ok('1'),
    );

    expect(api.chat(CHAT)[0]?.keyboard).toEqual([JOIN_ROW, ...OPTION_ROWS]);
  });
});

describe('TelegramMessenger — кнопка-ссылка в правке и уходе', () => {
  test('update на сообщение со ссылкой — editMessageText с URL-кнопкой', async () => {
    const { api, messenger } = setup();
    await messenger.show(PEER, message(OPTIONS));

    expect(await messenger.update(PEER, '1', message(OPTIONS, [JOIN]))).toEqual(
      ok({ handle: '1', edited: true }),
    );

    expect(api.chat(CHAT)[0]?.keyboard).toEqual([JOIN_ROW, ...OPTION_ROWS]);
  });

  test('update: поменялся только адрес ссылки — правка принята, клавиатура с новым адресом', async () => {
    const { api, messenger } = setup();
    await messenger.show(PEER, message([], [JOIN]));
    const moved = { ...JOIN, url: 'https://example.org/moved' };

    expect(await messenger.update(PEER, '1', message([], [moved]))).toEqual(
      ok({ handle: '1', edited: true }),
    );

    expect(api.chat(CHAT)[0]?.keyboard).toEqual([
      [{ text: moved.label, url: moved.url }],
    ]);
    expect(api.chat(CHAT)[0]?.edits).toBe(1);
  });

  test('retire без нажатого — клавиатура снята целиком, ссылка вместе с вариантами', async () => {
    const { api, messenger } = setup();
    const shown = message(OPTIONS, [JOIN]);
    await messenger.show(PEER, shown);

    expect(await messenger.retire(PEER, '1', shown)).toEqual(ok());

    expect(api.chat(CHAT)[0]?.keyboard).toEqual([]);
  });

  test('retire с нажатым — правка текста со строкой выбора, клавиатура и ссылки сняты', async () => {
    const { api, messenger } = setup();
    const shown = message(OPTIONS, [JOIN]);
    await messenger.show(PEER, shown);

    await messenger.retire(PEER, '1', shown, 'r1');

    expect(api.chat(CHAT)[0]?.keyboard).toEqual([]);
    expect(api.chat(CHAT)[0]?.text).toContain('Сделано');
  });
});

describe('TelegramMessenger — небезопасный адрес ссылки', () => {
  const BAD: MessageLink = {
    label: 'Плохая',
    url: 'https://t.me@evil.example/zq-secret',
  };

  test('отброшена одна ссылка: остальные и варианты на месте, одна запись warn, адрес не в логе', async () => {
    const { api, logger, messenger } = setup();

    expect(await messenger.show(PEER, message(OPTIONS, [BAD, JOIN]))).toEqual(
      ok('1'),
    );

    expect(api.chat(CHAT)[0]?.keyboard).toEqual([JOIN_ROW, ...OPTION_ROWS]);
    expect(warns(logger)).toHaveLength(1);
    expect(JSON.stringify(logger.records)).not.toContain('evil');
    expect(JSON.stringify(logger.records)).not.toContain('zq-secret');
    expect(JSON.stringify(logger.records)).not.toContain(BAD.label);
  });

  test('отброшены все ссылки, вариантов нет — сообщение уходит без reply_markup', async () => {
    const { api, logger, messenger } = setup();

    expect(await messenger.show(PEER, message([], [BAD]))).toEqual(ok('1'));

    const [call] = api.journal;
    expect(
      call?.method === 'sendMessage' && call.params.reply_markup,
    ).toBeUndefined();
    expect(warns(logger)).toHaveLength(1);
  });

  test.each([
    ['show', (m: TelegramMessenger) => m.show(PEER, message([], [BAD]))],
    ['notify', (m: TelegramMessenger) => m.notify(PEER, message([], [BAD]))],
    [
      'update',
      (m: TelegramMessenger) => m.update(PEER, '1', message([], [BAD])),
    ],
  ] as const)(
    '%s: одна запись warn с именем операции',
    async (operation, call) => {
      const { logger, messenger } = setup();
      await messenger.show(PEER, message());

      await call(messenger);

      expect(warns(logger)).toHaveLength(1);
      expect(warns(logger)[0]?.meta).toMatchObject({ operation });
    },
  );

  test('безопасные ссылки — записей warn нет', async () => {
    const { logger, messenger } = setup();

    await messenger.show(PEER, message(OPTIONS, [JOIN, HELP]));

    expect(logger.records).toEqual([]);
  });
});

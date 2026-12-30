import { describe, expect, test } from 'bun:test';
import * as v from 'valibot';
import { ClientMessage, ServerMessage } from './page-messages';

// Схема `hello`: контекст рендера соединения; субъект — необязательный JSON,
// форму которого знает проект, а не канал.

const CONTEXT = {
  locale: 'ru-RU',
  timeZone: 'Asia/Oral',
  delegate: false,
  readOnly: false,
};

const parse = (context: unknown) =>
  v.safeParse(ServerMessage, { kind: 'hello', context });

describe('ServerMessage — hello', () => {
  test('без subject — проходит схему, ключа subject в результате нет', () => {
    const parsed = parse(CONTEXT);

    expect(parsed.success).toBe(true);
    expect(parsed.success && parsed.output).toEqual({
      kind: 'hello',
      context: CONTEXT,
    });
    expect(
      parsed.success &&
        parsed.output.kind === 'hello' &&
        'subject' in parsed.output.context,
    ).toBe(false);
  });

  test.each([
    ['объект', { uuid: 'u-1', roles: ['admin'] }],
    ['строка', 'u-1'],
    ['число', 7],
    ['список', ['u-1']],
    ['null', null],
  ])(
    'с subject — %s: проходит схему, значение сохранено как есть',
    (_name, subject) => {
      const parsed = parse({ ...CONTEXT, subject });

      expect(parsed.success).toBe(true);
      expect(
        parsed.success && parsed.output.kind === 'hello'
          ? parsed.output.context.subject
          : 'не hello',
      ).toEqual(subject);
    },
  );

  test('прочие поля контекста по-прежнему обязательны: без delegate — отказ', () => {
    const { delegate: _delegate, ...rest } = CONTEXT;

    expect(parse({ ...rest, subject: { uuid: 'u-1' } }).success).toBe(false);
  });
});

// Схема `notification`: кнопки-ссылки уведомления (D-UI-168) — необязательный
// список `{ name, link }`; элемент строгий, как конверт. Без `outlinks`
// сообщение прежнее.
describe('ServerMessage — notification с outlinks', () => {
  const NOTE = {
    kind: 'notification' as const,
    notification: 'exampleUi/todo/taskAssigned',
    data: { title: 'Сыр' },
    links: [],
    eventId: 'e-1',
  };
  const OUTLINK = { name: 'details', link: 'https://example.org/tasks/1' };
  const parse = (message: unknown) => v.safeParse(ServerMessage, message);

  test('с outlinks — проходит схему, список как пришёл', () => {
    const parsed = parse({ ...NOTE, outlinks: [OUTLINK] });

    expect(parsed.success).toBe(true);
    expect(parsed.success && parsed.output).toEqual({
      ...NOTE,
      outlinks: [OUTLINK],
    });
  });

  test('без outlinks — проходит схему, ключа outlinks в результате нет', () => {
    const parsed = parse(NOTE);

    expect(parsed.success).toBe(true);
    expect(parsed.success && 'outlinks' in parsed.output).toBe(false);
  });

  test.each([
    ['лишний ключ в элементе', [{ ...OUTLINK, label: 'Открыть' }]],
    ['пустое имя', [{ ...OUTLINK, name: '' }]],
    ['имя длиннее 256 символов', [{ ...OUTLINK, name: 'x'.repeat(257) }]],
    ['адрес не строка', [{ ...OUTLINK, link: 5 }]],
    ['нет адреса', [{ name: 'details' }]],
    ['не список', OUTLINK],
  ])('%s — не по схеме', (_name, outlinks) => {
    expect(parse({ ...NOTE, outlinks }).success).toBe(false);
  });
});

// Пульс (D-UI-265): `ping` и `pong` — без номера и строгие.
describe('ping и pong', () => {
  test.each([
    ['ping — сообщение клиента', ClientMessage, { kind: 'ping' }, true],
    ['pong — сообщение сервера', ServerMessage, { kind: 'pong' }, true],
    ['ping с лишним полем', ClientMessage, { kind: 'ping', id: '1' }, false],
    ['pong с лишним полем', ServerMessage, { kind: 'pong', id: '1' }, false],
    ['ping от сервера', ServerMessage, { kind: 'ping' }, false],
    ['pong от клиента', ClientMessage, { kind: 'pong' }, false],
  ] as const)('%s — %s', (_name, schema, message, passes) => {
    expect(v.safeParse(schema, message).success).toBe(passes);
  });
});

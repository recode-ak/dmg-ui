import { describe, expect, test } from 'bun:test';
import { err, ok } from 'dmg-core';
import type {
  Message,
  MessageOption,
  MessengerCapabilities,
} from 'dmg-ui/chat-ui';
import type { ChatLine } from '..';
import { MemoryMessenger } from './memory-messenger';

// Подставной мессенджер в памяти: одна реализация порта, поведение выводится
// из возможностей. Правка — только при `edit`; окно инициативы — по часам
// теста; сообщение, которое страж изменил бы, и пустой текст без вариантов
// отвергаются. Недоставка — значение и запись `undelivered` в журнале.
// `chat` — тот же журнал глазами собеседника: что он видит и что ушло.
// Порт сообщества — только у `editing`: операция пишет запись `community`,
// `failNext` действует и на неё. Темы (D-UI-140): хранилище по сообществу,
// handle `t<N>`, запись журнала `topic`; удаление неизвестной темы — `ok`
// (повтор безопасен), правка и запись в неизвестную — `rejected`.
// Кнопки-ссылки (D-UI-142): `editing` объявляет `links: { url: 2048 }`, `windowed`
// — нет; небезопасный адрес и сообщение, которое страж изменил бы, — `rejected`.

const DAY = 86_400_000;
const T0 = 1_700_000_000_000;
const A = 'peer-a';
const B = 'peer-b';

const message = (
  text: string,
  options: readonly MessageOption[] = [],
): Message => ({ kind: 'text', text: [{ text, styles: [] }], options });

const HELLO = message('Привет');
const BYE = message('Пока');

/** Часы теста: `now` двигает сам тест. */
const clock = () => {
  const time = { now: T0 };
  return { time, read: () => time.now };
};

const option = (n: number, label = `Вариант ${n}`): MessageOption => ({
  ref: `r${n}`,
  label,
});

describe('MemoryMessenger — наборы возможностей', () => {
  test('editing — правит, вариантов много, писать первым можно всегда', () => {
    const { name, community, ...rest } = MemoryMessenger.editing().capabilities;

    expect(name.length).toBeGreaterThan(0);
    expect(rest).toStrictEqual({
      kinds: ['text'],
      edit: true,
      text: { max: 4096, unit: 'utf16' },
      textWithOptions: { max: 4096, unit: 'utf16' },
      options: { max: 100, label: { max: 64, unit: 'grapheme' }, ref: 64 },
      pressAnswer: { max: 200, unit: 'utf16' },
      form: false,
      initiative: { kind: 'always' },
      links: { url: 2048 },
    });
    expect([...community.signals].sort()).toEqual([
      'added',
      'joined',
      'left',
      'removed',
      'requested',
    ]);
    expect([...community.operations].sort()).toEqual([
      'approve',
      'decline',
      'exclude',
      'invite',
    ]);
    expect(community.topic).toEqual({ title: { max: 128, unit: 'grapheme' } });
  });

  test('windowed — не правит, три варианта, окно инициативы на сутки', () => {
    const { name, ...rest } = MemoryMessenger.windowed(() => T0).capabilities;

    expect(name.length).toBeGreaterThan(0);
    expect(rest).toStrictEqual({
      kinds: ['text'],
      edit: false,
      text: { max: 4096, unit: 'codePoint' },
      textWithOptions: { max: 1024, unit: 'codePoint' },
      options: { max: 3, label: { max: 24, unit: 'grapheme' }, ref: 256 },
      form: false,
      initiative: { kind: 'window', ms: DAY },
      community: { signals: [], operations: [] },
    });
  });

  test('возможности, переданные в конструктор, — те же', () => {
    const capabilities = MemoryMessenger.editing().capabilities;

    expect(new MemoryMessenger({ capabilities }).capabilities).toBe(
      capabilities,
    );
  });
});

describe('MemoryMessenger — показ и правка', () => {
  test('show выдаёт handle и пишет sent', async () => {
    const port = MemoryMessenger.editing();

    expect(await port.show(A, HELLO)).toEqual(ok('m1'));
    expect(port.journal).toEqual([
      { op: 'sent', via: 'show', peer: A, handle: 'm1', message: HELLO },
    ]);
  });

  test('editing: update показанного сообщения — правка на месте, тот же handle', async () => {
    const port = MemoryMessenger.editing();
    await port.show(A, HELLO);

    expect(await port.update(A, 'm1', BYE)).toEqual(
      ok({ handle: 'm1', edited: true }),
    );
    expect(port.journal.at(-1)).toEqual({
      op: 'edited',
      peer: A,
      handle: 'm1',
      message: BYE,
    });
  });

  test('editing: update неизвестного handle — новое сообщение и edited: false', async () => {
    const port = MemoryMessenger.editing();
    await port.show(A, HELLO);

    expect(await port.update(A, 'm9', BYE)).toEqual(
      ok({ handle: 'm2', edited: false }),
    );
    expect(port.journal.at(-1)).toEqual({
      op: 'sent',
      via: 'update',
      peer: A,
      handle: 'm2',
      message: BYE,
    });
  });

  test('editing: update чужого handle другого собеседника — новое сообщение', async () => {
    const port = MemoryMessenger.editing();
    await port.show(A, HELLO);

    expect(await port.update(B, 'm1', BYE)).toEqual(
      ok({ handle: 'm2', edited: false }),
    );
    expect(port.journal.at(-1)).toMatchObject({ op: 'sent', peer: B });
  });

  test('windowed: update — всегда новое сообщение, прежнее остаётся в журнале', async () => {
    const port = MemoryMessenger.windowed(() => T0);
    await port.show(A, HELLO);

    expect(await port.update(A, 'm1', BYE)).toEqual(
      ok({ handle: 'm2', edited: false }),
    );
    expect(port.journal).toEqual([
      { op: 'sent', via: 'show', peer: A, handle: 'm1', message: HELLO },
      { op: 'sent', via: 'update', peer: A, handle: 'm2', message: BYE },
    ]);
  });

  test('handle уникальны между собеседниками — сквозной счётчик', async () => {
    const port = MemoryMessenger.editing();

    const handles = [
      await port.show(A, HELLO),
      await port.show(B, HELLO),
      await port.notify(A, HELLO),
    ];

    expect(handles).toEqual([ok('m1'), ok('m2'), ok('m3')]);
  });
});

describe('MemoryMessenger — снятие вариантов и ответ на нажатие', () => {
  test('editing: retire пишет retired с нажатым вариантом', async () => {
    const port = MemoryMessenger.editing();
    const asked = message('Выбери', [option(1), option(2)]);
    await port.show(A, asked);

    expect(await port.retire(A, 'm1', asked, 'r2')).toEqual(ok());
    expect(port.journal.at(-1)).toEqual({
      op: 'retired',
      peer: A,
      handle: 'm1',
      message: asked,
      chosen: 'r2',
    });
  });

  test('editing: retire без нажатого — запись без поля chosen', async () => {
    const port = MemoryMessenger.editing();
    await port.show(A, HELLO);

    await port.retire(A, 'm1', HELLO);

    expect(port.journal.at(-1)).toStrictEqual({
      op: 'retired',
      peer: A,
      handle: 'm1',
      message: HELLO,
    });
  });

  test('windowed: retire — ok без записи', async () => {
    const port = MemoryMessenger.windowed(() => T0);
    await port.show(A, HELLO);

    expect(await port.retire(A, 'm1', HELLO, 'r1')).toEqual(ok());
    expect(port.journal).toHaveLength(1);
  });

  test('editing: answer пишет answered с текстом', async () => {
    const port = MemoryMessenger.editing();

    expect(await port.answer(A, 'press-1', 'Принято')).toEqual(ok());
    expect(port.journal).toEqual([
      { op: 'answered', peer: A, press: 'press-1', text: 'Принято' },
    ]);
  });

  test('editing: answer без текста — запись без поля text', async () => {
    const port = MemoryMessenger.editing();

    await port.answer(A, 'press-1');

    expect(port.journal).toStrictEqual([
      { op: 'answered', peer: A, press: 'press-1' },
    ]);
  });

  test('windowed: answer — ok без записи', async () => {
    const port = MemoryMessenger.windowed(() => T0);

    expect(await port.answer(A, 'press-1', 'Принято')).toEqual(ok());
    expect(port.journal).toEqual([]);
  });
});

describe('MemoryMessenger — окно инициативы', () => {
  test('инициатива до контакта — window с записью undelivered', async () => {
    const port = MemoryMessenger.windowed(clock().read);

    expect(await port.show(A, HELLO, { initiative: true })).toEqual(
      err({ reason: 'window' }),
    );
    expect(await port.update(A, 'm1', HELLO, { initiative: true })).toEqual(
      err({ reason: 'window' }),
    );
    expect(port.journal).toEqual([
      { op: 'undelivered', via: 'show', peer: A, reason: 'window' },
      { op: 'undelivered', via: 'update', peer: A, reason: 'window' },
    ]);
  });

  test('notify — всегда по инициативе: до контакта window', async () => {
    const port = MemoryMessenger.windowed(clock().read);

    expect(await port.notify(A, HELLO)).toEqual(err({ reason: 'window' }));
    expect(port.journal).toEqual([
      { op: 'undelivered', via: 'notify', peer: A, reason: 'window' },
    ]);
  });

  test('после heard инициатива проходит', async () => {
    const port = MemoryMessenger.windowed(clock().read);
    port.heard(A);

    expect(await port.show(A, HELLO, { initiative: true })).toEqual(ok('m1'));
    expect(await port.notify(A, HELLO)).toEqual(ok('m2'));
  });

  test('ответ без признака инициативы проходит всегда и открывает окно', async () => {
    const port = MemoryMessenger.windowed(clock().read);

    expect(await port.show(A, HELLO)).toEqual(ok('m1'));
    expect(await port.notify(A, BYE)).toEqual(ok('m2'));
  });

  test('окно открыто строго меньше ms от последнего контакта', async () => {
    const { time, read } = clock();
    const port = MemoryMessenger.windowed(read);
    port.heard(A);

    time.now = T0 + DAY - 1;
    expect(await port.notify(A, HELLO)).toEqual(ok('m1'));

    time.now = T0 + DAY;
    expect(await port.notify(A, HELLO)).toEqual(err({ reason: 'window' }));
  });

  test('после сдвига часов на окно — window, новый heard открывает снова', async () => {
    const { time, read } = clock();
    const port = MemoryMessenger.windowed(read);
    await port.show(A, HELLO);

    time.now = T0 + DAY;
    expect(await port.show(A, BYE, { initiative: true })).toEqual(
      err({ reason: 'window' }),
    );

    port.heard(A);
    expect(await port.show(A, BYE, { initiative: true })).toEqual(ok('m2'));
  });

  test('окно у каждого собеседника своё', async () => {
    const port = MemoryMessenger.windowed(clock().read);
    port.heard(A);

    expect(await port.notify(B, HELLO)).toEqual(err({ reason: 'window' }));
    expect(await port.notify(A, HELLO)).toEqual(ok('m1'));
  });

  test('editing (always): notify без контакта проходит', async () => {
    const port = MemoryMessenger.editing();

    expect(await port.notify(A, HELLO)).toEqual(ok('m1'));
    expect(port.journal).toEqual([
      { op: 'sent', via: 'notify', peer: A, handle: 'm1', message: HELLO },
    ]);
  });

  test('afterContact: закрыто до первого контакта, потом всегда', async () => {
    const { time, read } = clock();
    const capabilities: MessengerCapabilities = {
      ...MemoryMessenger.windowed(read).capabilities,
      initiative: { kind: 'afterContact' },
    };
    const port = new MemoryMessenger({ capabilities, clock: read });

    expect(await port.notify(A, HELLO)).toEqual(err({ reason: 'window' }));

    port.heard(A);
    time.now = T0 + 365 * DAY;

    expect(await port.notify(A, HELLO)).toEqual(ok('m1'));
    expect(await port.notify(B, HELLO)).toEqual(err({ reason: 'window' }));
  });

  test('afterContact: ответ тоже считается контактом', async () => {
    const capabilities: MessengerCapabilities = {
      ...MemoryMessenger.windowed(() => T0).capabilities,
      initiative: { kind: 'afterContact' },
    };
    const port = new MemoryMessenger({ capabilities, clock: () => T0 });

    await port.show(A, HELLO);

    expect(await port.notify(A, BYE)).toEqual(ok('m2'));
  });
});

describe('MemoryMessenger — строгость к лимитам', () => {
  const rejected = (via: 'show' | 'update' | 'retire' | 'answer' | 'notify') =>
    ({ op: 'undelivered', via, peer: A, reason: 'rejected' }) as const;

  test.each([
    [
      'лишний вариант',
      message(
        'Выбери',
        [1, 2, 3, 4].map((n) => option(n)),
      ),
    ],
    ['текст с вариантами длиннее 1024', message('a'.repeat(1025), [option(1)])],
    ['текст без вариантов длиннее 4096', message('a'.repeat(4097))],
    [
      'подпись длиннее 24 графем',
      message('Выбери', [option(1, 'д'.repeat(25))]),
    ],
    [
      'ссылка длиннее 256',
      message('Выбери', [{ ref: 'r'.repeat(257), label: 'Да' }]),
    ],
    ['пустой текст без вариантов', { kind: 'text', text: [], options: [] }],
  ] as const)(
    'windowed: %s — rejected с записью undelivered',
    async (_, bad) => {
      const port = MemoryMessenger.windowed(() => T0);

      expect(await port.show(A, bad)).toEqual(err({ reason: 'rejected' }));
      expect(port.journal).toEqual([rejected('show')]);
    },
  );

  test('ровно на пределах — доставлено', async () => {
    const port = MemoryMessenger.windowed(() => T0);
    const edge = message('a'.repeat(1024), [
      { ref: 'r'.repeat(256), label: 'д'.repeat(24) },
      option(2),
      option(3),
    ]);

    expect(await port.show(A, edge)).toEqual(ok('m1'));
  });

  test('пустой текст с вариантами — доставлено', async () => {
    const port = MemoryMessenger.windowed(() => T0);

    expect(
      await port.show(A, { kind: 'text', text: [], options: [option(1)] }),
    ).toEqual(ok('m1'));
  });

  test.each([
    ['update', (p: MemoryMessenger, m: Message) => p.update(A, 'm1', m)],
    ['retire', (p: MemoryMessenger, m: Message) => p.retire(A, 'm1', m)],
    ['notify', (p: MemoryMessenger, m: Message) => p.notify(A, m)],
  ] as const)(
    'editing: %s сверх лимита подписи — rejected',
    async (via, call) => {
      const port = MemoryMessenger.editing();

      expect(
        await call(port, message('Выбери', [option(1, 'д'.repeat(65))])),
      ).toEqual(err({ reason: 'rejected' }));
      expect(port.journal).toEqual([rejected(via)]);
    },
  );

  test('editing: answer длиннее pressAnswer — rejected', async () => {
    const port = MemoryMessenger.editing();

    expect(await port.answer(A, 'press-1', 'a'.repeat(201))).toEqual(
      err({ reason: 'rejected' }),
    );
    expect(port.journal).toEqual([rejected('answer')]);
  });

  test('на ожидаемые случаи не бросает', async () => {
    const port = MemoryMessenger.windowed(() => T0);
    const huge = message('Выбери', [
      { ref: 'r'.repeat(1000), label: 'д'.repeat(100) },
    ]);

    await expect(port.show(A, huge)).resolves.toEqual(
      err({ reason: 'rejected' }),
    );
    await expect(port.notify(B, HELLO)).resolves.toEqual(
      err({ reason: 'window' }),
    );
  });
});

describe('MemoryMessenger — кнопки-ссылки (D-UI-142)', () => {
  const JOIN = { label: 'Войти в группу', url: 'https://example.org/join' };
  const linked = (
    links: NonNullable<Message['links']>,
    options: readonly MessageOption[] = [],
  ): Message => ({ ...message('Войди', options), links });
  const rejected = (via: 'show' | 'update' | 'notify') =>
    ({ op: 'undelivered', via, peer: A, reason: 'rejected' }) as const;

  test('сообщение со ссылкой доставлено: журнал и chat хранят ссылки как отправлены', async () => {
    const port = MemoryMessenger.editing();
    const sent = linked([JOIN], [option(1)]);

    expect(await port.show(A, sent)).toEqual(ok('m1'));

    expect(port.journal).toEqual([
      { op: 'sent', via: 'show', peer: A, handle: 'm1', message: sent },
    ]);
    expect(port.chat(A)[0]?.message.links).toEqual([JOIN]);
  });

  test('правка сообщения со ссылкой — запись edited со ссылками', async () => {
    const port = MemoryMessenger.editing();
    await port.show(A, HELLO);
    const next = linked([JOIN]);

    expect(await port.update(A, 'm1', next)).toEqual(
      ok({ handle: 'm1', edited: true }),
    );

    expect(port.chat(A)[0]?.message.links).toEqual([JOIN]);
  });

  test.each([
    ['javascript:', 'javascript:alert(1)'],
    ['data:', 'data:text/html,x'],
    ['file:', 'file:///etc/passwd'],
    ['userinfo', 'https://t.me@evil.example/x'],
    ['без схемы', 'example.org/join'],
    ['пробел в адресе', 'https://example.org/a b'],
  ])(
    'небезопасный адрес (%s) — rejected с записью undelivered',
    async (_, url) => {
      const port = MemoryMessenger.editing();
      const bad = linked([{ label: 'Нажми', url }]);

      expect(await port.show(A, bad)).toEqual(err({ reason: 'rejected' }));
      expect(await port.notify(A, bad)).toEqual(err({ reason: 'rejected' }));
      await port.show(A, HELLO);
      expect(await port.update(A, 'm1', bad)).toEqual(
        err({ reason: 'rejected' }),
      );
      expect(
        port.journal.filter((entry) => entry.op === 'undelivered'),
      ).toEqual([rejected('show'), rejected('notify'), rejected('update')]);
      expect(port.chat(A)).toHaveLength(1);
    },
  );

  test('адрес на пределе 2048 байт — доставлено, на байт длиннее — rejected', async () => {
    const port = MemoryMessenger.editing();
    const prefix = 'https://example.org/';
    const edge = `${prefix}${'a'.repeat(2048 - prefix.length)}`;

    expect(await port.show(A, linked([{ label: 'Да', url: edge }]))).toEqual(
      ok('m1'),
    );
    expect(
      await port.show(A, linked([{ label: 'Да', url: `${edge}a` }])),
    ).toEqual(err({ reason: 'rejected' }));
  });

  test('подпись ссылки длиннее лимита подписи (64 графемы) — rejected: страж изменил бы сообщение', async () => {
    const port = MemoryMessenger.editing();

    expect(
      await port.show(A, linked([{ label: 'д'.repeat(65), url: JOIN.url }])),
    ).toEqual(err({ reason: 'rejected' }));
  });

  test('ссылки и варианты сверх лимита вариантов (100 вместе) — rejected', async () => {
    const port = MemoryMessenger.editing();
    const options = Array.from({ length: 100 }, (_, i) => option(i + 1));

    expect(await port.show(A, linked([JOIN], options))).toEqual(
      err({ reason: 'rejected' }),
    );
    expect(await port.show(A, linked([JOIN], options.slice(1)))).toEqual(
      ok('m1'),
    );
  });

  test('заданный сбой действует и на сообщение со ссылкой', async () => {
    const port = MemoryMessenger.editing();
    port.failNext('unavailable');

    expect(await port.show(A, linked([JOIN]))).toEqual(
      err({ reason: 'unavailable' }),
    );
    expect(await port.show(A, linked([JOIN]))).toEqual(ok('m1'));
  });
});

describe('MemoryMessenger.chat — беседа глазами собеседника', () => {
  test('сообщения по порядку появления с последним содержимым и числом правок', async () => {
    const port = MemoryMessenger.editing();
    const asked = message('Выбери', [option(1)]);
    await port.show(A, HELLO);
    await port.show(A, asked);
    await port.update(A, 'm1', BYE);
    await port.update(A, 'm1', asked);

    const lines: readonly ChatLine[] = port.chat(A);

    expect(lines).toStrictEqual([
      { handle: 'm1', message: asked, edits: 2, retired: false },
      { handle: 'm2', message: asked, edits: 0, retired: false },
    ]);
  });

  test('уход сообщения — признак и ссылка нажатого; без нажатого — без поля chosen', async () => {
    const port = MemoryMessenger.editing();
    const asked = message('Выбери', [option(1), option(2)]);
    await port.show(A, asked);
    await port.show(A, asked);
    await port.retire(A, 'm1', asked, 'r2');
    await port.retire(A, 'm2', asked);

    expect(port.chat(A)).toStrictEqual([
      { handle: 'm1', message: asked, edits: 0, retired: true, chosen: 'r2' },
      { handle: 'm2', message: asked, edits: 0, retired: true },
    ]);
  });

  test('собеседники раздельны: у каждого свои сообщения, правки и уход', async () => {
    const port = MemoryMessenger.editing();
    await port.show(A, HELLO);
    await port.show(B, HELLO);
    await port.update(B, 'm2', BYE);
    await port.retire(A, 'm1', HELLO);

    expect(port.chat(A)).toStrictEqual([
      { handle: 'm1', message: HELLO, edits: 0, retired: true },
    ]);
    expect(port.chat(B)).toStrictEqual([
      { handle: 'm2', message: BYE, edits: 1, retired: false },
    ]);
    expect(port.chat('peer-c')).toEqual([]);
  });

  test('windowed: update — новая строка, прежняя без правок; retire ухода не отмечает', async () => {
    const port = MemoryMessenger.windowed(() => T0);
    await port.show(A, HELLO);
    await port.update(A, 'm1', BYE);
    await port.retire(A, 'm1', HELLO, 'r1');

    expect(port.chat(A)).toStrictEqual([
      { handle: 'm1', message: HELLO, edits: 0, retired: false },
      { handle: 'm2', message: BYE, edits: 0, retired: false },
    ]);
  });

  test('уведомление — строка беседы; недоставка и ответ на нажатие строк не дают', async () => {
    const port = MemoryMessenger.editing();
    await port.notify(A, HELLO);
    port.failNext('unavailable');
    await port.show(A, BYE);
    await port.answer(A, 'press-1', 'Принято');

    expect(port.chat(A)).toStrictEqual([
      { handle: 'm1', message: HELLO, edits: 0, retired: false },
    ]);
  });
});

describe('MemoryMessenger — failNext', () => {
  test('одна недоставка с заданной причиной, затем как обычно', async () => {
    const port = MemoryMessenger.editing();
    port.failNext('unavailable');

    expect(await port.show(A, HELLO)).toEqual(err({ reason: 'unavailable' }));
    expect(await port.show(A, HELLO)).toEqual(ok('m1'));
    expect(port.journal).toEqual([
      { op: 'undelivered', via: 'show', peer: A, reason: 'unavailable' },
      { op: 'sent', via: 'show', peer: A, handle: 'm1', message: HELLO },
    ]);
  });

  test.each(['window', 'blocked', 'rejected', 'unavailable'] as const)(
    'причина %s отдаётся как задана',
    async (reason) => {
      const port = MemoryMessenger.editing();
      port.failNext(reason);

      expect(await port.answer(A, 'press-1', 'Принято')).toEqual(
        err({ reason }),
      );
      expect(port.journal).toEqual([
        { op: 'undelivered', via: 'answer', peer: A, reason },
      ]);
    },
  );
});

describe('MemoryMessenger — порт сообщества', () => {
  const GROUP = 'group-1';
  const MEMBER = 'member-a';

  test.each(['exclude', 'invite', 'approve', 'decline'] as const)(
    'editing: %s — ok и запись community с сообществом и участником',
    async (operation) => {
      const port = MemoryMessenger.editing();

      expect(await port.community?.[operation](GROUP, MEMBER)).toEqual(ok());
      expect(port.journal).toEqual([
        { op: 'community', operation, community: GROUP, member: MEMBER },
      ]);
    },
  );

  test('editing: failNext — недоставка операции сообщества с причиной, записи community нет, затем как обычно', async () => {
    const port = MemoryMessenger.editing();
    port.failNext('blocked');

    expect(await port.community?.exclude(GROUP, MEMBER)).toEqual(
      err({ reason: 'blocked' }),
    );
    expect(port.journal.filter((entry) => entry.op === 'community')).toEqual(
      [],
    );
    expect(await port.community?.exclude(GROUP, MEMBER)).toEqual(ok());
    expect(port.journal.filter((entry) => entry.op === 'community')).toEqual([
      {
        op: 'community',
        operation: 'exclude',
        community: GROUP,
        member: MEMBER,
      },
    ]);
  });

  test('операции сообщества — не строки беседы участника', async () => {
    const port = MemoryMessenger.editing();
    await port.community?.exclude(GROUP, MEMBER);

    expect(port.chat(MEMBER)).toEqual([]);
    expect(port.chat(GROUP)).toEqual([]);
  });

  test('windowed: порта сообщества нет', () => {
    expect(MemoryMessenger.windowed(() => T0).community).toBeUndefined();
  });

  test('порт сообщества есть и при одном community.topic без операций', () => {
    const port = new MemoryMessenger({
      capabilities: {
        ...MemoryMessenger.editing().capabilities,
        community: {
          signals: [],
          operations: [],
          topic: { title: { max: 128, unit: 'grapheme' } },
        },
      },
    });

    expect(port.community).toBeDefined();
  });
});

describe('MemoryMessenger — темы сообщества', () => {
  const GROUP = 'group-1';
  const OTHER = 'group-2';
  const HEADS_UP = message('Всем привет');
  const created = async (port: MemoryMessenger, title = 'Поток 1') => {
    const topic = await port.community?.createTopic(GROUP, title);
    if (topic?.ok !== true) throw new Error('тема не создана');
    return topic.value;
  };

  test('createTopic — ok с handle t1, затем t2; хранилище читает topics(сообщество)', async () => {
    const port = MemoryMessenger.editing();

    expect(await port.community?.createTopic(GROUP, 'Поток 1')).toEqual(
      ok('t1'),
    );
    expect(await port.community?.createTopic(GROUP, 'Поток 2')).toEqual(
      ok('t2'),
    );
    expect(port.topics(GROUP)).toEqual([
      { handle: 't1', title: 'Поток 1', messages: [] },
      { handle: 't2', title: 'Поток 2', messages: [] },
    ]);
  });

  test('createTopic пишет запись topic с сообществом и названием, без handle', async () => {
    const port = MemoryMessenger.editing();

    await port.community?.createTopic(GROUP, 'Поток 1');

    expect(port.journal).toEqual([
      {
        op: 'topic',
        operation: 'createTopic',
        community: GROUP,
        title: 'Поток 1',
      },
    ]);
  });

  test('темы разных сообществ хранятся раздельно; чужое сообщество темы не видит', async () => {
    const port = MemoryMessenger.editing();
    const topic = await created(port);
    await port.community?.createTopic(OTHER, 'Другая группа');

    expect(port.topics(GROUP).map((line) => line.title)).toEqual(['Поток 1']);
    expect(port.topics(OTHER).map((line) => line.title)).toEqual([
      'Другая группа',
    ]);
    expect(await port.community?.renameTopic('group-3', topic, 'Х')).toEqual(
      err({ reason: 'rejected' }),
    );
    expect(port.topics(GROUP)[0]?.title).toBe('Поток 1');
  });

  test('сообщество без тем — topics пуст', () => {
    expect(MemoryMessenger.editing().topics(GROUP)).toEqual([]);
  });

  test('renameTopic — ok, новое название в хранилище, запись topic с handle и названием', async () => {
    const port = MemoryMessenger.editing();
    const topic = await created(port);

    expect(
      await port.community?.renameTopic(GROUP, topic, 'Поток 1 ✓'),
    ).toEqual(ok());

    expect(port.topics(GROUP)).toEqual([
      { handle: topic, title: 'Поток 1 ✓', messages: [] },
    ]);
    expect(port.journal.at(-1)).toEqual({
      op: 'topic',
      operation: 'renameTopic',
      community: GROUP,
      topic,
      title: 'Поток 1 ✓',
    });
  });

  test('renameTopic тем же названием — ok, название прежнее (повтор безопасен)', async () => {
    const port = MemoryMessenger.editing();
    const topic = await created(port);

    expect(await port.community?.renameTopic(GROUP, topic, 'Поток 1')).toEqual(
      ok(),
    );
    expect(port.topics(GROUP)[0]?.title).toBe('Поток 1');
  });

  test('renameTopic неизвестной темы — rejected, записи topic нет', async () => {
    const port = MemoryMessenger.editing();

    expect(await port.community?.renameTopic(GROUP, 't9', 'Х')).toEqual(
      err({ reason: 'rejected' }),
    );
    expect(port.journal).toEqual([]);
  });

  test('deleteTopic — ok, темы нет в хранилище, запись topic с handle', async () => {
    const port = MemoryMessenger.editing();
    const topic = await created(port);
    await created(port, 'Поток 2');

    expect(await port.community?.deleteTopic(GROUP, topic)).toEqual(ok());

    expect(port.topics(GROUP).map((line) => line.title)).toEqual(['Поток 2']);
    expect(port.journal.at(-1)).toEqual({
      op: 'topic',
      operation: 'deleteTopic',
      community: GROUP,
      topic,
    });
  });

  test('deleteTopic неизвестной или уже удалённой темы — ok: повтор безопасен, хранилище не меняется', async () => {
    const port = MemoryMessenger.editing();
    const topic = await created(port);
    await port.community?.deleteTopic(GROUP, topic);

    expect(await port.community?.deleteTopic(GROUP, topic)).toEqual(ok());
    expect(await port.community?.deleteTopic(GROUP, 't9')).toEqual(ok());
    expect(port.topics(GROUP)).toEqual([]);
  });

  test('handle удалённой темы не выдаётся заново', async () => {
    const port = MemoryMessenger.editing();
    const first = await created(port);
    await port.community?.deleteTopic(GROUP, first);

    expect(await created(port, 'Поток 2')).not.toBe(first);
  });

  test('writeTopic — ok, сообщение в теме, запись topic с handle и сообщением; беседа собеседника не затронута', async () => {
    const port = MemoryMessenger.editing();
    const topic = await created(port);

    expect(await port.community?.writeTopic(GROUP, topic, HEADS_UP)).toEqual(
      ok(),
    );

    expect(port.topics(GROUP)[0]?.messages).toEqual([HEADS_UP]);
    expect(port.journal.at(-1)).toEqual({
      op: 'topic',
      operation: 'writeTopic',
      community: GROUP,
      topic,
      message: HEADS_UP,
    });
    expect(port.journal.filter((entry) => entry.op === 'sent')).toEqual([]);
    expect(port.chat(GROUP)).toEqual([]);
    expect(port.chat(topic)).toEqual([]);
  });

  test('writeTopic: сообщения идут в теме по порядку записи', async () => {
    const port = MemoryMessenger.editing();
    const topic = await created(port);

    await port.community?.writeTopic(GROUP, topic, HEADS_UP);
    await port.community?.writeTopic(GROUP, topic, BYE);

    expect(port.topics(GROUP)[0]?.messages).toEqual([HEADS_UP, BYE]);
  });

  test('writeTopic проверяет сообщение как show: текст длиннее предела — rejected без записи, тема не меняется', async () => {
    const port = MemoryMessenger.editing();
    const topic = await created(port);
    const before = port.journal.length;
    const long = message('я'.repeat(5000));

    expect(await port.community?.writeTopic(GROUP, topic, long)).toEqual(
      err({ reason: 'rejected' }),
    );
    expect(port.journal).toHaveLength(before);
    expect(port.topics(GROUP)[0]?.messages).toEqual([]);
  });

  test('writeTopic в неизвестную или удалённую тему — rejected, записи topic нет', async () => {
    const port = MemoryMessenger.editing();
    const topic = await created(port);
    await port.community?.deleteTopic(GROUP, topic);
    const before = port.journal.length;

    expect(await port.community?.writeTopic(GROUP, topic, HEADS_UP)).toEqual(
      err({ reason: 'rejected' }),
    );
    expect(await port.community?.writeTopic(GROUP, 't9', HEADS_UP)).toEqual(
      err({ reason: 'rejected' }),
    );
    expect(port.journal).toHaveLength(before);
  });

  test.each([
    [
      'createTopic',
      (port: MemoryMessenger) => port.community?.createTopic(GROUP, 'Х'),
    ],
    [
      'renameTopic',
      (port: MemoryMessenger) => port.community?.renameTopic(GROUP, 't1', 'Х'),
    ],
    [
      'deleteTopic',
      (port: MemoryMessenger) => port.community?.deleteTopic(GROUP, 't1'),
    ],
    [
      'writeTopic',
      (port: MemoryMessenger) =>
        port.community?.writeTopic(GROUP, 't1', HEADS_UP),
    ],
  ] as const)(
    'failNext: %s — недоставка с заданной причиной, записи topic и изменений нет; следующий вызов обычный',
    async (_, call) => {
      const port = MemoryMessenger.editing();
      await created(port);
      const before = port.journal.length;
      port.failNext('blocked');

      expect(await call(port)).toEqual(err({ reason: 'blocked' }));

      expect(port.journal).toHaveLength(before);
      expect(port.topics(GROUP)).toEqual([
        { handle: 't1', title: 'Поток 1', messages: [] },
      ]);
      expect((await call(port))?.ok).toBe(true);
    },
  );

  test('название по лимиту (128 графем) принято, длиннее — rejected: тема не создана и не переименована', async () => {
    const port = MemoryMessenger.editing();
    const long = 'я'.repeat(129);
    const edge = 'я'.repeat(128);

    expect(await port.community?.createTopic(GROUP, long)).toEqual(
      err({ reason: 'rejected' }),
    );
    expect(port.topics(GROUP)).toEqual([]);
    expect(port.journal).toEqual([]);

    expect(await port.community?.createTopic(GROUP, edge)).toEqual(ok('t1'));
    expect(await port.community?.renameTopic(GROUP, 't1', long)).toEqual(
      err({ reason: 'rejected' }),
    );
    expect(port.topics(GROUP)[0]?.title).toBe(edge);
  });

  test('лимит названия считается в графемах: 128 эмодзи из двух кодовых точек — по лимиту', async () => {
    const port = MemoryMessenger.editing();

    expect(
      await port.community?.createTopic(GROUP, '👩‍🏫'.repeat(128)),
    ).toEqual(ok('t1'));
    expect(
      await port.community?.createTopic(GROUP, '👩‍🏫'.repeat(129)),
    ).toEqual(err({ reason: 'rejected' }));
  });

  test('операции тем — не строки беседы: chat() пуст', async () => {
    const port = MemoryMessenger.editing();
    const topic = await created(port);
    await port.community?.renameTopic(GROUP, topic, 'Х');
    await port.community?.writeTopic(GROUP, topic, HEADS_UP);
    await port.community?.deleteTopic(GROUP, topic);

    expect(port.chat(A)).toEqual([]);
    expect(port.chat(GROUP)).toEqual([]);
  });
});

// Удаление сообщения собеседника (`erase`): член порта есть только у
// двойника, собранного с `erase: true`; удаление пишет запись `erased` с
// собеседником и handle его сообщения, `failNext` действует и на него.
describe('MemoryMessenger — удаление сообщения собеседника', () => {
  const erasing = () =>
    new MemoryMessenger({
      capabilities: MemoryMessenger.editing().capabilities,
      erase: true,
    });

  test('без erase в сборке — члена erase нет', () => {
    expect(MemoryMessenger.editing().erase).toBeUndefined();
    expect(MemoryMessenger.windowed(() => T0).erase).toBeUndefined();
  });

  test('erase — ok и запись erased с собеседником и handle', async () => {
    const port = erasing();

    expect(await port.erase?.(A, 'u-7')).toEqual(ok());
    expect(port.journal).toEqual([{ op: 'erased', peer: A, handle: 'u-7' }]);
  });

  test('failNext — недоставка erase с причиной и записью undelivered, без erased', async () => {
    const port = erasing();
    port.failNext('rejected');

    expect(await port.erase?.(A, 'u-7')).toEqual(err({ reason: 'rejected' }));
    expect(port.journal).toEqual([
      { op: 'undelivered', via: 'erase', peer: A, reason: 'rejected' },
    ]);
  });

  test('удаление — не строка беседы собеседника', async () => {
    const port = erasing();
    await port.show(A, HELLO);
    await port.erase?.(A, 'u-7');

    expect(port.chat(A)).toStrictEqual([
      { handle: 'm1', message: HELLO, edits: 0, retired: false },
    ]);
  });
});

describe('MemoryMessenger — «ответ готовится»', () => {
  const busying = () =>
    new MemoryMessenger({
      capabilities: MemoryMessenger.editing().capabilities,
      busy: true,
    });

  test('без busy в сборке — члена busy нет', () => {
    expect(MemoryMessenger.editing().busy).toBeUndefined();
    expect(MemoryMessenger.windowed(() => T0).busy).toBeUndefined();
  });

  test('busy — ok, собеседник в busied, журнал пуст; заданный сбой достаётся следующей операции', async () => {
    const port = busying();
    port.failNext('blocked');

    expect(await port.busy?.(A)).toEqual(ok());

    expect(port.busied).toEqual([A]);
    expect(port.journal).toEqual([]);
    expect((await port.show(A, message('привет'))).ok).toBe(false);
  });
});

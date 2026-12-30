import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import type { Timestamp } from 'dmg-core';
import { JobSchedulePlanner } from 'dmg-core/app';
import { type TempDir, testUuid } from 'dmg-core/testing';
import { ExampleAppDef, TaskPolicy } from 'dmg-core/testing/example';
import { HELP_CARD_TEXTS } from 'dmg-ui/chat-ui';
import {
  AssignedTasksScreenDef,
  TaskAssignedNotificationDef,
  TaskListScreenDef,
  UserCardScreenDef,
} from '../../platform/ui';
import { ExampleDialogUiAppDef } from '../dialog/example-dialog.ui-app';
import { assignCase } from './assign-case';
import { ENTRY_POINTS } from './runner-bot.const';
import { RUNNER_BOT, RUNNER_PERSONS, runnerWorld } from './runner-world';

/** Подпись кнопки справки беседы в списке задач примера (D-UI-196). */
const TASK_LIST_HELP = '❓ Справка';

// Сквозной тест примера на мире Telegram пакета (D-UI-209): сборка
// `RunnerApp`, узел `RunnerBot` на подставном порту — без токена, без сети,
// без grammy (`grammy` в `runner-bot.ts` запрещает `ExampleZoneScanner`).
// Шаг человека ждёт оседания сам. Проверяется код сборки и узла — личность,
// меню, уведомления, перезапуск, границы приёма; тексты экранов, лимиты и
// сущности остаются на уровне пакета (TST-08).

const persons = RUNNER_PERSONS;
/** Чужой аккаунт вне списка; группа — отрицательный id. */
const STRANGER = 7350006666;
const GROUP = -1001234567890;
const BOT_USERNAME = RUNNER_BOT.username;
const LINK_URL = new RegExp(
  `https://t\\.me/${BOT_USERNAME}\\?start=([A-Za-z0-9_-]{22})`,
);

let world: Awaited<ReturnType<typeof runnerWorld>>['world'];
let dir: TempDir;

beforeEach(async () => {
  ({ world, dir } = await runnerWorld());
});

afterEach(() => world.cleanup());

/** Сообщения `sendMessage` в чат `chat` по журналу порта. */
const sendMessages = (chat: number) =>
  world.telegram.journal.flatMap((call) =>
    call.method === 'sendMessage' && call.params.chat_id === chat
      ? [call.params]
      : [],
  );

/** Ответы на нажатия по журналу порта. */
const answers = () =>
  world.telegram.journal.flatMap((call) =>
    call.method === 'answerCallbackQuery' ? [call.params] : [],
  );

/**
 * Срок архива выполненных после момента — по расписанию ядра; сторож
 * предпосылки тестов часов: смена расписания — красный здесь, а не «Хлеб».
 */
const archiveRunAfter = (moment: Timestamp) => {
  const job = ExampleAppDef.modules
    .flatMap((module) => module.jobs)
    .find((candidate) => candidate.name === 'archiveDoneTasks');
  if (job === undefined) throw new Error('нет задания archiveDoneTasks');
  return new JobSchedulePlanner().nextRunAfter(job.schedule, moment);
};

/** `callback_data` кнопки живого места человека и id сообщения. */
const buttonOf = (key: keyof typeof persons, label: string) => {
  const line = world.person(key).place();
  const button = line.keyboard
    .flat()
    .find((candidate) => candidate.text === label);
  if (button === undefined || !('callback_data' in button)) {
    throw new Error(`нет кнопки «${label}»`);
  }
  return { data: button.callback_data, messageId: line.message_id };
};

describe('RunnerBot — вход допущенного человека', () => {
  test('/start от Анны: сообщение в её чат со списком «Мои задачи» и кнопками', async () => {
    const anna = world.person('anna');

    await anna.say('/start');

    expect(anna.lines()).toHaveLength(1);
    expect(anna.last().text.split('\n')[0]).toBe('Мои задачи');
    expect(anna.labels()).toEqual([
      'Создать задачу',
      'Запланировать',
      'К части',
      'Закрыть',
      '🚫 Открыть задачу',
      '🚫 ✅ Выполнить',
      '🚫 Выполнить выбранные',
      '🚫 Дальше',
      `🚫 ${TaskListScreenDef.actions.prev.label}`,
      '🚫 Отметить задачу',
      TASK_LIST_HELP,
    ]);
    expect(world.person('boris').lines()).toEqual([]);
  });

  test('ссылка t.me/<бот>?start=<ключ>: тот же вход, что и /start', async () => {
    const anna = world.person('anna');
    const link = ENTRY_POINTS.find((point) => point.via === 'link');

    await anna.say(`/start ${link?.key}`);

    expect(link?.entry).toBe('start');
    expect(anna.lines()).toHaveLength(1);
    expect(anna.last().text.split('\n')[0]).toBe('Мои задачи');
  });
});

describe('RunnerBot — порты мира', () => {
  test('задания учебного домена идут планировщиком ядра: мир запускает его и останавливает уборкой', async () => {
    const { jobs } = world.core.app;
    await jobs.runDueJobs();

    await world.cleanup();

    await expect(jobs.runDueJobs()).rejects.toThrow('не запущен');
  });

  test('беседы узла пишут наблюдателю мира: /start даёт запись opened', async () => {
    await world.person('anna').say('/start');

    expect(world.observer.kinds()).toContain('opened');
  });

  test('часы мира — часы учебного приложения: задача создана в момент мира, а не по системным часам', async () => {
    const anna = world.person('anna');
    world.core.setNow(world.core.time('T+3d'));

    await anna.say('/start');
    await anna.say('Хлеб');

    const tasks = JSON.parse(readFileSync(dir.file('tasks.json'), 'utf8')) as {
      readonly title: string;
      readonly createdAt: number;
    }[];
    expect(tasks.map((task) => [task.title, task.createdAt])).toEqual([
      ['Хлеб', world.core.time('T+3d')],
    ]);
  });
});

describe('RunnerBot — кейс и стенограмма', () => {
  test('учебный кейс поручения проходит: уведомление Борису, отказ политики на «Выполнить», «Назначенные мне»; Анна выполняет — Борису «Поручение выполнено»; через двое суток задание убирает выполненную из списка', async () => {
    const walked = await world.walk(assignCase);

    expect(walked.transcript).toStartWith(
      `# ${assignCase.title}, версия ${assignCase.version}\n\n### 1. Анна пишет «/start»`,
    );
  });

  test('прежний экран не в счёт: /start снимает кнопки старого списка, «Задача создана» в нём не находится', async () => {
    await expect(
      world.walk({
        title: 'Проба',
        version: 1,
        steps: [
          { who: 'anna', say: '/start' },
          { who: 'anna', say: 'Хлеб', expect: 'Задача создана' },
          { who: 'anna', say: '/start', expect: 'Задача создана' },
        ],
      }),
    ).rejects.toThrow(
      'ChatCase «Проба», шаг 3 (Анна пишет «/start»): нет «Задача создана»',
    );
  });

  test('два прогона учебного кейса — одна стенограмма: код ссылки /link и uuid — метками', async () => {
    const other = await runnerWorld();

    const first = await world.walk(assignCase);
    const second = await other.world.walk(assignCase);
    await other.world.cleanup();

    expect(second.transcript).toBe(first.transcript);
    expect(first.transcript).toContain(`t.me/${BOT_USERNAME}?start=‹код 1›`);
    expect(first.transcript).toContain('Анна пишет «‹uuid Борис›»');
  });

  // Мир начинает с полуночи UTC (`TEST_NOW` ядра), архив выполненных —
  // ежедневно в 03:00 UTC (`archiveDoneTasks` учебного домена).
  test('часы +1h: срок заданий не пришёл — выполненная задача остаётся в списке', async () => {
    expect(archiveRunAfter(world.core.now())).toBe(world.core.time('T+3h'));
    const anna = world.person('anna');
    await anna.say('/start');
    await anna.say('Хлеб');
    await anna.press('✅ Выполнить');

    await world.clock('+1h');
    await anna.say('/start');

    expect(anna.labels()).toContain('Хлеб');
  });

  test('часы +3h: ровно срок задания — прогнано, выполненная задача ушла из списка', async () => {
    expect(archiveRunAfter(world.core.now())).toBe(world.core.time('T+3h'));
    const anna = world.person('anna');
    await anna.say('/start');
    await anna.say('Хлеб');
    await anna.press('✅ Выполнить');

    await world.clock('+3h');
    await anna.say('/start');

    expect(anna.labels()).not.toContain('Хлеб');
  });

  test('кнопки узла — эпохи счётчиков мира, а не случайные: callback_data первого экрана — с «e0001»', async () => {
    const anna = world.person('anna');

    await anna.say('/start');

    const data = anna
      .last()
      .keyboard.flat()
      .map((button) => ('callback_data' in button ? button.callback_data : ''));
    expect(data.length).toBeGreaterThan(0);
    for (const value of data) expect(value).toStartWith('e0001');
  });
});

describe('RunnerBot — чужой человек', () => {
  test('/start от аккаунта вне списка: ни одного sendMessage, одна запись warn без id', async () => {
    await world.receive(world.updates.text(STRANGER, '/start'));

    expect(sendMessages(STRANGER)).toEqual([]);
    expect(
      world.telegram.journal.filter((call) => call.method === 'sendMessage'),
    ).toEqual([]);
    expect(
      world.core.logs.filter((record) => record.level === 'warn'),
    ).toHaveLength(1);
    const dump = JSON.stringify(world.core.logs);
    expect(dump).not.toContain(String(STRANGER));
    expect(dump).not.toContain(String(persons.anna.telegram));
  });

  test('нажатие чужого на кнопку Анны: ответ на нажатие без текста, экран Анны не тронут', async () => {
    const anna = world.person('anna');
    await anna.say('/start');
    const { data, messageId } = buttonOf('anna', 'Создать задачу');
    const before = anna.lines();

    const press = world.updates.press(STRANGER, data, messageId);
    await world.receive(press);

    expect(answers()).toEqual([{ callback_query_id: press.callback_query.id }]);
    expect(
      world.telegram.journal.filter(
        (call) => call.method === 'editMessageText',
      ),
    ).toEqual([]);
    expect(anna.lines()).toEqual(before);
    expect(anna.lines()).toHaveLength(1);
  });
});

describe('RunnerBot — меню и уведомления', () => {
  test('у каждого входа приложения беседы есть точка в ENTRY_POINTS: человек доходит до каждого входа', () => {
    const covered = new Set<string>(ENTRY_POINTS.map((point) => point.entry));

    const missing = Object.keys(ExampleDialogUiAppDef.entries).filter(
      (entry) => !covered.has(entry),
    );

    expect(missing).toEqual([]);
  });

  test('start(): один setMyCommands с командами точек menu из ENTRY_POINTS, область — личные чаты', () => {
    const published = world.telegram.journal.filter(
      (call) => call.method === 'setMyCommands',
    );
    expect(published).toHaveLength(1);
    const expected = ENTRY_POINTS.filter((point) => point.via === 'menu').map(
      (point) => ({
        command: point.key,
        description: ExampleDialogUiAppDef.entries[point.entry]?.label ?? '',
      }),
    );
    expect(expected.length).toBeGreaterThan(0);
    expect(published[0]?.params).toEqual({
      commands: expected,
      scope: { type: 'all_private_chats' },
    });
  });

  test('поручение Борису: уведомление «Поручение» в его чате к возврату шага Анны — URL-кнопка задачи первым рядом, «Выполнить», «Назначенные мне»; запись notified у наблюдателя мира', async () => {
    const anna = world.person('anna');
    const boris = world.person('boris');

    await anna.say('/start');
    await anna.say('Хлеб');
    await anna.press('Хлеб');
    await anna.press('Назначить');
    await anna.say(boris.uuid);

    expect(boris.lines()).toHaveLength(1);
    expect(boris.last().text).toBe(
      `${TaskAssignedNotificationDef.label}: Хлеб`,
    );
    expect(boris.last().keyboard).toEqual([
      [
        {
          text: 'Открыть задачу',
          url: expect.stringMatching(/^https:\/\/example\.org\/tasks\//),
        },
      ],
      [{ text: 'Выполнить', callback_data: expect.any(String) }],
      [{ text: 'Назначенные мне', callback_data: expect.any(String) }],
    ]);
    expect(world.observer.kinds()).toContain('notified');
  });

  test('поручение пользователю без Telegram: уведомление не дошло — у наблюдателя мира undelivered, notified нет (D-UI-211)', async () => {
    const vera = testUuid('vera');
    const offline = await runnerWorld([vera]);
    const anna = offline.world.person('anna');

    await anna.say('/start');
    await anna.say('Хлеб');
    await anna.press('Хлеб');
    await anna.press('Назначить');
    await anna.say(vera);
    await offline.world.cleanup();

    const kinds = offline.world.observer.kinds();
    expect(kinds).not.toContain('notified');
    expect(offline.world.observer.records).toContainEqual(
      expect.objectContaining({
        kind: 'undelivered',
        recipient: vera,
        repeat: false,
      }),
    );
  });

  // Выполнять задачу учебный домен даёт только владельцу (политика задачи
  // `dmg-core/testing/example`): исполнитель получает ответ-отказ политики;
  // текст — политики, не литерал теста.
  test('Борис жмёт «Выполнить» в уведомлении по его тексту: ответ на нажатие — отказ политики, ему', async () => {
    const anna = world.person('anna');
    const boris = world.person('boris');
    await anna.say('/start');
    await anna.say('Хлеб');
    await anna.press('Хлеб');
    await anna.press('Назначить');
    await anna.say(boris.uuid);

    await boris.pressIn('Хлеб', 'Выполнить');

    expect(boris.answer()).toBe(TaskPolicy.rules.canManage.denyMessage);
  });
});

describe('RunnerBot — перезапуск узла', () => {
  test('новый узел над той же сборкой: беседа продолжается — прежняя кнопка «Создать задачу» ведёт дальше, а не в «Эта кнопка устарела.»', async () => {
    const anna = world.person('anna');
    await anna.say('/start');

    await world.restart();
    await anna.press('Создать задачу');

    // Ответ на нажатие есть (иначе answer бросает) и без текста.
    expect(anna.answer()).toBeUndefined();
    expect(world.core.logs.filter((r) => r.level === 'error')).toEqual([]);
    // Нажатие ведёт беседа старого узла: экран правится на месте, нового входа нет.
    expect(anna.lines()).toHaveLength(1);
    expect(anna.last().edits).toBe(1);
    expect(anna.last().text).not.toStartWith('Эта кнопка устарела.');
    expect(anna.last().text.split('\n')[0]).not.toBe('Мои задачи');
  });
});

describe('RunnerBot — границы приёма', () => {
  test('текст в группе (chat_id < 0): тишина, сообщений нет, узел не падает', async () => {
    await world.receive(
      world.updates.groupText(GROUP, persons.anna.telegram, '/start'),
    );

    expect(
      world.telegram.journal.filter((call) => call.method !== 'setMyCommands'),
    ).toEqual([]);
    expect(world.core.logs.filter((r) => r.level === 'error')).toEqual([]);
  });

  test('события группы без сообщества — тишина: бот добавлен, вход, выход, заявка', async () => {
    const { anna, boris } = persons;

    await world.receive(world.updates.botAdded(GROUP, anna.telegram));
    await world.receive(
      world.updates.joined(GROUP, boris.telegram, boris.telegram),
    );
    await world.receive(
      world.updates.left(GROUP, boris.telegram, boris.telegram),
    );
    await world.receive(world.updates.joinRequest(GROUP, boris.telegram));

    expect(
      world.telegram.journal.filter((call) => call.method !== 'setMyCommands'),
    ).toEqual([]);
    expect(world.core.logs.filter((r) => r.level === 'error')).toEqual([]);
  });

  test('receive не бросает на мусорном апдейте и ничего не отправляет', async () => {
    const circular: Record<string, unknown> = {};
    circular.self = circular;
    const hostile = {
      get message(): never {
        throw new Error('чужой геттер');
      },
    };
    const garbage: unknown[] = [
      undefined,
      null,
      42,
      'строка',
      [],
      {},
      { update_id: 1 },
      { update_id: 1, message: 5 },
      { update_id: 1, message: { text: '/start' } },
      { update_id: 1, callback_query: { id: 'x' } },
      circular,
      hostile,
    ];

    for (const update of garbage) {
      await expect(world.receive(update)).resolves.toBeUndefined();
    }

    expect(
      world.telegram.journal.filter(
        (call) =>
          call.method !== 'setMyCommands' &&
          call.method !== 'answerCallbackQuery',
      ),
    ).toEqual([]);
  });
});

describe('RunnerBot — что показывает пример: отключённое, поле, справка, «Назад», «К моим задачам»', () => {
  /** Автокнопка канала: подпись «Назад» задаёт канал, а не Def экрана. */
  const BACK = 'Назад';
  /** Причина отключённого «Открыть задачу» в пустом списке: её даёт код экрана примера. */
  const NO_TASKS = 'Задач нет';

  /** Текст последнего показа: новое сообщение или правка на месте. */
  const shownText = (): string =>
    world.telegram.journal
      .findLast(
        (call) =>
          call.method === 'sendMessage' || call.method === 'editMessageText',
      )
      ?.params.text.toString() ?? '';

  /** Список → задача «Хлеб» → карточка. */
  const openCard = async () => {
    const anna = world.person('anna');
    await anna.say('/start');
    await anna.say('Хлеб');
    await anna.press('Хлеб');
    return anna;
  };

  test('отключённое: нажатие «🚫 Открыть задачу» в пустом списке — один ответ с причиной, без show_alert; сообщений не прибавилось', async () => {
    const anna = world.person('anna');
    await anna.say('/start');
    const journal = world.telegram.journal.length;

    await anna.press(`🚫 ${TaskListScreenDef.actions.open.label}`);

    const after = world.telegram.journal.slice(journal);
    expect(after).toEqual([
      {
        method: 'answerCallbackQuery',
        params: { callback_query_id: expect.any(String), text: NO_TASKS },
      },
    ]);
    expect(after[0]?.params).not.toHaveProperty('show_alert');
    expect(anna.answer()).toBe(NO_TASKS);
  });

  test('/help в «Мои задачи» (вход home): одно сообщение — карточка «Как работать с ботом», правок нет; меню команд — start, menu, assigned без help', async () => {
    const anna = world.person('anna');
    await anna.say('/start');
    const journal = world.telegram.journal.length;

    await anna.say('/help');

    const after = world.telegram.journal.slice(journal);
    expect(after.map((call) => call.method)).toEqual(['sendMessage']);
    expect(anna.last().text).toStartWith(`${HELP_CARD_TEXTS.label} · 1 из 2`);
    const published = world.telegram.journal.flatMap((call) =>
      call.method === 'setMyCommands' ? call.params.commands : [],
    );
    expect(published.map((command) => command.command)).toEqual([
      'start',
      'menu',
      'assigned',
    ]);
  });

  test('кнопка «❓ Справка» списка — как /help: одно новое сообщение с карточкой и «Вернуться», правок нет; «Вернуться» — список заново (D-UI-196, D-UI-233)', async () => {
    const anna = world.person('anna');
    await anna.say('/start');
    const journal = world.telegram.journal.length;

    await anna.press(TASK_LIST_HELP);

    const after = world.telegram.journal.slice(journal);
    expect(after.map((call) => call.method)).toEqual([
      'sendMessage',
      'answerCallbackQuery',
    ]);
    const pressed = anna.last();
    expect(pressed.text).toStartWith(`${HELP_CARD_TEXTS.label} · 1 из 2`);
    await anna.say('/help');
    const signalled = anna.last();
    expect(pressed.text).toBe(signalled.text);
    const texts = (line: typeof pressed) =>
      line.keyboard.flat().map((button) => button.text);
    expect(texts(pressed)).toEqual(texts(signalled));
    expect(texts(pressed)).toContain(HELP_CARD_TEXTS.resume);

    await anna.press(HELP_CARD_TEXTS.resume);

    expect(shownText().split('\n')[0]).toBe(TaskListScreenDef.label);
  });

  test('карточка модуля «Поручения»: «След.» правит то же сообщение, кнопка к делу открывает «Назначенные мне» (D-UI-233)', async () => {
    const anna = world.person('anna');
    await anna.say('/start');
    await anna.say('/help');
    const { message_id } = anna.last();

    await anna.press('След. ▶️');

    expect(anna.last().message_id).toBe(message_id);
    expect(anna.last().text).toStartWith('Поручения · 2 из 2');

    await anna.press(AssignedTasksScreenDef.label);

    expect(anna.place().text).toStartWith(AssignedTasksScreenDef.label);
  });

  test('«К списку» вместо «Назад» в карточке: автокнопки нет, нажатие возвращает список', async () => {
    const anna = await openCard();
    expect(anna.labels()).not.toContain(BACK);

    await anna.press('К списку');

    expect(anna.place().text).toStartWith('Мои задачи');
  });

  test('/back в карточке: список новым сообщением', async () => {
    const anna = await openCard();

    await anna.say('/back');

    expect(anna.place().text).toStartWith('Мои задачи');
  });

  test('/back сразу после /start (путь пуст): прежнее сообщение теряет клавиатуру, экран — новым сообщением, без ошибки', async () => {
    const anna = world.person('anna');
    await anna.say('/start');
    const journal = world.telegram.journal.length;

    await anna.say('/back');

    expect(
      world.telegram.journal.slice(journal).map((call) => call.method),
    ).toEqual(['editMessageReplyMarkup', 'sendMessage']);
    expect(anna.place().text).toStartWith('Мои задачи');
  });

  test('«К моим задачам»: после самоназначения и /assigned открывает «Мои задачи»', async () => {
    const anna = await openCard();
    await anna.press('Назначить');
    await anna.say(anna.uuid);
    await anna.say('/assigned');
    await anna.press('Карточка исполнителя');

    await anna.press(UserCardScreenDef.actions.tasks.label);

    expect(anna.place().text).toStartWith('Мои задачи');
  });

  test('карточка исполнителя: «Страница пользователя» — URL-кнопка первым рядом (D-UI-168)', async () => {
    const anna = await openCard();
    await anna.press('Назначить');
    await anna.say(anna.uuid);
    await anna.say('/assigned');

    await anna.press('Карточка исполнителя');

    expect(anna.place().keyboard[0]).toEqual([
      {
        text: UserCardScreenDef.actions.page.label,
        url: `https://example.org/users/${anna.uuid}`,
      },
    ]);
  });
});

describe('RunnerBot — ссылка на экран (/link и /start <код>)', () => {
  /** URL из последнего сообщения человека и код ссылки. */
  const issuedTo = (key: keyof typeof persons) => {
    const text = world.person(key).last().text;
    const found = LINK_URL.exec(text);
    if (found === null || found[1] === undefined) {
      throw new Error('в сообщении нет ссылки');
    }
    return { url: found[0], code: found[1], text };
  };

  test('Анна: /start, /link → сообщение с URL бота; без клавиатуры и без нового экрана', async () => {
    const anna = world.person('anna');
    await anna.say('/start');
    const before = anna.lines().length;

    await anna.say('/link');

    expect(anna.lines()).toHaveLength(before + 1);
    expect(anna.last().keyboard).toEqual([]);
    expect(
      issuedTo('anna').url.startsWith(`https://t.me/${BOT_USERNAME}?start=`),
    ).toBe(true);
  });

  test('выдать у Анны — открыть у Бориса: по коду Борис получает свой список без задач Анны', async () => {
    const anna = world.person('anna');
    const boris = world.person('boris');
    await anna.say('/start');
    await anna.say('Хлеб');
    await anna.say('/link');
    const { code } = issuedTo('anna');

    await boris.say(`/start ${code}`);

    expect(boris.lines()).toHaveLength(1);
    expect(boris.last().text.split('\n')[0]).toBe('Мои задачи');
    expect(boris.last().text).not.toContain('Хлеб');
  });

  test('тот же код у самой Анны на новом /start: её список с её задачей', async () => {
    const anna = world.person('anna');
    await anna.say('/start');
    await anna.say('Хлеб');
    await anna.say('/link');
    const { code } = issuedTo('anna');
    const before = sendMessages(persons.anna.telegram).length;

    await anna.say(`/start ${code}`);

    const after = sendMessages(persons.anna.telegram);
    expect(after.length).toBeGreaterThan(before);
    expect(after.at(-1)?.text.split('\n')[0]).toBe('Мои задачи');
    expect(after.at(-1)?.text).toContain('Хлеб');
  });
});

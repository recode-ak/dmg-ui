import { describe, expect, test } from 'bun:test';
import type { ChatCase, ChatStep } from '../../testing/case/chat-case.types';
import { LiveRun } from './live-run';
import {
  LIVE_TEXTS,
  LiveClock,
  LiveFakeChat,
  LiveMemoryStore,
  liveConfig,
} from './live-run.fixture';
import type {
  LiveNote,
  LiveProgress,
  LiveReport,
  LiveStepRecord,
  LiveTrace,
} from './live-run.types';

// Исполнитель кейса панели без DOM (D-UI-214): чат dev-бота и часы заданы,
// ожидание до 4 с — сдвигом заданных часов, без таймеров (TST-04).

const KEY = 'dmg-ui/live:Поручение#1';

const kase = (steps: ChatStep[], version = 1): ChatCase => ({
  title: 'Поручение',
  version,
  steps,
});

const setup = (
  steps: ChatStep[],
  { store = new LiveMemoryStore(), version = 1 } = {},
) => {
  const clock = new LiveClock();
  const chat = new LiveFakeChat(clock);
  const run = new LiveRun(liveConfig(kase(steps, version)), {
    chat,
    time: clock,
    store,
  });
  return { clock, chat, run, store };
};

/** Готовый прогон: шаг 0 пройден. */
const ready = async (steps: ChatStep[], options = {}) => {
  const all = setup(steps, options);
  await all.run.ping();
  all.chat.sent.length = 0;
  return all;
};

const status = (run: LiveRun, n: number) =>
  run.report().steps.find((s) => s.n === n);

describe('LiveRun — проверка «бот отвечает»', () => {
  test('до шага 0 «Дальше» выключена; шаг 0 шлёт /persona и берёт персон из ответа', async () => {
    const { run, chat } = setup([{ who: 'anna', say: '/start' }]);

    expect(run.canNext()).toBe(false);
    const record = await run.ping();

    expect(chat.sent).toEqual(['/persona']);
    expect(record).toMatchObject({ n: 0, status: 'done' });
    expect(run.canNext()).toBe(true);
    expect(run.label(1)).toBe('Анна пишет «/start»');
  });

  test('бот молчит 4 с — шаг 0 не прошёл, «Дальше» выключена', async () => {
    const { run, chat, clock } = setup([{ who: 'anna', say: '/start' }]);
    chat.silent = true;

    const record = await run.ping();

    expect(record.status).toBe('failed');
    expect(record.error).toBe(
      'бот не ответил на /persona за 4 с — бот запущен без dev-режима?',
    );
    expect(clock.now()).toBe(4000);
    expect(run.canNext()).toBe(false);
  });

  test('ключа кейса нет в персонах dev-бота — шаг 0 не прошёл с ключами', async () => {
    const { run } = setup([
      { who: 'anna', say: '/start' },
      { who: 'vera', say: '/start', to: 'gleb' },
    ]);

    const record = await run.ping();

    expect(record.error).toBe('персон нет в dev-боте: vera, gleb');
    expect(run.canNext()).toBe(false);
  });

  test('новое встраивание на том же хранилище — шаги и замечания прежние, «Дальше» — только после шага 0', async () => {
    const steps: ChatStep[] = [
      { who: 'anna', say: '/start' },
      { who: 'anna', say: 'Хлеб' },
    ];
    const first = await ready(steps);
    first.chat.onSend = () => first.chat.to('anna', 'Меню');
    await first.run.next();
    first.run.note('кнопки мелкие');

    const second = setup(steps, { store: first.store });

    expect(second.run.canNext()).toBe(false);
    expect(second.run.report()).toMatchObject({
      ready: false,
      done: 1,
      total: 2,
      notes: [{ step: 1, comment: 'кнопки мелкие' }],
    });
    expect(second.run.report().steps.map((s) => s.n)).toEqual([1]);
    await second.run.ping();
    expect(second.run.canNext()).toBe(true);
    expect(second.run.current()).toBe(2);
  });
});

describe('LiveRun — шаг человека', () => {
  test('смена персоны — /persona перед шагом другой персоны, не перед шагом той же', async () => {
    const { run, chat } = await ready([
      { who: 'anna', say: '/start' },
      { who: 'anna', say: 'Хлеб' },
      { who: 'boris', say: '/start' },
    ]);

    await run.next();
    await run.next();
    await run.next();

    expect(chat.sent).toEqual([
      '/persona anna',
      '/start',
      'Хлеб',
      '/persona boris',
      '/start',
    ]);
  });

  test('ожидание — только по сообщениям после шага: старое с тем же текстом не в счёт, правка текста — в счёт', async () => {
    const { run, chat } = await ready([
      { who: 'anna', say: '/start', expect: 'Хлеб' },
      { who: 'anna', say: '/start', expect: 'Хлеб' },
    ]);
    const menu = chat.to('anna', 'Хлеб — в списке');
    chat.onSend = () => chat.to('anna', 'Меню');

    const failed = await run.next();
    chat.onSend = () => chat.edit(menu, { text: 'Хлеб — исправлено' });
    await run.accept();
    const done = await run.next();

    expect(failed?.status).toBe('failed');
    expect(failed?.error).toStartWith('нет «Хлеб». Пришло в чат Анна: «Меню»');
    expect(done?.status).toBe('done');
  });

  test('кнопки сообщения сняты — в неудаче «(кнопки сняты)»', async () => {
    const { run, chat } = await ready([
      { who: 'anna', say: '/start' },
      { who: 'anna', press: 'Хлеб', expect: 'Хлеб' },
    ]);
    let card = '';
    chat.onSend = () => {
      card = chat.to('anna', 'Хлеб', [['Хлеб']]);
    };
    await run.next();
    chat.onPress = () => chat.edit(card, { rows: [] });

    expect((await run.next())?.error).toBe(
      'нет «Хлеб». Пришло в чат Анна: «Хлеб» (кнопки сняты)',
    );
  });

  test('сменилась только клавиатура — кнопочным ожиданиям, не текстовым; в неудаче — «(только кнопки)»', async () => {
    const { run, chat } = await ready([
      { who: 'anna', say: '/start' },
      { who: 'anna', press: 'Хлеб', expectBtn: 'Назначить', expect: 'Хлеб' },
    ]);
    let card = '';
    chat.onSend = () => {
      card = chat.to('anna', 'Хлеб', [['Хлеб']]);
    };
    await run.next();
    chat.onPress = () => chat.edit(card, { rows: [['Назначить']] });

    const record = await run.next();

    expect(record?.error).toBe(
      'нет «Хлеб». Пришло в чат Анна: «Хлеб» [Назначить] (только кнопки)',
    );
  });

  test('ответ через 3,8 с — принят; через 4,2 с — неудача', async () => {
    const steps: ChatStep[] = [{ who: 'anna', say: '/start', expect: 'Меню' }];
    const early = await ready(steps);
    early.chat.onSend = () =>
      early.clock.later(3800, () => early.chat.to('anna', 'Меню'));
    const late = await ready(steps);
    late.chat.onSend = () =>
      late.clock.later(4200, () => late.chat.to('anna', 'Меню'));

    expect((await early.run.next())?.status).toBe('done');
    expect((await late.run.next())?.status).toBe('failed');
  });

  test.each([
    ['✅ Выполнить', 'Выполнить'],
    ['Выполнить', '✅ Выполнить'],
  ])(
    'подпись кейса «%s», на экране «%s» — нажата и сверена без эмодзи',
    async (inCase, onScreen) => {
      const { run, chat } = await ready([
        { who: 'anna', say: '/start', expectBtn: inCase },
        { who: 'anna', press: inCase },
      ]);
      chat.onSend = () => chat.to('anna', 'Хлеб', [[onScreen]]);

      expect((await run.next())?.status).toBe('done');
      expect((await run.next())?.status).toBe('done');
      expect(chat.pressed.map((p) => p.label)).toEqual([onScreen]);
    },
  );

  test('кнопка приходит правкой через 1 с — нажатие её дожидается', async () => {
    const { run, chat, clock } = await ready([
      { who: 'anna', say: '/start' },
      { who: 'anna', press: 'Назначить' },
    ]);
    chat.onSend = () => {
      const card = chat.to('anna', 'Хлеб', [['Хлеб']]);
      clock.later(1000, () => chat.edit(card, { rows: [['Назначить']] }));
    };
    await run.next();

    const record = await run.next();

    expect(record?.status).toBe('done');
    expect(chat.pressed.map((p) => p.label)).toEqual(['Назначить']);
  });

  test('нет кнопки 4 с — неудача с подписями живого места', async () => {
    const { run, chat } = await ready([
      { who: 'anna', say: '/start' },
      { who: 'anna', press: 'Удалить' },
    ]);
    chat.onSend = () => chat.to('anna', 'Хлеб', [['Хлеб', 'Назначить']]);
    await run.next();

    const record = await run.next();

    expect(record?.error).toStartWith(
      'нет кнопки «Удалить» в живом месте Анна; есть: Хлеб, Назначить.',
    );
  });

  test('to — сверяются только сообщения с пометкой адресата; имя с \\r и U+2028 — целиком', async () => {
    const odd = 'Бо\rрис\u2028';
    const { run, chat } = await ready([
      { who: 'anna', say: 'uuid', to: 'boris', expect: 'задача' },
      { who: 'anna', say: 'uuid', to: 'boris', expect: 'задача' },
    ]);
    chat.persons = { anna: 'Анна', boris: odd };
    await run.ping();
    chat.onSend = () => chat.to('anna', 'Тебе назначена задача');

    const wrong = await run.next();
    await run.accept();
    chat.onSend = () => chat.to('boris', 'Тебе назначена задача');
    const right = await run.next();

    expect(wrong?.error).toBe(`нет «задача». Пришло в чат ${odd}: ничего`);
    expect(right?.status).toBe('done');
  });

  test('повтор шага после неудачи — только сверка, действие не повторяется', async () => {
    const { run, chat } = await ready([
      { who: 'anna', say: 'Хлеб', expect: 'создана' },
    ]);

    await run.next();
    chat.to('anna', 'Задача создана');
    const again = await run.next();

    expect(chat.sent).toEqual(['/persona anna', 'Хлеб']);
    expect(again?.status).toBe('done');
  });

  test('manual — первое «Дальше» ждёт человека без действия, второе сверяет', async () => {
    const { run, chat } = await ready([
      {
        who: 'anna',
        say: '/start',
        manual: 'со второго телефона',
        expect: 'Меню',
      },
    ]);

    const first = await run.next();
    expect(first).toBeUndefined();
    expect(run.state(1)).toBe('waiting');
    expect(chat.sent).toEqual([]);
    chat.to('anna', 'Меню');
    const second = await run.next();

    expect(second?.status).toBe('done');
    expect(run.label(1)).toBe(
      'Анна пишет «/start» (вручную: со второго телефона)',
    );
  });

  test('pressIn — кнопка в последнем сообщении персоны с текстом; toast — по ответу на нажатие', async () => {
    const { run, chat } = await ready([
      { who: 'boris', say: '/start' },
      {
        who: 'boris',
        pressIn: ['Хлеб', 'Выполнить'],
        toast: 'только владелец',
      },
    ]);
    let old = '';
    chat.onSend = () => {
      old = chat.to('boris', 'Тебе назначена задача: Хлеб', [['Выполнить']]);
      chat.to('boris', 'Меню', [['Создать задачу']]);
    };
    await run.next();
    chat.onPress = () => {
      chat.shownToast = 'Выполнять может только владелец';
    };

    const record = await run.next();

    expect(chat.pressed).toEqual([{ id: old, label: 'Выполнить' }]);
    expect(record).toMatchObject({
      status: 'done',
      toast: 'Выполнять может только владелец',
    });
  });

  test('toast без фрагмента — неудача', async () => {
    const { run, chat } = await ready([
      { who: 'anna', say: '/start' },
      { who: 'anna', press: 'Хлеб', toast: 'выполнена' },
    ]);
    chat.onSend = () => chat.to('anna', 'Меню', [['Хлеб']]);
    await run.next();

    const record = await run.next();

    expect(record?.error).toStartWith('ответ на нажатие без «выполнена»');
  });

  test('path — вход и нажатия по очереди одним шагом', async () => {
    const { run, chat } = await ready([
      {
        who: 'anna',
        path: ['/start', 'Хлеб', 'Назначить'],
        expectBtn: 'Отмена',
      },
    ]);
    chat.onSend = () => chat.to('anna', 'Меню', [['Хлеб']]);
    chat.onPress = (_id, label) => {
      if (label === 'Хлеб') chat.to('anna', 'Хлеб', [['Назначить']]);
      else chat.to('anna', 'Кому?', [['Отмена']]);
    };

    const record = await run.next();

    expect(record?.status).toBe('done');
    expect(chat.sent).toEqual(['/persona anna', '/start']);
    expect(chat.pressed.map((p) => p.label)).toEqual(['Хлеб', 'Назначить']);
  });
});

describe('LiveRun — часы', () => {
  test('/clock +2d — ответ «Часы:» — шаг пройден; затем сверка по to', async () => {
    const { run, chat } = await ready([
      { clock: '+2d', to: 'anna', expect: 'убрана' },
    ]);
    chat.onSend = () => {
      chat.to(
        undefined,
        'Часы: сдвиг +2 д, сейчас 20.12.2026 10:00 (Asia/Oral).',
      );
      chat.to('anna', 'Задача убрана');
    };

    const record = await run.next();

    expect(chat.sent).toEqual(['/clock +2d']);
    expect(record?.status).toBe('done');
    expect(run.label(1)).toBe('Часы +2d');
  });

  test.each([
    ['Не понял «+2d».', 'часы не сдвинуты: «Не понял «+2d».»'],
    [
      'Часы: сдвиг +2 д, сейчас 20.12.2026 10:00 (Asia/Oral).\nКолбэк сдвига не удался: часы сдвинуты.',
      'колбэк сдвига продукта не удался',
    ],
  ])('ответ «%s» — неудача', async (reply, error) => {
    const { run, chat } = await ready([{ clock: '+2d' }]);
    chat.onSend = () => chat.to(undefined, reply);

    expect((await run.next())?.error).toBe(error);
  });
});

describe('LiveRun — «Засчитать», замечания, хранение, хуки', () => {
  test('«Засчитать» — шаг засчитан с прежней неудачей, дальше следующий', async () => {
    const { run } = await ready([
      { who: 'anna', say: '/start', expect: 'Меню' },
      { who: 'anna', say: 'Хлеб' },
    ]);
    await run.next();

    const record = run.accept();

    expect(record).toMatchObject({
      n: 1,
      status: 'accepted',
      error: 'нет «Меню». Пришло в чат Анна: ничего',
    });
    expect(run.current()).toBe(2);
  });

  test('замечание к прошлому шагу — экран и кнопки того шага; хранится по заголовку и версии кейса', async () => {
    const steps: ChatStep[] = [
      { who: 'anna', say: '/start' },
      { who: 'anna', say: 'Хлеб' },
    ];
    const { run, chat, store } = await ready(steps);
    chat.onSend = (text) =>
      chat.to('anna', text === '/start' ? 'Меню' : 'Создана', [[text]]);
    await run.next();
    await run.next();

    const note = run.note('  меню длинное  ', 1);

    const expected: LiveNote = {
      step: 1,
      label: 'Анна пишет «/start»',
      who: 'anna',
      screen: 'Меню',
      buttons: ['/start'],
      comment: 'меню длинное',
    };
    expect(note).toEqual(expected);
    expect(JSON.parse(store.read(KEY) ?? '{}').notes).toEqual([expected]);
    expect(setup(steps, { store, version: 2 }).run.report().notes).toEqual([]);
    expect(run.note('   ')).toBeUndefined();
  });

  test('хуки: step на каждый шаг, note, finish — один раз с итогом; сбой хука панель не ломает', async () => {
    const { run, chat } = await ready([
      { who: 'anna', say: '/start' },
      { who: 'anna', say: 'Хлеб' },
    ]);
    chat.onSend = () => chat.to('anna', 'ок');
    const steps: LiveStepRecord[] = [];
    const notes: LiveNote[] = [];
    const finished: LiveReport[] = [];
    run.on.step = (record) => {
      steps.push(record);
      throw new Error('хук упал');
    };
    run.on.note = (n) => notes.push(n);
    run.on.finish = (report) => finished.push(report);

    await run.next();
    run.note('ок');
    await run.next();
    await run.next();

    expect(steps.map((s) => s.n)).toEqual([1, 2]);
    expect(notes).toHaveLength(1);
    expect(finished).toHaveLength(1);
    expect(finished[0]).toMatchObject({ done: 2, total: 2 });
    expect(run.canNext()).toBe(false);
  });

  test('хранилище — шаги, экраны, замечания; без id сообщений и словаря персон', async () => {
    const { run, chat, store } = await ready([
      { who: 'anna', say: '/start', expectBtn: 'Хлеб' },
    ]);
    chat.onSend = () => chat.to('anna', 'Меню', [['Хлеб']]);
    await run.next();
    run.note('ок');

    const stored = store.read(KEY) ?? '';

    expect(Object.keys(JSON.parse(stored)).sort()).toEqual([
      'at',
      'notes',
      'steps',
    ]);
    expect(stored).not.toContain('"id"');
    expect(stored).not.toContain('Борис');
    expect(status(run, 1)?.status).toBe('done');
  });

  test('чат бросает (пропал элемент разметки) — неудача шага с текстом, не бросок', async () => {
    const { run, chat } = await ready([{ who: 'anna', say: '/start' }]);
    chat.messages = () => {
      throw new Error(
        'разметка web Telegram сменилась — не найдено: лента чата (.bubbles-inner)',
      );
    };

    const record = await run.next();

    expect(record?.error).toBe(
      'разметка web Telegram сменилась — не найдено: лента чата (.bubbles-inner)',
    );
  });
});

/** Список персон dev-бота от руки: бот заглушки молчит, ответ даёт тест. */
describe('LiveRun — список персон нового бота (номера и роли)', () => {
  test('шаг 0 берёт имя без номера и роли; смена персоны ждёт ответ с этим именем', async () => {
    const clock = new LiveClock();
    const chat = new LiveFakeChat(clock);
    const sent: string[] = [];
    chat.silent = true;
    chat.onSend = (text) => {
      sent.push(text);
      if (text === '/persona') {
        chat.to(
          undefined,
          `${LIVE_TEXTS.list}\n\n1. anna — Анна (ментор (поток 1))`,
        );
      }
      if (text === '/persona anna') {
        chat.to(undefined, 'Дальше ты — Анна (anna).');
      }
      if (text === 'Хлеб') chat.to('anna', 'Готово');
    };
    const run = new LiveRun(
      liveConfig({
        title: 'Новый список',
        version: 1,
        steps: [{ who: 'anna', say: 'Хлеб', expect: 'Готово' }],
      }),
      { chat, time: clock, store: new LiveMemoryStore() },
    );

    await run.ping();

    expect(run.person('anna')).toBe('Анна');
    expect((await run.next())?.status).toBe('done');
  });
});

const LIST = 'Персоны: /persona <ключ>\nanna — Анна\nboris — Борис';

describe('LiveRun — подписи и тексты неудач', () => {
  test('подписи: шаг 0, press, pressIn, path, номер за кейсом; до шага 0 — ключи персон', () => {
    const { run } = setup([
      { who: 'anna', press: 'Хлеб' },
      { who: 'boris', pressIn: ['Хлеб', 'Выполнить'] },
      { who: 'anna', path: ['/start', 'Хлеб'] },
    ]);

    expect([0, 1, 2, 3, 4].map((n) => run.label(n))).toEqual([
      'бот отвечает: /persona',
      'anna жмёт «Хлеб»',
      'boris жмёт «Выполнить» в сообщении с «Хлеб»',
      'anna идёт: «/start» → «Хлеб»',
      'шаг 4',
    ]);
  });

  test('бот не переключил персону — неудача шага с тем, что пришло в чат', async () => {
    const { run, chat } = await ready([{ who: 'boris', say: '/start' }]);
    chat.silent = true;

    const record = await run.next();

    expect(record?.error).toBe(
      'бот не переключил персону «boris» за 4 с. Пришло в чат Борис: ничего',
    );
  });

  test.each([
    ['', 'бот не ответил на /clock за 4 с'],
    ['Не понял «+2d».', 'часы не сдвинуты: «Не понял «+2d».»'],
    [
      'Часы: сдвиг +2 д.\nКолбэк сдвига не удался: часы сдвинуты.',
      'колбэк сдвига продукта не удался',
    ],
  ])(
    'часы с to, ответ «%s» — неудача «%s» и что пришло в чат',
    async (reply, error) => {
      const { run, chat } = await ready([
        { clock: '+2d', to: 'anna', expect: 'убрана' },
      ]);
      chat.onSend = () => {
        if (reply !== '') chat.to(undefined, reply);
      };

      expect((await run.next())?.error).toBe(
        `${error}. Пришло в чат Анна: ничего`,
      );
    },
  );

  test('две неудачи — через «; »; пришедшее — по разу, кнопки ряда — через пробел, сообщения — через « | »', async () => {
    const { run, chat } = await ready([
      { who: 'anna', say: '/start', expect: 'Хлеб', expectBtn: 'Отмена' },
    ]);
    chat.onSend = () => {
      chat.to('anna', 'Меню', [['Назначить', 'Удалить']]);
      chat.to('anna', 'Подсказка');
    };

    const record = await run.next();

    expect(record?.error).toBe(
      'нет «Хлеб»; нет кнопки «Отмена». Пришло в чат Анна: «Меню» [Назначить] [Удалить] | «Подсказка»',
    );
  });

  test('шаг 0: чат бросает — неудача с текстом броска', async () => {
    const { run, chat } = setup([{ who: 'anna', say: '/start' }]);
    chat.messages = () => {
      throw new Error('разметка web Telegram сменилась');
    };

    expect((await run.ping()).error).toBe('разметка web Telegram сменилась');
  });

  test('бросок чата не Error — текстом', async () => {
    const { run, chat } = await ready([{ who: 'anna', say: '/start' }]);
    chat.messages = () => {
      throw { toString: () => 'лента недоступна' };
    };

    expect((await run.next())?.error).toBe('лента недоступна');
  });
});

/** Ожидания шага человека — без действия. */
type Expectations = Pick<
  Extract<ChatStep, { say: string }>,
  'expect' | 'until' | 'absent' | 'expectBtn' | 'absentBtn'
>;

describe('LiveRun — сверка ожиданий', () => {
  test.each<[string, Expectations, string, string[][], string]>([
    [
      'until не пришёл',
      { until: 'Готово' },
      'Меню',
      [],
      'не дождались «Готово». Пришло в чат Анна: «Меню»',
    ],
    ['until пришёл', { until: 'Готово' }, 'Готово: Хлеб', [], ''],
    [
      'absent есть',
      { expect: 'Меню', absent: 'Хлеб' },
      'Меню: Хлеб',
      [],
      'есть «Хлеб». Пришло в чат Анна: «Меню: Хлеб»',
    ],
    ['absent нет', { expect: 'Меню', absent: 'Хлеб' }, 'Меню', [], ''],
    [
      'expectBtn нет',
      { expectBtn: 'Отмена' },
      'Меню',
      [['Хлеб']],
      'нет кнопки «Отмена». Пришло в чат Анна: «Меню» [Хлеб]',
    ],
    [
      'absentBtn есть',
      { expect: 'Меню', absentBtn: 'Хлеб' },
      'Меню',
      [['Хлеб']],
      'есть кнопка «Хлеб». Пришло в чат Анна: «Меню» [Хлеб]',
    ],
    [
      'absentBtn нет',
      { expect: 'Меню', absentBtn: 'Хлеб' },
      'Меню',
      [['Назначить']],
      '',
    ],
  ])('%s', async (_name, expectations, text, rows, error) => {
    const { run, chat } = await ready([
      { who: 'anna', say: '/start', ...expectations },
    ]);
    chat.onSend = () => chat.to('anna', text, rows);

    const record = await run.next();

    expect(record?.error ?? '').toBe(error);
    expect(record?.status).toBe(error === '' ? 'done' : 'failed');
  });

  test('ожидание текста — ждёт его и после промежуточного сообщения', async () => {
    const { run, chat, clock } = await ready([
      { who: 'anna', say: '/start', expect: 'Меню' },
    ]);
    chat.onSend = () => {
      chat.to('anna', 'Секунду…');
      clock.later(1000, () => chat.to('anna', 'Меню'));
    };

    expect((await run.next())?.status).toBe('done');
  });

  test('ожидание только toast — ждёт его и после правки экрана', async () => {
    const { run, chat, clock } = await ready([
      { who: 'anna', say: '/start' },
      { who: 'anna', press: 'Хлеб', toast: 'выполнена' },
    ]);
    let card = '';
    chat.onSend = () => {
      card = chat.to('anna', 'Хлеб', [['Хлеб']]);
    };
    await run.next();
    chat.onPress = () => {
      chat.edit(card, { text: 'Хлеб ✓' });
      clock.later(1000, () => {
        chat.shownToast = 'Задача выполнена';
      });
    };

    expect((await run.next())?.status).toBe('done');
  });

  test('шаг без ожиданий — ждёт первой перемены в чате; экран — она', async () => {
    const { run, chat, clock } = await ready([{ who: 'anna', say: '/start' }]);
    chat.onSend = () => clock.later(1000, () => chat.to('anna', 'Меню'));

    const record = await run.next();

    expect(record).toMatchObject({ status: 'done', screen: 'Меню' });
    expect(clock.now()).toBe(1000);
  });

  test('toast — первый показанный после нажатия, следующий его не заменяет', async () => {
    const { run, chat, clock } = await ready([
      { who: 'anna', say: '/start' },
      { who: 'anna', press: 'Хлеб', toast: 'выполнена', expect: 'Готово' },
    ]);
    chat.onSend = () => chat.to('anna', 'Меню', [['Хлеб']]);
    await run.next();
    chat.onPress = () => {
      chat.shownToast = 'Задача выполнена';
      clock.later(400, () => {
        chat.shownToast = 'Другое';
      });
      clock.later(1000, () => chat.to('anna', 'Готово'));
    };

    const record = await run.next();

    expect(record).toMatchObject({
      status: 'done',
      toast: 'Задача выполнена',
    });
  });

  test('граница 4 с: опрос на 3999 мс — ожидание ещё идёт', async () => {
    const { run, chat, clock } = await ready([
      { who: 'anna', say: '/start', expect: 'Меню' },
    ]);
    chat.onSend = () => clock.later(4100, () => chat.to('anna', 'Меню'));
    // Вызов 0 — снимок до действия, вызов 1 — первый опрос: он «занял» 199 мс.
    let calls = 0;
    chat.toast = () => {
      if (calls === 1) void clock.sleep(199);
      calls += 1;
      return '';
    };

    expect((await run.next())?.status).toBe('done');
    expect(clock.now()).toBe(4199);
  });
});

describe('LiveRun — ответы dev-бота', () => {
  test('шаг 0: сообщение dev-аккаунту не список — не ответ, ждёт список', async () => {
    const { run, chat, clock } = setup([{ who: 'anna', say: '/start' }]);
    chat.silent = true;
    chat.onSend = () => {
      chat.to(undefined, 'Напоминание: задача');
      clock.later(1000, () => chat.to(undefined, LIST));
    };

    expect((await run.ping()).status).toBe('done');
  });

  test('шаг 0: строка списка без « — » — не персона', async () => {
    const { run, chat } = setup([{ who: 'gleb', say: '/start' }]);
    chat.silent = true;
    chat.onSend = () => chat.to(undefined, `${LIST}\ngleb`);

    expect((await run.ping()).error).toBe('персон нет в dev-боте: gleb');
  });

  test('часы: сообщение персоне до ответа «Часы:» — не ответ dev-аккаунту', async () => {
    const { run, chat } = await ready([
      { clock: '+2d', to: 'anna', expect: 'убрана' },
    ]);
    chat.onSend = () => {
      chat.to('anna', 'Задача убрана');
      chat.to(undefined, 'Часы: сдвиг +2 д.');
    };

    expect((await run.next())?.status).toBe('done');
  });
});

describe('LiveRun — живое место и pressIn', () => {
  test('pressIn — сообщение персоны с текстом и нажимаемой кнопкой, а не новее без них', async () => {
    const { run, chat } = await ready([
      { who: 'boris', pressIn: ['Хлеб', 'Выполнить'] },
    ]);
    const target = chat.to('boris', 'Тебе: Хлеб', [['Выполнить']]);
    chat.to('boris', 'Хлеб — в архиве');
    chat.to('boris', 'Меню', [['Выполнить']]);
    chat.to('boris', 'Хлеб', [['Отмена']]);
    chat.to('boris', 'Хлеб, сайт', [[{ label: 'Выполнить', link: true }]]);
    chat.to('anna', 'Хлеб', [['Выполнить']]);

    await run.next();

    expect(chat.pressed).toEqual([{ id: target, label: 'Выполнить' }]);
  });

  test('pressIn — нет такого сообщения 4 с — неудача', async () => {
    const { run } = await ready([
      { who: 'boris', pressIn: ['Хлеб', 'Выполнить'] },
    ]);

    expect((await run.next())?.error).toBe(
      'нет сообщения с «Хлеб» и кнопкой «Выполнить» у Борис. Пришло в чат Борис: ничего',
    );
  });

  test('живое место — последнее сообщение персоны с нажимаемой кнопкой: не чужое, не без кнопок, не со ссылкой', async () => {
    const { run, chat } = await ready([{ who: 'anna', press: 'Хлеб' }]);
    const menu = chat.to('anna', 'Меню', [['Хлеб']]);
    chat.to('anna', 'Готово');
    chat.to('boris', 'Задача', [['Хлеб']]);
    chat.to('anna', 'Сайт', [[{ label: 'Открыть', link: true }]]);

    expect((await run.next())?.status).toBe('done');
    expect(chat.pressed).toEqual([{ id: menu, label: 'Хлеб' }]);
  });

  test('кнопка-ссылка не нажимается', async () => {
    const { run, chat } = await ready([{ who: 'anna', press: 'Сайт' }]);
    chat.to('anna', 'Меню', [['Хлеб', { label: 'Сайт', link: true }]]);

    expect((await run.next())?.error).toBe(
      'нет кнопки «Сайт» в живом месте Анна; есть: Хлеб, Сайт. Пришло в чат Анна: ничего',
    );
    expect(chat.pressed).toEqual([]);
  });

  test('живого места нет — неудача «есть: ничего»', async () => {
    const { run } = await ready([{ who: 'anna', press: 'Хлеб' }]);

    expect((await run.next())?.error).toBe(
      'нет кнопки «Хлеб» в живом месте Анна; есть: ничего. Пришло в чат Анна: ничего',
    );
  });
});

describe('LiveRun — состояние прогона', () => {
  test('шаг идёт — «Дальше» и «Засчитать» выключены, второй вызов ничего не шлёт', async () => {
    const { run, chat, clock } = setup([
      { who: 'anna', say: '/start', expect: 'Меню' },
      { who: 'anna', say: 'Хлеб' },
    ]);
    expect(run.running).toBe(false);
    await run.ping();
    chat.onSend = () => clock.later(1000, () => chat.to('anna', 'Меню'));

    const first = run.next();
    const running = run.running;
    const can = run.canNext();
    const second = run.next();
    const accepted = run.accept();

    expect([running, can, accepted]).toEqual([true, false, undefined]);
    expect(await second).toBeUndefined();
    expect((await first)?.status).toBe('done');
    expect(chat.sent).toEqual(['/persona', '/persona anna', '/start']);
    expect(run.running).toBe(false);
  });

  test('места шагов: пройден, текущий, неудача, засчитан, впереди; кейс пройден — текущего нет', async () => {
    const { run, chat } = await ready([
      { who: 'anna', say: '/start' },
      { who: 'anna', say: 'Хлеб', expect: 'создана' },
      { who: 'anna', say: 'Молоко' },
    ]);
    chat.onSend = () => chat.to('anna', 'Меню');
    await run.next();
    const before = [0, 1, 2, 3].map((n) => run.state(n));
    await run.next();
    const failed = [2, 3].map((n) => run.state(n));
    run.accept();
    await run.next();

    expect(before).toEqual(['done', 'done', 'current', 'pending']);
    expect(failed).toEqual(['failed', 'pending']);
    expect([run.state(2), run.state(3), run.current()]).toEqual([
      'accepted',
      'done',
      undefined,
    ]);
  });

  test('нажатие не удалось — повтор нажимает снова', async () => {
    const { run, chat } = await ready([
      { who: 'anna', say: '/start' },
      { who: 'anna', press: 'Назначить' },
    ]);
    let card = '';
    chat.onSend = () => {
      card = chat.to('anna', 'Хлеб', [['Хлеб']]);
    };
    await run.next();
    const failed = await run.next();
    chat.edit(card, { rows: [['Назначить']] });

    const again = await run.next();

    expect([failed?.status, again?.status]).toEqual(['failed', 'done']);
    expect(chat.pressed.map((p) => p.label)).toEqual(['Назначить']);
  });

  test.each<[string, ChatStep, string[]]>([
    [
      'path: вход ушёл, нажатие нет',
      { who: 'anna', path: ['/start', 'Хлеб', 'Назначить'] },
      ['/persona anna', '/start'],
    ],
    ['часы: ответ «Не понял»', { clock: '+2d' }, ['/clock +2d']],
  ])('%s — повтор только сверяет', async (_name, step, sent) => {
    const { run, chat } = await ready([step]);
    chat.onSend = (text) => {
      if (text === '/start') chat.to('anna', 'Меню', [['Хлеб']]);
      else chat.to(undefined, 'Не понял «+2d».');
    };

    const failed = await run.next();
    await run.next();

    expect(failed?.status).toBe('failed');
    expect(chat.sent).toEqual(sent);
  });

  test('замечание по умолчанию — к шагу, что ждёт человека', async () => {
    const { run, chat } = await ready([
      { who: 'anna', say: '/start' },
      { who: 'anna', say: 'Хлеб', manual: 'со второго телефона' },
    ]);
    chat.onSend = () => chat.to('anna', 'Меню');
    await run.next();
    await run.next();

    expect(run.noteStep()).toBe(2);
  });

  test.each([
    ['{"at":"x","steps":[],"notes":[]}'],
    ['{"at":1,"steps":5,"notes":[]}'],
  ])('испорченная запись %s — прогон с нуля', (saved) => {
    const store = new LiveMemoryStore();
    store.write(KEY, saved);

    const { run } = setup([{ who: 'anna', say: '/start' }], { store });

    expect([run.report().done, run.current()]).toEqual([0, 1]);
  });
});

describe('LiveRun — записи и хуки', () => {
  test('шаг 0 — запись и хук step с номером 0', async () => {
    const { run } = setup([{ who: 'anna', say: '/start' }]);
    const steps: number[] = [];
    run.on.step = (record) => steps.push(record.n);

    await run.ping();

    expect(steps).toEqual([0]);
    expect(run.record(0)?.status).toBe('done');
  });

  test('шаг — в хранилище сразу; персона в записи — у шага персоны, у часов её нет', async () => {
    const { run, chat, store } = await ready([
      { who: 'anna', say: '/start' },
      { clock: '+2d' },
    ]);
    chat.onSend = (text) =>
      text === '/start'
        ? chat.to('anna', 'Меню')
        : chat.to(undefined, 'Часы: сдвиг +2 д.');

    const said = await run.next();
    const stored = JSON.parse(store.read(KEY) ?? '{}');
    const clock = await run.next();

    expect(stored.at).toBe(1);
    expect(stored.steps.map((s: LiveStepRecord) => s.n)).toEqual([1]);
    expect(said?.who).toBe('anna');
    expect(clock !== undefined && 'who' in clock).toBe(false);
  });

  test('«Засчитать» до шага 0 — нет', () => {
    const { run } = setup([{ who: 'anna', say: '/start' }]);

    expect(run.accept()).toBeUndefined();
    expect(run.current()).toBe(1);
  });

  test('«Засчитать» на неначатом шаге — нет: действие не пропадает, отметки нет', async () => {
    const { run, chat, store } = await ready([{ who: 'anna', say: '/start' }]);
    const stored = store.read(KEY);

    expect(run.canAccept()).toBe(false);
    expect(run.accept()).toBeUndefined();
    expect([run.current(), run.state(1)]).toEqual([1, 'current']);
    expect(chat.sent).not.toContain('/start');
    expect(store.read(KEY)).toBe(stored);
  });

  test('«Засчитать» шага, ждущего человека, — экран и кнопки последнего сообщения персоны; запись, хранилище, хуки step и finish', async () => {
    const { run, chat, store } = await ready([
      { who: 'anna', say: '/start', manual: 'с телефона' },
    ]);
    chat.to('anna', 'Меню', [['Хлеб']]);
    chat.to('boris', 'Задача', [['Выполнить']]);
    const steps: LiveStepRecord[] = [];
    let finished = 0;
    run.on.step = (record) => steps.push(record);
    run.on.finish = () => {
      finished += 1;
    };
    await run.next();
    const can = run.canAccept();

    const record = run.accept();

    const expected: LiveStepRecord = {
      n: 1,
      label: 'Анна пишет «/start» (вручную: с телефона)',
      who: 'anna',
      status: 'accepted',
      screen: 'Меню',
      buttons: ['Хлеб'],
    };
    expect(record).toEqual(expected);
    expect(run.record(1)).toEqual(expected);
    expect(steps).toEqual([expected]);
    expect(finished).toBe(1);
    expect(can).toBe(true);
    expect(JSON.parse(store.read(KEY) ?? '{}').at).toBe(1);
  });

  test('«Засчитать» часов после неудачи — без персоны в записи', async () => {
    const { run } = await ready([{ clock: '+2d' }]);
    await run.next();

    const record = run.accept();

    expect(record?.status).toBe('accepted');
    expect(record !== undefined && 'who' in record).toBe(false);
  });

  test('замечание до шага 0 к шагу без записи — последнее сообщение чата', () => {
    const { run, chat } = setup([{ who: 'anna', say: '/start' }]);
    chat.to('boris', 'Задача', [['Выполнить']]);

    expect(run.note('ок')).toMatchObject({
      step: 1,
      screen: 'Задача',
      buttons: ['Выполнить'],
    });
  });

  test('хук получает копию: правка записи в хуке итог не меняет', async () => {
    const { run, chat } = await ready([{ who: 'anna', say: '/start' }]);
    chat.onSend = () => chat.to('anna', 'Меню', [['Хлеб']]);
    run.on.step = (record) => {
      (record.buttons as string[]).push('лишняя');
    };

    await run.next();

    expect(run.report().steps.find((s) => s.n === 1)?.buttons).toEqual([
      'Хлеб',
    ]);
  });
});

/** Второе встраивание в ту же вкладку: тот же чат и та же запись вкладки. */
const again = (
  first: { chat: LiveFakeChat; clock: LiveClock; store: LiveMemoryStore },
  steps: ChatStep[],
) =>
  new LiveRun(liveConfig(kase(steps)), {
    chat: first.chat,
    time: first.clock,
    store: first.store,
  });

describe('LiveRun — встраивание заново', () => {
  test('шаг не прошёл, встроили заново — «Дальше» только сверяет: «Хлеб» уходит боту один раз', async () => {
    const steps: ChatStep[] = [{ who: 'anna', say: 'Хлеб', expect: 'создана' }];
    const first = await ready(steps);
    await first.run.next();

    const second = again(first, steps);
    await second.ping();
    const acted = second.acted();
    first.chat.to('anna', 'Задача создана');
    const record = await second.next();

    expect(acted).toBe(true);
    expect(first.chat.sent.filter((t) => t === 'Хлеб')).toHaveLength(1);
    expect(record?.status).toBe('done');
  });

  test('шаг часов не сошёлся, встроили заново — /clock не уходит второй раз', async () => {
    const steps: ChatStep[] = [{ clock: '+2d', to: 'anna', expect: 'убрана' }];
    const first = await ready(steps);
    first.chat.onSend = () => first.chat.to(undefined, 'Часы: сдвиг +2 д.');
    await first.run.next();

    const second = again(first, steps);
    await second.ping();
    await second.next();

    expect(first.chat.sent.filter((t) => t === '/clock +2d')).toHaveLength(1);
  });

  test('«Повторить действие» — действие заново; без сделанного действия — нет', async () => {
    const { run, chat } = await ready([
      { who: 'anna', say: 'Хлеб', expect: 'создана' },
    ]);
    const before = await run.repeat();
    await run.next();
    chat.onSend = () => chat.to('anna', 'Задача создана');

    const record = await run.repeat();

    expect(before).toBeUndefined();
    expect(chat.sent).toEqual(['/persona anna', 'Хлеб', 'Хлеб']);
    expect(record?.status).toBe('done');
    expect(run.acted()).toBe(false);
  });

  test('замечание до шага 0 не теряет отметку сделанного действия', async () => {
    const steps: ChatStep[] = [{ who: 'anna', say: 'Хлеб', expect: 'создана' }];
    const first = await ready(steps);
    await first.run.next();

    const second = again(first, steps);
    second.note('ок');
    await second.ping();

    expect(second.acted()).toBe(true);
  });

  test('снятый прогон не жмёт, не пишет во вкладку и молчит хуками, даже когда кнопка пришла', async () => {
    const { run, chat, clock, store } = await ready([
      { who: 'anna', say: '/start' },
      { who: 'anna', press: 'Назначить' },
    ]);
    chat.onSend = () => {
      const card = chat.to('anna', 'Хлеб', [['Хлеб']]);
      clock.later(1000, () => chat.edit(card, { rows: [['Назначить']] }));
    };
    await run.next();
    const saved = store.read(KEY);
    const hooked: number[] = [];
    run.on.step = (record) => hooked.push(record.n);

    const pressing = run.next();
    run.stop();
    await pressing;
    const later = await run.next();

    expect(chat.pressed).toEqual([]);
    expect(store.read(KEY)).toBe(saved);
    expect(hooked).toEqual([]);
    expect([later, run.canNext()]).toEqual([undefined, false]);
    expect((await run.ping()).error).toBe(
      'прогон снят: панель встроена заново',
    );
    expect(chat.sent).toEqual(['/persona anna', '/start']);
  });
});

describe('LiveRun — чат прогона и разметка', () => {
  test('открыт другой чат — «Дальше» не действует и называет чат прогона; вернулся — шаг идёт', async () => {
    const { run, chat } = await ready([{ who: 'anna', say: '/start' }]);
    chat.room = 'Группа школы';

    const other = await run.next();
    const sent = [...chat.sent];
    chat.room = 'Учебный бот';
    chat.onSend = () => chat.to('anna', 'Меню');
    const back = await run.next();

    expect(other?.error).toBe(
      'открыт чат «Группа школы», а прогон — в чате «Учебный бот»: вернись в него, действие не выполнено',
    );
    expect(sent).toEqual([]);
    expect(back?.status).toBe('done');
  });

  test('лента не та: после /persona в ней ничего — шаг 0 называет селектор ленты, а не бота', async () => {
    const { run, chat } = setup([{ who: 'anna', say: '/start' }]);
    chat.messages = () => [];

    expect((await run.ping()).error).toBe(
      'после «/persona» в ленте ничего нового — панель читает не ту ленту или сообщение не ушло: лента заглушки',
    );
  });

  test('в ленте были сообщения, нового нет — та же неудача ленты', async () => {
    const { run, chat } = setup([{ who: 'anna', say: '/start' }]);
    chat.to(undefined, 'старое');
    const old = chat.messages();
    chat.messages = () => old;

    expect((await run.ping()).error).toStartWith(
      'после «/persona» в ленте ничего нового',
    );
  });

  test('своего /persona в ленте не видно — шаг 0 называет селекторы сообщения', async () => {
    const { run, chat } = setup([{ who: 'anna', say: '/start' }]);
    const all = chat.messages.bind(chat);
    chat.messages = () => all().filter((m) => !m.out);

    expect((await run.ping()).error).toBe(
      'разметка сообщений web Telegram сменилась — своего «/persona» в ленте нет: сообщение заглушки',
    );
  });
});

describe('LiveRun — until, toast, метки состояния, копия итога', () => {
  test.each<[string, Expectations, number, LiveStepRecord['status']]>([
    ['until — пришло на 20 с', { until: 'Готово' }, 20_000, 'done'],
    ['expect — на 20 с уже поздно', { expect: 'Готово' }, 20_000, 'failed'],
    ['until — на 30,2 с уже поздно', { until: 'Готово' }, 30_200, 'failed'],
  ])('%s', async (_name, expectations, at, status) => {
    const { run, chat, clock } = await ready([
      { who: 'anna', say: '/start', ...expectations },
    ]);
    chat.onSend = () => clock.later(at, () => chat.to('anna', 'Готово'));

    expect((await run.next())?.status).toBe(status);
  });

  test('toast прошлого шага ещё виден — не ответ этого шага: ждёт свой', async () => {
    const { run, chat, clock } = await ready([
      { who: 'anna', say: '/start' },
      { who: 'anna', press: 'Хлеб', toast: 'выполнена' },
    ]);
    chat.onSend = () => chat.to('anna', 'Меню', [['Хлеб']]);
    await run.next();
    chat.shownToast = 'Задача прошлого шага';
    chat.onPress = () =>
      clock.later(600, () => {
        chat.shownToast = 'Задача выполнена';
      });

    const record = await run.next();

    expect(record).toMatchObject({
      status: 'done',
      toast: 'Задача выполнена',
    });
  });

  test.each<[string, Expectations, LiveStepRecord['status']]>([
    [
      'absentBtn «Хлеб» при «🚫 Хлеб» — неудача',
      { absentBtn: 'Хлеб', expect: 'метки' },
      'failed',
    ],
    [
      'expectBtn «✅ Анна» при «Анна» — сходится',
      { expectBtn: '✅ Анна' },
      'done',
    ],
  ])('метка состояния, как в мире: %s', async (_name, expectations, status) => {
    const { run, chat } = await ready([
      { who: 'anna', say: 'метки', ...expectations },
    ]);
    chat.onSend = () => chat.to('anna', 'метки', [['🚫 Хлеб', 'Анна']]);

    expect((await run.next())?.status).toBe(status);
  });

  test('итог — копия: правка report() следующий итог не меняет', async () => {
    const { run } = await ready([{ who: 'anna', say: '/start' }]);
    run.note('ок');

    const report = run.report();
    (report.notes as LiveNote[]).length = 0;
    (report.steps as LiveStepRecord[]).length = 0;

    expect(run.report().notes).toHaveLength(1);
    expect(run.report().steps).toHaveLength(1);
  });
});

/** Перезагрузка вкладки: новый прогон над копией записи в момент `saved`. */
const reload = (
  first: { chat: LiveFakeChat; clock: LiveClock },
  saved: string | null,
  steps: ChatStep[],
) => {
  const store = new LiveMemoryStore();
  if (saved !== null) store.write(KEY, saved);
  return {
    store,
    run: new LiveRun(liveConfig(kase(steps)), {
      chat: first.chat,
      time: first.clock,
      store,
    }),
  };
};

describe('LiveRun — отметка действия во вкладке', () => {
  test('перезагрузка посреди сверки — действие уже отмечено, не повторяется', async () => {
    const steps: ChatStep[] = [{ who: 'anna', say: 'Хлеб', expect: 'создана' }];
    const first = await ready(steps);
    let during: string | null = null;
    first.chat.onSend = () =>
      first.clock.later(1000, () => {
        during = first.store.read(KEY);
      });
    await first.run.next();

    const { run } = reload(first, during, steps);
    await run.ping();

    expect(run.acted()).toBe(true);
  });

  test('перезагрузка, пока шаг manual ждёт человека, — «Дальше» сверяет, а не ждёт снова', async () => {
    const steps: ChatStep[] = [
      {
        who: 'anna',
        say: '/start',
        manual: 'со второго телефона',
        expect: 'Меню',
      },
    ];
    const first = await ready(steps);
    await first.run.next();

    const { run } = reload(first, first.store.read(KEY), steps);
    await run.ping();
    first.chat.to('anna', 'Меню');
    const record = await run.next();

    expect(record?.status).toBe('done');
    expect(first.chat.sent).toEqual(['/persona']);
  });

  test('«Повторить действие»: пока действие идёт заново, вкладка не считает его сделанным; после — считает', async () => {
    const steps: ChatStep[] = [{ who: 'anna', say: 'Хлеб', expect: 'создана' }];
    const first = await ready(steps);
    await first.run.next();
    let during: string | null = null;
    first.chat.onSend = () => {
      during = first.store.read(KEY);
    };
    await first.run.repeat();

    const midway = reload(first, during, steps);
    await midway.run.ping();
    const after = reload(first, first.store.read(KEY), steps);
    await after.run.ping();

    expect([midway.run.acted(), after.run.acted()]).toEqual([false, true]);
    expect(first.chat.sent.filter((t) => t === 'Хлеб')).toHaveLength(2);
  });

  test('действие не удалось (нет кнопки) — после перевстраивания выполняется, а не пропускается', async () => {
    const steps: ChatStep[] = [
      { who: 'anna', say: '/start' },
      { who: 'anna', press: 'Назначить' },
    ];
    const first = await ready(steps);
    let card = '';
    first.chat.onSend = () => {
      card = first.chat.to('anna', 'Хлеб', [['Хлеб']]);
    };
    await first.run.next();
    await first.run.next();
    const acted = first.run.acted();

    const { run } = reload(first, first.store.read(KEY), steps);
    await run.ping();
    first.chat.edit(card, { rows: [['Назначить']] });
    const record = await run.next();

    expect(acted).toBe(false);
    expect(record?.status).toBe('done');
    expect(first.chat.pressed.map((p) => p.label)).toEqual(['Назначить']);
  });

  test('«Засчитать» начатого шага — только как «Дальше»: не до шага 0 и не у снятого прогона', async () => {
    const steps: ChatStep[] = [{ who: 'anna', press: 'Назначить' }];
    const first = await ready(steps);
    first.chat.to('anna', 'Хлеб', [['Хлеб']]);
    await first.run.next();
    const started = first.run.canAccept();
    first.run.stop();
    const stopped = first.run.canAccept();

    const { run } = reload(first, first.store.read(KEY), steps);

    expect([started, stopped, run.canAccept()]).toEqual([true, false, false]);
    expect(run.accept()).toBeUndefined();
    expect(run.state(1)).toBe('failed');
  });

  test('действие не удалось, вкладка перезагружена — «Засчитать» доступно: попытка была', async () => {
    const steps: ChatStep[] = [{ who: 'anna', press: 'Назначить' }];
    const first = await ready(steps);
    first.chat.to('anna', 'Хлеб', [['Хлеб']]);
    const failed = await first.run.next();

    const { run } = reload(first, first.store.read(KEY), steps);
    await run.ping();

    expect(failed?.status).toBe('failed');
    expect(run.acted()).toBe(false);
    expect(run.canAccept()).toBe(true);
  });

  test('после перезагрузки до шага 0 — пройденный шаг подписан именем из записи, впереди — ключом', async () => {
    const steps: ChatStep[] = [
      { who: 'anna', say: '/start' },
      { who: 'boris', say: '/start' },
    ];
    const first = await ready(steps);
    await first.run.next();

    const { run } = reload(first, first.store.read(KEY), steps);

    expect([run.label(1), run.label(2)]).toEqual([
      'Анна пишет «/start»',
      'boris пишет «/start»',
    ]);
    await run.ping();
    expect(run.label(2)).toBe('Борис пишет «/start»');
  });

  test('шаг из записи вкладки после шага 0 — не «ждёт человека», а не прошёл', async () => {
    const steps: ChatStep[] = [{ who: 'anna', say: 'Хлеб', expect: 'создана' }];
    const first = await ready(steps);
    await first.run.next();

    const { run } = reload(first, first.store.read(KEY), steps);
    await run.ping();

    expect(run.state(1)).toBe('failed');
  });

  test('«Повторить действие» у снятого прогона — нет: отметка действия остаётся', async () => {
    const { run, chat } = await ready([
      { who: 'anna', say: 'Хлеб', expect: 'создана' },
    ]);
    await run.next();
    run.stop();

    expect(await run.repeat()).toBeUndefined();
    expect(run.acted()).toBe(true);
    expect(chat.sent).toEqual(['/persona anna', 'Хлеб']);
  });

  test('снятый посреди ожидания кнопки — выходит сразу, не нажимает, шаг не пройден', async () => {
    const { run, chat, clock } = await ready([
      { who: 'anna', say: '/start' },
      { who: 'anna', press: 'Назначить' },
    ]);
    let card = '';
    chat.onSend = () => {
      card = chat.to('anna', 'Хлеб', [['Хлеб']]);
    };
    await run.next();
    chat.onSend = () => {};
    clock.later(1000, () => {
      run.stop();
      chat.edit(card, { rows: [['Назначить']] });
    });
    const start = clock.now();

    await run.next();

    expect(clock.now() - start).toBe(1000);
    expect(chat.pressed).toEqual([]);
    expect(run.report().done).toBe(1);
  });
});

describe('LiveRun — своё сообщение и ответ бота', () => {
  test('ответ бота с текстом своего /persona — не своё: своего в ленте нет — разметка сменилась', async () => {
    const { run, chat } = setup([{ who: 'anna', say: '/start' }]);
    const all = chat.messages.bind(chat);
    chat.messages = () => all().filter((m) => !m.out);
    chat.silent = true;
    chat.onSend = (text) => chat.to(undefined, text);

    expect((await run.ping()).error).toStartWith(
      'разметка сообщений web Telegram сменилась',
    );
  });

  test('своё сообщение без текста /persona — не своё /persona', async () => {
    const { run, chat } = setup([{ who: 'anna', say: '/start' }]);
    const all = chat.messages.bind(chat);
    chat.messages = () => all().map((m) => (m.out ? { ...m, text: '' } : m));

    expect((await run.ping()).error).toStartWith(
      'разметка сообщений web Telegram сменилась',
    );
  });

  test('своё /clock — не ответ бота: ответ — следующее входящее', async () => {
    const { run, chat, clock } = await ready([{ clock: '+2d' }]);
    chat.onSend = () =>
      clock.later(400, () => chat.to(undefined, 'Часы: сдвиг +2 д.'));

    expect((await run.next())?.status).toBe('done');
  });
});

describe('LiveRun — подпись только из эмодзи', () => {
  test('press «👍» при «👎», «👍» — жмёт «👍»; expectBtn «👎» при «👍» не сходится', async () => {
    const { run, chat } = await ready([
      { who: 'anna', say: 'голос' },
      { who: 'anna', press: '👍', expectBtn: '👎' },
    ]);
    let card = '';
    chat.onSend = () => {
      card = chat.to('anna', 'голос', [['👎', '👍']]);
    };
    await run.next();
    chat.onPress = () => chat.edit(card, { rows: [['👍']] });

    const record = await run.next();

    expect(chat.pressed).toEqual([{ id: card, label: '👍' }]);
    expect(record?.error).toStartWith('нет кнопки «👎»');
  });
});

describe('LiveRun — ответ на последнее действие', () => {
  /** Вход — меню с «Хлеб»; «Хлеб» — сразу экран с «Назначить»; «Назначить» — реакция теста. */
  const route = (chat: LiveFakeChat, last: () => void, middle = 'Хлеб') => {
    chat.onSend = () => chat.to('anna', 'Меню', [['Хлеб']]);
    chat.onPress = (_id, label) => {
      if (label === 'Хлеб') chat.to('anna', middle, [['Назначить']]);
      else last();
    };
  };
  const PATH = ['/start', 'Хлеб', 'Назначить'] as const;

  test('path без ожиданий: ответ на последнее нажатие через 1 с — в записи его экран', async () => {
    const { run, chat, clock } = await ready([{ who: 'anna', path: PATH }]);
    route(chat, () => clock.later(1000, () => chat.to('anna', 'Кому?')));

    const record = await run.next();

    expect(record).toMatchObject({ status: 'done', screen: 'Кому?' });
  });

  test('path с expect, текст есть и на промежуточном экране: в записи последний экран', async () => {
    const { run, chat, clock } = await ready([
      { who: 'anna', path: PATH, expect: 'Задача' },
    ]);
    route(
      chat,
      () => clock.later(1000, () => chat.to('anna', 'Задача назначена')),
      'Задача: Хлеб',
    );

    const record = await run.next();

    expect(record).toMatchObject({
      status: 'done',
      screen: 'Задача назначена',
    });
  });

  test('path с одноимёнными кнопками: следующее нажатие — после смены экрана', async () => {
    const { run, chat, clock } = await ready([
      { who: 'anna', path: ['/start', 'След.', 'След.'], expect: 'Страница 3' },
    ]);
    let card = '';
    let page = 1;
    chat.onSend = () => {
      card = chat.to('anna', 'Страница 1', [['След.']]);
    };
    chat.onPress = () => {
      const next = page + 1;
      clock.later(600, () => {
        page = next;
        chat.edit(card, { text: `Страница ${next}` });
      });
    };

    const record = await run.next();

    expect(record?.error).toBeUndefined();
    expect(record).toMatchObject({ status: 'done', screen: 'Страница 3' });
  });

  test('path: кнопка старого меню сразу после входа не нажимается — жмётся новое', async () => {
    const { run, chat, clock } = await ready([
      { who: 'anna', path: ['/start', 'Хлеб'] },
    ]);
    const old = chat.to('anna', 'Меню', [['Хлеб']]);
    let fresh = '';
    chat.onSend = () =>
      clock.later(600, () => {
        chat.edit(old, { rows: [] });
        fresh = chat.to('anna', 'Меню', [['Хлеб']]);
      });

    await run.next();

    expect(chat.pressed[0]?.id).toBe(fresh);
  });

  test.each<[string, 'say' | 'press', string]>([
    ['текст тот же', 'say', 'Меню'],
    ['текст тот же', 'press', 'Меню'],
    ['добавлено «Твой выбор»', 'say', 'Меню\nТвой выбор: Хлеб'],
    ['добавлено «Твой выбор»', 'press', 'Меню\nТвой выбор: Хлеб'],
  ])(
    'снятие кнопок прежнего экрана — не ответ (%s, %s): в записи новый экран',
    async (_name, action, text) => {
      const { run, chat, clock } = await ready([
        { who: 'anna', say: '/start' },
        action === 'say'
          ? { who: 'anna', say: 'Хлеб' }
          : { who: 'anna', press: 'Хлеб' },
      ]);
      let menu = '';
      chat.onSend = () => {
        menu = chat.to('anna', 'Меню', [['Хлеб']]);
      };
      await run.next();
      const answer = () => {
        chat.edit(menu, { text, rows: [] });
        clock.later(1000, () => chat.to('anna', 'Новый экран'));
      };
      chat.onSend = answer;
      chat.onPress = answer;

      const record = await run.next();

      expect(record).toMatchObject({ status: 'done', screen: 'Новый экран' });
    },
  );

  test('press без ожиданий: кнопка пришла правкой — ответом считается ответ на нажатие', async () => {
    const { run, chat, clock } = await ready([
      { who: 'anna', say: '/start' },
      { who: 'anna', press: 'Назначить' },
    ]);
    chat.onSend = () => {
      const card = chat.to('anna', 'Хлеб');
      clock.later(1000, () => chat.edit(card, { rows: [['Назначить']] }));
    };
    await run.next();
    chat.onPress = () => clock.later(1000, () => chat.to('anna', 'Кому?'));

    const record = await run.next();

    expect(record).toMatchObject({ status: 'done', screen: 'Кому?' });
  });

  test('path с toast: фрагмент на промежуточное нажатие, на последнее ответа нет — неудача', async () => {
    const { run, chat } = await ready([
      { who: 'anna', path: PATH, toast: 'готово' },
    ]);
    chat.onSend = () => chat.to('anna', 'Меню', [['Хлеб']]);
    chat.onPress = (_id, label) => {
      if (label !== 'Хлеб') return;
      chat.shownToast = 'готово';
      chat.to('anna', 'Хлеб', [['Назначить']]);
    };

    const record = await run.next();

    expect(record?.status).toBe('failed');
    expect(record?.error).toStartWith('ответ на нажатие без «готово»');
  });

  test.each<[string, string, Expectations]>([
    ['молчит', '', {}],
    ['молчит', '', { expect: 'Хлеб' }],
    ['даёт только toast', 'Принято', {}],
    ['даёт только toast', 'Принято', { expect: 'Хлеб' }],
  ])(
    'на последнее нажатие бот %s («%s», %o): done после 4 с',
    async (_name, toast, expectations) => {
      const { run, chat, clock } = await ready([
        { who: 'anna', path: PATH, ...expectations },
      ]);
      route(chat, () => {
        chat.shownToast = toast;
      });
      const start = clock.now();

      const record = await run.next();

      expect(record?.status).toBe('done');
      expect(clock.now() - start).toBe(4000);
    },
  );

  test('path с until, сошедшимся на промежуточном экране: ответа нет — ждём 4 с, а не 30', async () => {
    const { run, chat, clock } = await ready([
      { who: 'anna', path: PATH, until: 'Хлеб' },
    ]);
    route(chat, () => {});
    const start = clock.now();

    const record = await run.next();

    expect(record?.status).toBe('done');
    expect(clock.now() - start).toBe(4000);
  });

  test('path: промежуточное нажатие отвечает только toast — следующая кнопка того же экрана нажата', async () => {
    const { run, chat } = await ready([{ who: 'anna', path: PATH }]);
    chat.onSend = () => chat.to('anna', 'Меню', [['Хлеб', 'Назначить']]);
    chat.onPress = (_id, label) => {
      if (label === 'Хлеб') chat.shownToast = 'Выбран';
      else chat.to('anna', 'Кому?');
    };

    const record = await run.next();

    expect(record?.status).toBe('done');
    expect(chat.pressed.map((p) => p.label)).toEqual(['Хлеб', 'Назначить']);
  });

  /** Всплывающий ответ, как у `/k/`: один элемент, гаснет через `ms` после последнего показа. */
  const popups = (chat: LiveFakeChat, clock: LiveClock, ms = 3000) => {
    let shows = 0;
    return (text: string) => {
      chat.shownToast = text;
      const show = ++shows;
      clock.later(ms, () => {
        if (show === shows) chat.shownToast = '';
      });
    };
  };

  /** Счётчик: каждое «+» сразу меняет экран; `answer` — всплывающий ответ. */
  const counter = (chat: LiveFakeChat, answer: () => void) => {
    let card = '';
    let count = 0;
    chat.onSend = () => {
      card = chat.to('anna', 'Штук 0', [['+']]);
    };
    chat.onPress = () => {
      count += 1;
      chat.edit(card, { text: `Штук ${count}` });
      answer();
    };
  };
  const PLUS: ChatStep = {
    who: 'anna',
    path: ['/start', '+', '+'],
    toast: 'Добавлено',
  };

  test('path с одинаковым toast на соседних нажатиях: следующее — после того, как он погас', async () => {
    const { run, chat, clock } = await ready([PLUS]);
    const popup = popups(chat, clock);
    counter(chat, () => popup('Добавлено'));

    const record = await run.next();

    expect(record?.error).toBeUndefined();
    expect(record).toMatchObject({ status: 'done', toast: 'Добавлено' });
  });

  test('path с toast: прежний ответ не гаснет — через 4 с жмём всё равно', async () => {
    const { run, chat, clock } = await ready([PLUS]);
    counter(chat, () => {
      chat.shownToast = 'Добавлено';
    });
    const start = clock.now();

    await run.next();

    expect(chat.pressed).toHaveLength(2);
    expect(clock.now() - start).toBeGreaterThanOrEqual(4000);
  });

  test('ответ промежуточного нажатия пришёл после смены экрана — берётся последний отличный', async () => {
    const { run, chat, clock } = await ready([
      { who: 'anna', path: ['/start', 'A', 'B'], toast: 'Готово' },
    ]);
    const popup = popups(chat, clock);
    let card = '';
    chat.onSend = () => {
      card = chat.to('anna', 'Меню', [['A']]);
    };
    chat.onPress = (_id, label) =>
      clock.later(400, () => {
        chat.edit(card, { text: `После ${label}`, rows: [['B']] });
        clock.later(200, () => popup(label === 'A' ? 'Выбран' : 'Готово'));
      });

    const record = await run.next();

    expect(record?.error).toBeUndefined();
    expect(record).toMatchObject({ status: 'done', toast: 'Готово' });
  });

  test('ответ с нужным фрагментом следующим не перезаписывается', async () => {
    const { run, chat, clock } = await ready([
      { who: 'anna', press: 'Хлеб', toast: 'Готово', expect: 'создана' },
    ]);
    chat.to('anna', 'Меню', [['Хлеб']]);
    chat.onPress = () => {
      chat.shownToast = 'Готово';
      clock.later(400, () => {
        chat.shownToast = 'Другое';
      });
      clock.later(800, () => chat.to('anna', 'Задача создана'));
    };

    const record = await run.next();

    expect(record).toMatchObject({ status: 'done', toast: 'Готово' });
  });

  test('pressIn: ответ считается с момента нажатия', async () => {
    const { run, chat, clock } = await ready([
      { who: 'anna', say: '/start' },
      { who: 'anna', pressIn: ['Хлеб', 'Назначить'] },
    ]);
    chat.onSend = () => {
      const card = chat.to('anna', 'Хлеб');
      clock.later(1000, () => chat.edit(card, { rows: [['Назначить']] }));
    };
    await run.next();
    chat.onPress = () => clock.later(1000, () => chat.to('anna', 'Кому?'));

    const record = await run.next();

    expect(record).toMatchObject({ status: 'done', screen: 'Кому?' });
  });

  test.each<[string, string[][], string]>([
    ['без кнопок дополнено текстом', [], 'Лог\nещё строка'],
    ['с кнопками заменено другим текстом без кнопок', [['Да']], 'Готово'],
  ])('сообщение %s — это ответ, 4 с не ждём', async (_name, rows, text) => {
    const { run, chat, clock } = await ready([{ who: 'anna', say: 'Хлеб' }]);
    const card = chat.to('anna', 'Лог', rows);
    chat.onSend = () =>
      clock.later(600, () => chat.edit(card, { text, rows: [] }));
    const start = clock.now();

    const record = await run.next();

    expect(record?.status).toBe('done');
    expect(clock.now() - start).toBe(600);
  });

  test('path: сменились только кнопки — следующее нажатие не ждёт', async () => {
    const { run, chat, clock } = await ready([
      { who: 'anna', path: ['/start', 'A', 'B'] },
    ]);
    let card = '';
    chat.onSend = () => {
      card = chat.to('anna', 'Выбор', [['A']]);
    };
    chat.onPress = (_id, label) => {
      if (label === 'A') chat.edit(card, { rows: [['B']] });
      else chat.to('anna', 'Готово');
    };
    const start = clock.now();

    const record = await run.next();

    expect(record?.status).toBe('done');
    expect(clock.now() - start).toBe(0);
  });

  test.each([0, 800, 1000, 1500])(
    'path с одинаковым toast, бот отвечает через %d мс, ответ виден 3,2 с — done',
    async (delay) => {
      const { run, chat, clock } = await ready([PLUS]);
      const popup = popups(chat, clock, 3200);
      let card = '';
      let count = 0;
      chat.onSend = () => {
        card = chat.to('anna', 'Штук 0', [['+']]);
      };
      chat.onPress = () =>
        clock.later(delay, () => {
          count += 1;
          chat.edit(card, { text: `Штук ${count}` });
          popup('Добавлено');
        });

      const record = await run.next();

      expect(record?.error).toBeUndefined();
      expect(record).toMatchObject({ status: 'done', screen: 'Штук 2' });
    },
  );

  test('toast шага только из эмодзи: пустой ответ не совпал — нажатия не ждут, ответ в записи', async () => {
    const { run, chat, clock } = await ready([
      { who: 'anna', path: ['/start', '+', '+'], toast: '👍' },
    ]);
    let count = 0;
    counter(chat, () => {
      count += 1;
      if (count === 2) chat.shownToast = '👍';
    });
    const start = clock.now();

    const record = await run.next();

    expect(record).toMatchObject({ status: 'done', toast: '👍' });
    expect(clock.now() - start).toBe(0);
  });
});

/** Прогон с портом хода: `seen` — что видно в `progress()` в миг каждого уведомления. */
const watched = async (steps: ChatStep[]) => {
  const clock = new LiveClock();
  const chat = new LiveFakeChat(clock);
  const store = new LiveMemoryStore();
  const seen: (LiveProgress | undefined)[] = [];
  const run: LiveRun = new LiveRun(liveConfig(kase(steps)), {
    chat,
    time: clock,
    store,
    progress: () => seen.push(run.progress()),
  });
  await run.ping();
  return { clock, chat, run, store, seen };
};

/** Шаг пути: `/start` открывает «Меню» с `first`, дальше — по реакции `press`. */
const route = (
  chat: LiveFakeChat,
  press: (id: string, label: string) => void,
) => {
  let menu = '';
  chat.onSend = () => {
    menu = chat.to('anna', 'Меню', [['Школа']]);
  };
  chat.onPress = press;
  return () => menu;
};

describe('LiveRun — итог по каждому ожиданию', () => {
  const step: ChatStep = {
    who: 'anna',
    press: 'Дальше',
    expect: 'Хлеб',
    until: 'Готово',
    expectBtn: 'Назначить',
    toast: 'выполнена',
    absent: 'Ошибка',
    absentBtn: 'Удалить',
  };

  const run6 = async (text: string, button: string, toast: string) => {
    const { run, chat } = await ready([{ who: 'anna', say: '/start' }, step]);
    let card = '';
    chat.onSend = () => {
      card = chat.to('anna', 'Меню', [['Дальше']]);
    };
    await run.next();
    chat.onPress = () => {
      chat.shownToast = toast;
      chat.edit(card, { text, rows: [[button]] });
    };
    return run.next();
  };

  test('все сошлись — шесть строк по порядку видов, ok', async () => {
    const record = await run6('Хлеб. Готово', 'Назначить', 'Задача выполнена');

    expect(record?.status).toBe('done');
    expect(record?.checks).toEqual([
      { kind: 'expect', text: 'Хлеб', ok: true },
      { kind: 'until', text: 'Готово', ok: true },
      { kind: 'expectBtn', text: 'Назначить', ok: true },
      { kind: 'toast', text: 'выполнена', ok: true },
      { kind: 'absent', text: 'Ошибка', ok: true },
      { kind: 'absentBtn', text: 'Удалить', ok: true },
    ]);
    expect(record && 'reason' in record).toBe(false);
  });

  test('ни одно не сошлось — те же строки без ok; неудачи прежние, причины нет', async () => {
    const record = await run6('Ошибка', 'Удалить', 'Нельзя');

    expect(record?.checks?.map((c) => [c.kind, c.ok])).toEqual([
      ['expect', false],
      ['until', false],
      ['expectBtn', false],
      ['toast', false],
      ['absent', false],
      ['absentBtn', false],
    ]);
    expect(record?.error).toStartWith(
      'нет «Хлеб»; не дождались «Готово»; есть «Ошибка»; нет кнопки «Назначить»; есть кнопка «Удалить»; ответ на нажатие без «выполнена». Пришло',
    );
    expect(record && 'reason' in record).toBe(false);
    expect(record && 'came' in record).toBe(false);
  });

  test('список фрагментов — строка на каждый', async () => {
    const { run, chat } = await ready([
      { who: 'anna', say: '/start', expect: ['Хлеб', 'Соль'] },
    ]);
    chat.onSend = () => chat.to('anna', 'Хлеб');

    expect((await run.next())?.checks).toEqual([
      { kind: 'expect', text: 'Хлеб', ok: true },
      { kind: 'expect', text: 'Соль', ok: false },
    ]);
  });

  test('шаг без ожиданий — полей checks, came, trace, reason нет', async () => {
    const { run, chat } = await ready([{ who: 'anna', say: '/start' }]);
    chat.onSend = () => chat.to('anna', 'Меню');

    expect(Object.keys((await run.next()) ?? {}).sort()).toEqual([
      'buttons',
      'label',
      'n',
      'screen',
      'status',
      'who',
    ]);
  });

  test('чат сломался посреди сверки — checks нет, причины нет', async () => {
    const { run, chat, clock } = await ready([
      { who: 'anna', say: '/start', expect: 'Меню' },
    ]);
    chat.onSend = () =>
      clock.later(1000, () => {
        chat.messages = () => {
          throw new Error('разметка сменилась');
        };
      });

    const record = await run.next();

    expect(record?.error).toBe('разметка сменилась');
    expect(record && 'checks' in record).toBe(false);
    expect(record && 'reason' in record).toBe(false);
  });
});

describe('LiveRun — действие не вышло: причина вместо checks', () => {
  test.each<[string, ChatStep, string]>([
    [
      'press',
      { who: 'anna', press: 'Студенты', expect: 'Хлеб' },
      'Кнопки «Студенты» на экране нет.',
    ],
    [
      'pressIn',
      { who: 'anna', pressIn: ['Заявка', 'Принять'], expect: 'Хлеб' },
      'Сообщения с «Заявка» и кнопкой «Принять» на экране нет.',
    ],
  ])('%s', async (_name, step, reason) => {
    const { run } = await ready([step]);

    const record = await run.next();

    expect(record?.reason).toBe(reason);
    expect(record?.error).toStartWith('нет ');
    expect(record && 'checks' in record).toBe(false);
  });

  test('персона не переключилась', async () => {
    const { run, chat } = await ready([
      { who: 'boris', say: '/start', expect: 'Меню' },
    ]);
    chat.silent = true;

    const record = await run.next();

    expect(record?.reason).toBe('Бот не переключил персону.');
    expect(record?.error).toBe(
      'бот не переключил персону «boris» за 4 с. Пришло в чат Борис: ничего',
    );
    expect(record && 'checks' in record).toBe(false);
  });

  test.each([
    ['', 'Бот не ответил на /clock.'],
    ['Не понял «+2d».', 'Часы не сдвинуты.'],
    [
      'Часы: сдвиг +2 д.\nКолбэк сдвига не удался: часы сдвинуты.',
      'Колбэк сдвига продукта не удался.',
    ],
  ])('часы, ответ «%s» — «%s»', async (reply, reason) => {
    const { run, chat } = await ready([
      { clock: '+2d', to: 'anna', expect: 'убрана' },
    ]);
    chat.onSend = () => {
      if (reply !== '') chat.to(undefined, reply);
    };

    const record = await run.next();

    expect(record?.reason).toBe(reason);
    expect(record && 'checks' in record).toBe(false);
  });

  test('открыт другой чат', async () => {
    const { run, chat } = await ready([{ who: 'anna', say: '/start' }]);
    chat.room = 'Избранное';

    expect((await run.next())?.reason).toBe('Открыт другой чат.');
  });
});

describe('LiveRun — came: на чём сошлось', () => {
  test('нужное сообщение предпоследнее — came оно, screen — последнее', async () => {
    const { run, chat } = await ready([
      { who: 'anna', say: '/start', expect: 'покинул' },
    ]);
    chat.onSend = () => {
      chat.to('anna', 'Андрей покинул учёбу');
      chat.to('anna', 'Меню');
    };

    const record = await run.next();

    expect(record?.came).toEqual({ text: 'Андрей покинул учёбу', by: 'text' });
    expect(record?.screen).toBe('Меню');
  });

  test('под одно ожидание подходят два — последнее из них; первое сошедшееся ожидание важнее', async () => {
    const { run, chat } = await ready([
      {
        who: 'anna',
        say: '/start',
        expect: ['нет такого', 'Хлеб'],
        expectBtn: 'Отмена',
      },
    ]);
    chat.onSend = () => {
      chat.to('anna', 'Хлеб раз');
      chat.to('anna', 'Хлеб два');
      chat.to('anna', 'Меню', [['Отмена']]);
    };

    expect((await run.next())?.came).toEqual({ text: 'Хлеб два', by: 'text' });
  });

  test('только кнопка — by: button', async () => {
    const { run, chat } = await ready([
      { who: 'anna', say: '/start', expectBtn: 'Отмена' },
    ]);
    chat.onSend = () => {
      chat.to('anna', 'Кому?', [['Отмена']]);
      chat.to('anna', 'Меню');
    };

    expect((await run.next())?.came).toEqual({ text: 'Кому?', by: 'button' });
  });

  test('только toast — его текст', async () => {
    const { run, chat } = await ready([
      { who: 'anna', say: '/start' },
      { who: 'anna', press: 'Хлеб', toast: 'выполнена' },
    ]);
    chat.onSend = () => chat.to('anna', 'Меню', [['Хлеб']]);
    await run.next();
    chat.onPress = () => {
      chat.shownToast = 'Задача выполнена';
    };

    expect((await run.next())?.came).toEqual({
      text: 'Задача выполнена',
      by: 'toast',
    });
  });

  test('только «нет»-ожидания — came нет', async () => {
    const { run, chat } = await ready([
      { who: 'anna', say: '/start', absent: 'Ошибка' },
    ]);
    chat.onSend = () => chat.to('anna', 'Меню');

    const record = await run.next();

    expect(record?.status).toBe('done');
    expect(record && 'came' in record).toBe(false);
  });
});

describe('LiveRun — trace пути', () => {
  const path: ChatStep = {
    who: 'anna',
    path: ['/start', 'Школа', 'Потоки', 'Студенты'],
    expect: 'Андрей',
  };

  test('путь пройден — done по числу действий, вход первым', async () => {
    const { run, chat } = await ready([path]);
    const menu = route(chat, (_id, label) =>
      chat.edit(
        menu(),
        label === 'Школа'
          ? { rows: [['Потоки']] }
          : label === 'Потоки'
            ? { rows: [['Студенты']] }
            : { text: 'Андрей' },
      ),
    );

    const record = await run.next();

    expect(record?.status).toBe('done');
    expect(record?.trace).toEqual({ done: 4 });
  });

  const stuck = async () => {
    const all = await ready([path]);
    const menu = route(all.chat, (_id, label) => {
      if (label === 'Школа') all.chat.edit(menu(), { rows: [['Потоки']] });
    });
    return { ...all, menu };
  };

  test('встал на третьем нажатии, экран не сменился — done: 3, stalled', async () => {
    const { run } = await stuck();

    const record = await run.next();

    expect(record?.trace).toEqual({ done: 3, stalled: true });
    expect(record?.reason).toBe('Кнопки «Студенты» на экране нет.');
  });

  test('экран сменился на другой — stalled нет', async () => {
    const { run, chat } = await ready([path]);
    const menu = route(chat, (_id, label) =>
      chat.edit(
        menu(),
        label === 'Школа'
          ? { rows: [['Потоки']] }
          : { text: 'Курсы', rows: [['Назад']] },
      ),
    );

    expect((await run.next())?.trace).toEqual({ done: 3 });
  });

  test('живого места нет — stalled нет', async () => {
    const { run, chat } = await ready([path]);
    const menu = route(chat, () => chat.edit(menu(), { rows: [] }));

    expect((await run.next())?.trace).toEqual({ done: 2 });
  });

  test('не путь — trace нет', async () => {
    const { run } = await ready([{ who: 'anna', press: 'Хлеб' }]);

    const record = await run.next();

    expect(record && 'trace' in record).toBe(false);
  });

  test('повторная сверка без действия — trace прежний; «Повторить действие» — заново', async () => {
    const { run } = await stuck();
    await run.next();

    const checked = await run.next();
    const again = await run.repeat();

    expect(checked?.trace).toEqual({ done: 3, stalled: true });
    expect(again?.trace).toEqual({ done: 3, stalled: true });
  });

  test('персона не переключилась на повторе — прошлый ход не переносится', async () => {
    const { run, chat } = await ready([
      { who: 'boris', path: ['/start', 'Школа'] },
    ]);
    chat.silent = true;

    const record = await run.next();

    expect(record && 'trace' in record).toBe(false);
  });
});

describe('LiveRun — ход шага и порт', () => {
  const path: ChatStep = {
    who: 'anna',
    path: ['/start', 'Школа', 'Потоки'],
  };
  const open = (chat: LiveFakeChat) => {
    const menu = route(chat, (_id, label) =>
      chat.edit(
        menu(),
        label === 'Школа' ? { rows: [['Потоки']] } : { text: 'Список' },
      ),
    );
  };

  test('после смены персоны, каждого действия и в начале сверки; до и после шага — undefined', async () => {
    const { run, chat, seen } = await watched([path]);
    open(chat);
    expect(seen).toEqual([]);
    expect(run.progress()).toBeUndefined();

    await run.next();

    expect(seen).toEqual([
      { phase: 'act', done: 0 },
      { phase: 'act', done: 1 },
      { phase: 'act', done: 2 },
      { phase: 'act', done: 3 },
      { phase: 'check', done: 3 },
    ]);
    expect(run.progress()).toBeUndefined();
  });

  test('пока персона переключается — фаза persona; без смены уведомления о ней нет', async () => {
    const { run, chat, seen, clock } = await watched([
      { who: 'anna', say: '/start' },
      { who: 'anna', say: 'Хлеб' },
    ]);
    chat.silent = true;
    let during: LiveProgress | undefined;
    clock.later(1000, () => {
      during = run.progress();
      chat.to(undefined, 'Дальше ты — Анна (anna).');
    });
    chat.onSend = () => chat.to('anna', 'ок');

    await run.next();
    seen.length = 0;
    await run.next();

    expect(during).toEqual({ phase: 'persona', done: 0 });
    expect(seen).toEqual([
      { phase: 'act', done: 1 },
      { phase: 'check', done: 1 },
    ]);
  });

  test('повторная сверка пути — только начало сверки с прежним числом действий', async () => {
    const { run, chat, seen } = await watched([path]);
    route(chat, () => {});
    await run.next();
    seen.length = 0;

    await run.next();

    expect(seen).toEqual([{ phase: 'check', done: 2 }]);
  });

  test('снятый прогон — порт молчит', async () => {
    const { run, chat, seen } = await watched([path]);
    open(chat);
    const press = chat.onPress;
    chat.onPress = (id, label) => {
      run.stop();
      press(id, label);
    };

    await run.next();

    expect(seen).toEqual([
      { phase: 'act', done: 0 },
      { phase: 'act', done: 1 },
    ]);
  });

  test('порт бросает — шаг идёт', async () => {
    const clock = new LiveClock();
    const chat = new LiveFakeChat(clock);
    const run = new LiveRun(liveConfig(kase([path])), {
      chat,
      time: clock,
      store: new LiveMemoryStore(),
      progress: () => {
        throw new Error('панель упала');
      },
    });
    await run.ping();
    open(chat);

    expect((await run.next())?.status).toBe('done');
  });

  test('имя персоны по ключу — из ответа /persona', async () => {
    const { run } = setup([{ who: 'anna', say: '/start' }]);
    expect(run.person('anna')).toBeUndefined();

    await run.ping();

    expect(run.person('anna')).toBe('Анна');
    expect(run.person('нет')).toBeUndefined();
  });
});

describe('LiveRun — новые поля во вкладке и «Засчитать»', () => {
  const steps: ChatStep[] = [
    { who: 'anna', say: '/start', expect: ['Меню', 'Хлеб'] },
    { who: 'anna', say: 'Хлеб' },
  ];
  const fields = {
    checks: [
      { kind: 'expect', text: 'Меню', ok: true },
      { kind: 'expect', text: 'Хлеб', ok: false },
    ],
    came: { text: 'Меню', by: 'text' },
  } as const;

  test('переживают перезагрузку, видны в отчёте и хуке', async () => {
    const { run, chat, store } = await ready(steps);
    const heard: LiveStepRecord[] = [];
    run.on.step = (record) => heard.push(record);
    chat.onSend = () => chat.to('anna', 'Меню');

    await run.next();

    expect(heard[0]).toMatchObject(fields);
    expect(status(run, 1)).toMatchObject(fields);
    expect(status(setup(steps, { store }).run, 1)).toMatchObject(fields);
  });

  test('accept() переносит checks, came', async () => {
    const { run, chat } = await ready(steps);
    chat.onSend = () => chat.to('anna', 'Меню');
    await run.next();

    expect(run.accept()).toMatchObject({ status: 'accepted', ...fields });
  });

  test('accept() переносит trace и reason', async () => {
    const { run, chat } = await ready([
      { who: 'anna', path: ['/start', 'Школа', 'Потоки'] },
    ]);
    route(chat, () => {});
    await run.next();

    expect(run.accept()).toMatchObject({
      trace: { done: 2, stalled: true },
      reason: 'Кнопки «Потоки» на экране нет.',
    });
  });

  test('старая запись вкладки без новых полей читается и засчитывается без них', async () => {
    const store = new LiveMemoryStore();
    const old: LiveStepRecord = {
      n: 1,
      label: 'Анна пишет «/start»',
      who: 'anna',
      status: 'failed',
      error: 'нет «Меню»',
      screen: '',
      buttons: [],
    };
    store.write(KEY, JSON.stringify({ at: 0, steps: [old], notes: [] }));

    const { run } = await ready(steps, { store });

    expect(status(run, 1)).toEqual(old);
    expect(run.accept()).toEqual({ ...old, status: 'accepted' });
  });
});

describe('LiveRun — бот промолчал', () => {
  const step: ChatStep = { who: 'anna', say: '/start' };

  test('шаг пройден без ответа — запись silent', async () => {
    const { run, chat } = await ready([step]);
    chat.to('anna', 'Старый экран');

    const record = await run.next();

    expect(record).toMatchObject({ status: 'done', silent: true });
  });

  test('ответ есть — поля нет', async () => {
    const { run, chat } = await ready([step]);
    chat.onSend = () => chat.to('anna', 'Меню');

    expect(await run.next()).not.toHaveProperty('silent');
  });

  test('только всплывающий ответ — бот прислал: поля нет', async () => {
    const { run, chat } = await ready([step]);
    chat.onSend = () => {
      chat.shownToast = 'Принято';
    };

    const record = await run.next();

    expect(record).toMatchObject({ status: 'done', toast: 'Принято' });
    expect(record).not.toHaveProperty('silent');
  });

  test('часы — ответ проверен действием: поля нет', async () => {
    const { run, chat } = await ready([{ clock: '+2d' }]);
    chat.onSend = () => chat.to(undefined, 'Часы: сдвиг +2 д.');

    const record = await run.next();

    expect(record).toMatchObject({ status: 'done' });
    expect(record).not.toHaveProperty('silent');
  });

  test('неудача — поля нет', async () => {
    const { run } = await ready([{ ...step, expect: 'Меню' }]);

    const record = await run.next();

    expect(record).toMatchObject({ status: 'failed' });
    expect(record).not.toHaveProperty('silent');
  });
});

describe('LiveRun — сверка этого ожидания', () => {
  const step: ChatStep = {
    who: 'anna',
    say: 'сам',
    manual: 'с телефона',
    expect: 'Создана',
  };

  test('не сошлась — checked; повтор действия ждёт заново без неё, запись остаётся', async () => {
    const { run } = await ready([step]);
    await run.next();
    expect(run.checked()).toBe(false);
    await run.next();
    expect([run.state(1), run.checked()]).toEqual(['waiting', true]);

    await run.repeat();

    expect([run.state(1), run.checked()]).toEqual(['waiting', false]);
    expect(run.record(1)?.status).toBe('failed');
  });

  test('неудача до ожидания (чужой чат) новому ожиданию не переходит', async () => {
    const { run, chat } = await ready([step]);
    const room = chat.room;
    chat.room = 'Группа школы';
    await run.next();
    expect([run.state(1), run.checked()]).toEqual(['failed', false]);

    chat.room = room;
    await run.next();

    expect([run.state(1), run.checked()]).toEqual(['waiting', false]);
    expect(run.record(1)?.status).toBe('failed');
  });
});

describe('LiveRun — путь по одному действию', () => {
  const steps: ChatStep[] = [
    { who: 'anna', path: ['/start', 'Хлеб', 'Назначить'], expectBtn: 'Отмена' },
  ];

  /** Бот пути: экран на каждое действие — новым сообщением. */
  const bot = (chat: LiveFakeChat) => {
    chat.onSend = () => chat.to('anna', 'Меню', [['Хлеб']]);
    chat.onPress = (_id, label) => {
      if (label === 'Хлеб') chat.to('anna', 'Хлеб', [['Назначить']]);
      else chat.to('anna', 'Кому?', [['Отмена']]);
    };
  };

  const walking = async (list: ChatStep[] = steps) => {
    const all = await ready(list);
    bot(all.chat);
    const hooked: number[] = [];
    all.run.on.step = (record) => hooked.push(record.n);
    return { ...all, hooked };
  };

  const labels = (chat: LiveFakeChat) => chat.pressed.map((p) => p.label);
  const saved = (store: LiveMemoryStore) =>
    JSON.parse(store.read(KEY) ?? '{}') as Record<string, unknown>;

  test('три захода по одному действию: пауза после каждого, сверка и запись — после последнего', async () => {
    const { run, chat, store, hooked } = await walking();

    expect(run.rest()).toBe(true);
    expect(await run.next('one')).toBeUndefined();
    expect(chat.sent).toEqual(['/persona anna', '/start']);
    expect(labels(chat)).toEqual([]);
    expect([run.state(1), run.paused()]).toEqual(['paused', { done: 1 }]);
    expect([run.acted(), run.canAccept(), run.canRepeat()]).toEqual([
      false,
      false,
      true,
    ]);
    expect(run.rest()).toBe(true);
    expect(run.accept()).toBeUndefined();
    expect(saved(store)).toMatchObject({ at: 0, acted: 1, path: { done: 1 } });
    expect(run.record(1)).toBeUndefined();

    expect(await run.next('one')).toBeUndefined();
    expect(labels(chat)).toEqual(['Хлеб']);
    expect([run.paused(), run.rest()]).toEqual([{ done: 2 }, false]);
    expect(hooked).toEqual([]);

    const record = await run.next('one');

    expect(labels(chat)).toEqual(['Хлеб', 'Назначить']);
    expect(chat.sent).toEqual(['/persona anna', '/start']);
    expect(record).toMatchObject({ status: 'done', trace: { done: 3 } });
    expect([run.paused(), hooked]).toEqual([undefined, [1]]);
    expect(saved(store)).not.toHaveProperty('path');
    expect(saved(store)).not.toHaveProperty('acted');
  });

  test('ожидания сверяются снимком от начала шага: текст первого экрана в счёт', async () => {
    const { run } = await walking([
      { who: 'anna', path: ['/start', 'Хлеб'], expect: 'Меню' },
    ]);

    await run.next('one');

    expect((await run.next('one'))?.status).toBe('done');
  });

  test('после паузы «all» проходит остаток разом', async () => {
    const { run, chat } = await walking();
    await run.next('one');

    const record = await run.next('all');

    expect(labels(chat)).toEqual(['Хлеб', 'Назначить']);
    expect(record).toMatchObject({ status: 'done', trace: { done: 3 } });
  });

  test.each<[string, ChatStep]>([
    ['say', { who: 'anna', say: '/start' }],
    ['часы', { clock: '+2d' }],
  ])(
    'шаг из одного действия (%s): «one» и «all» одинаковы',
    async (_, step) => {
      const results = [];
      for (const mode of ['one', 'all'] as const) {
        const { run, chat } = await ready([step]);
        chat.onSend = () =>
          step.clock === undefined
            ? chat.to('anna', 'ок')
            : chat.to(undefined, 'Часы: сдвиг +2 д');
        expect(run.rest()).toBe(false);
        const record = await run.next(mode);
        results.push([record?.status, chat.sent, run.paused()]);
      }

      expect(results[0]).toEqual(results[1] as (typeof results)[number]);
      expect(results[0]?.[0]).toBe('done');
    },
  );

  test('manual с путём: ждёт человека в обоих режимах, «весь шаг» не нужен', async () => {
    const { run, chat } = await walking([
      { who: 'anna', path: ['/start', 'Хлеб'], manual: 'с телефона' },
    ]);

    expect(run.rest()).toBe(false);
    expect(await run.next('one')).toBeUndefined();
    expect([run.state(1), run.paused(), chat.sent]).toEqual([
      'waiting',
      undefined,
      [],
    ]);
  });

  test('бот не ответил на действие — пауза через 4 с с пометкой «экран не сменился»', async () => {
    const { run, chat, clock } = await ready(steps);
    chat.onSend = () => {};
    const start = clock.now();

    expect(await run.next('one')).toBeUndefined();

    expect(clock.now() - start).toBe(4000);
    expect(run.paused()).toEqual({ done: 1, stalled: true });
  });

  test('человек нажал в чате сам: следующая кнопка есть — панель её жмёт', async () => {
    const { run, chat } = await walking();
    await run.next('one');
    chat.to('anna', 'Другое', [['Хлеб']]);

    await run.next('one');

    expect(labels(chat)).toEqual(['Хлеб']);
  });

  test('человек ушёл на другой экран — шаг не сошёлся, путь снят: «Дальше» только сверяет', async () => {
    const { run, chat, store } = await walking();
    await run.next('one');
    chat.to('anna', 'Настройки', [['Назад']]);

    const failed = await run.next('one');
    const pressed = chat.pressed.length;
    const again = await run.next('one');

    expect(failed).toMatchObject({
      status: 'failed',
      reason: 'Кнопки «Хлеб» на экране нет.',
      trace: { done: 1 },
    });
    expect([run.paused(), run.acted(), run.canAccept()]).toEqual([
      undefined,
      true,
      true,
    ]);
    expect(saved(store)).not.toHaveProperty('path');
    expect(run.rest()).toBe(false);
    expect(again?.status).toBe('failed');
    expect([chat.pressed.length, chat.sent]).toEqual([
      pressed,
      ['/persona anna', '/start'],
    ]);
  });

  test('чужой чат на паузе — неудача с целым путём; вернулся — продолжение с того же места', async () => {
    const { run, chat } = await walking();
    await run.next('one');
    chat.room = 'Группа';

    const failed = await run.next('one');

    expect(failed).toMatchObject({
      status: 'failed',
      reason: 'Открыт другой чат.',
      trace: { done: 1 },
    });
    expect([run.state(1), run.paused(), run.acted()]).toEqual([
      'failed',
      { done: 1 },
      false,
    ]);
    expect([run.canAccept(), run.canRepeat(), run.rest()]).toEqual([
      false,
      true,
      true,
    ]);

    chat.room = 'Учебный бот';
    await run.next('one');

    expect(labels(chat)).toEqual(['Хлеб']);
    expect([run.state(1), run.record(1)]).toEqual(['paused', undefined]);
  });

  test('«Повторить» на паузе — путь с начала, пауза после первого действия', async () => {
    const { run, chat } = await walking();
    await run.next('one');
    await run.next('one');

    expect(await run.repeat('one')).toBeUndefined();

    expect(chat.sent).toEqual(['/persona anna', '/start', '/start']);
    expect(labels(chat)).toEqual(['Хлеб']);
    expect(run.paused()).toEqual({ done: 1 });
  });

  test('«Повторить» после неудачи нажатия — путь заново, прежняя неудача на паузе не видна', async () => {
    const { run, chat } = await walking();
    await run.next('one');
    chat.to('anna', 'Настройки', [['Назад']]);
    await run.next('one');

    expect(await run.repeat('one')).toBeUndefined();

    expect([run.state(1), run.record(1)]).toEqual(['paused', undefined]);
    expect(run.report().steps.map((s) => s.n)).toEqual([0]);
  });

  test('перезагрузка на паузе: путь виден до шага 0, после него — нажатие сразу, без ожидания смены', async () => {
    const first = await walking();
    await first.run.next('one');

    const second = again(first, steps);
    const before = [second.paused(), second.state(1)];
    await second.ping();
    first.chat.sent.length = 0;
    const start = first.clock.now();
    first.chat.onPress = () => {
      first.chat.to('anna', 'Хлеб', [['Назначить']]);
    };
    await second.next('one');

    expect(before).toEqual([{ done: 1 }, 'paused']);
    expect(first.chat.sent).toEqual(['/persona anna']);
    expect(labels(first.chat)).toEqual(['Хлеб']);
    expect(first.clock.now() - start).toBeLessThan(4000);
    expect(second.paused()).toEqual({ done: 2 });
  });

  test('перезагрузка посреди «all»: сделанное не нажимается второй раз', async () => {
    const first = await walking();
    let during: string | null = null;
    first.chat.onPress = (_id, label) => {
      if (label === 'Хлеб') first.chat.to('anna', 'Хлеб', [['Назначить']]);
      else {
        during = first.store.read(KEY);
        first.chat.to('anna', 'Кому?', [['Отмена']]);
      }
    };
    await first.run.next('all');

    const { run } = reload(first, during, steps);

    expect(run.paused()).toEqual({ done: 2 });
  });

  test.each<[string, object, ChatStep[], LiveTrace | undefined, boolean]>([
    ['acted без path — сверит', { acted: 1 }, steps, undefined, true],
    [
      'acted и path — пауза',
      { acted: 1, path: { done: 2 } },
      steps,
      { done: 2 },
      false,
    ],
    ['path без acted', { path: { done: 1 } }, steps, undefined, false],
    [
      'у шага нет path',
      { acted: 1, path: { done: 1 } },
      [{ who: 'anna', say: 'x' }],
      undefined,
      true,
    ],
    [
      'done не целое',
      { acted: 1, path: { done: 1.5 } },
      steps,
      undefined,
      true,
    ],
    ['done меньше 1', { acted: 1, path: { done: 0 } }, steps, undefined, true],
    [
      'done не меньше длины',
      { acted: 1, path: { done: 3 } },
      steps,
      undefined,
      true,
    ],
    ['path — не объект', { acted: 1, path: 2 }, steps, undefined, true],
    [
      'пометка «экран не сменился» сохраняется',
      { acted: 1, path: { done: 1, stalled: true } },
      steps,
      { done: 1, stalled: true },
      false,
    ],
    [
      'пометка не true — без неё',
      { acted: 1, path: { done: 1, stalled: false } },
      steps,
      { done: 1 },
      false,
    ],
  ])('запись вкладки: %s', async (_, record, list, paused, acted) => {
    const store = new LiveMemoryStore();
    store.write(
      KEY,
      JSON.stringify({ at: 0, steps: [], notes: [], ...record }),
    );
    const { run } = await ready(list, { store });

    expect([run.paused(), run.acted()]).toEqual([paused, acted]);
  });

  test('path без acted из записи вкладки не переписывается', async () => {
    const store = new LiveMemoryStore();
    store.write(
      KEY,
      JSON.stringify({ at: 0, steps: [], notes: [], path: { done: 1 } }),
    );
    const { run } = await ready(steps, { store });

    run.note('ок');

    expect(saved(store)).not.toHaveProperty('path');
  });

  test('после перезагрузки на паузе второго шага замечание — к нему, до шага 0 тоже', async () => {
    const list: ChatStep[] = [
      { who: 'anna', say: 'x' },
      ...(steps as ChatStep[]),
    ];
    const first = await walking(list);
    first.chat.onSend = () => first.chat.to('anna', 'Меню', [['Хлеб']]);
    await first.run.next('one');
    await first.run.next('one');

    expect(again(first, list).noteStep()).toBe(2);
  });

  test('перед паузой ход шага — ожидание ответа', async () => {
    const clock = new LiveClock();
    const chat = new LiveFakeChat(clock);
    const seen: (LiveProgress | undefined)[] = [];
    const run: LiveRun = new LiveRun(liveConfig(kase(steps)), {
      chat,
      time: clock,
      store: new LiveMemoryStore(),
      progress: () => seen.push(run.progress()),
    });
    bot(chat);
    await run.ping();

    await run.next('one');

    expect(seen.at(-1)).toEqual({ phase: 'check', done: 1 });
    expect(run.progress()).toBeUndefined();
  });

  test('экран паузы — изменённое с начала шага, а не последнее сообщение', async () => {
    const { run, chat } = await ready(steps);
    // Оба сообщения — до шага: сменилось только меню, а новее — неизменный хвост.
    const menu = chat.to('anna', 'Старое', [['Нет']]);
    chat.to('anna', 'хвост');
    chat.onSend = () => chat.edit(menu, { text: 'Меню', rows: [['Хлеб']] });
    chat.onPress = () =>
      chat.edit(menu, { text: 'Хлеб', rows: [['Назначить']] });
    await run.next('one');
    await run.next('one');

    expect(run.spot()).toMatchObject({
      screen: 'Хлеб',
      buttons: ['Назначить'],
    });
  });

  test('замечание на паузе — действие пути и экран паузы; путь ушёл — взятое место прежнее', async () => {
    const { run } = await walking();
    await run.next('one');
    await run.next('one');

    const place = run.mark(run.noteStep());
    await run.next('one');
    const kept = run.note('тут длинно', place);
    const later = run.note('после');

    expect(kept).toEqual({
      step: 1,
      label: run.label(1),
      who: 'anna',
      after: 'Хлеб',
      screen: 'Хлеб',
      buttons: ['Назначить'],
      comment: 'тут длинно',
    });
    expect(later).not.toHaveProperty('after');
    expect(later?.screen).toBe('Кому?');
  });

  test('место — шаг и номер действия; пока действие последнее — экран на момент сохранения', async () => {
    const { run, chat } = await ready(steps);
    chat.onSend = () => {};
    await run.next('one');

    const place = run.mark(1);
    chat.to('anna', 'Меню пришло', [['Хлеб']]);

    expect(place).toEqual({ step: 1, done: 1 });
    expect(run.note('долго', place)).toMatchObject({
      after: '/start',
      screen: 'Меню пришло',
      buttons: ['Хлеб'],
    });
  });

  test('путь прошли целиком — замечание остаётся у своего действия и экрана', async () => {
    const { run } = await walking();
    await run.next('one');
    const place = run.mark(1);

    await run.next('all');

    expect(run.note('меню', place)).toMatchObject({
      after: '/start',
      screen: 'Меню',
      buttons: ['Хлеб'],
    });
  });

  test('экран запоминается перед нажатием: что сменилось на паузе — в замечании', async () => {
    const { run, chat } = await walking();
    await run.next('one');
    const place = run.mark(1);
    chat.to('anna', 'Поздний ответ', [['Хлеб']]);

    await run.next('one');

    expect(run.note('поздно', place)?.screen).toBe('Поздний ответ');
  });

  test('«Повторить» с паузы: замечание к прежнему действию — с прежним экраном', async () => {
    const { run, chat } = await walking();
    await run.next('one');
    await run.next('one');
    const place = run.mark(1);
    chat.onSend = () => chat.to('anna', 'Меню заново', [['Хлеб']]);

    await run.repeat('one');

    expect(run.note('до повтора', place)).toMatchObject({
      after: 'Хлеб',
      screen: 'Хлеб',
    });
  });

  test('нажатие сорвалось — место прежнее, экран тот, на котором встали', async () => {
    const { run, chat } = await walking();
    await run.next('one');
    const place = run.mark(1);
    chat.to('anna', 'Настройки', [['Назад']]);
    await run.next('one');
    chat.to('anna', 'Потом', [['Назад']]);

    expect(run.note('не туда', place)).toMatchObject({
      after: '/start',
      screen: 'Настройки',
    });
  });

  test('жать не в чем — экран действия запомнен и без попытки нажатия', async () => {
    const { run, chat } = await ready(steps);
    chat.onSend = () => chat.to('anna', 'Пусто');
    await run.next('one');
    const place = run.mark(1);

    await run.next('one');
    chat.to('anna', 'Потом');

    expect(run.note('пусто', place)?.screen).toBe('Пусто');
  });

  test('шаг без пути, ждущий человека: экран замечания — последнее сообщение, а не изменённое', async () => {
    const { run, chat } = await ready([
      { who: 'anna', say: 'x', manual: 'с телефона' },
    ]);
    const old = chat.to('anna', 'Старое');
    chat.to('anna', 'Последнее');
    await run.next();
    chat.edit(old, { text: 'Исправлено' });

    expect(run.note('ок')?.screen).toBe('Последнее');
  });

  test('отпечаток паузы: без пометки во вкладку не пишет; до шага 0 с пометкой не бросает', async () => {
    const first = await walking();
    await first.run.next('one');
    let writes = 0;
    const write = first.store.write.bind(first.store);
    first.store.write = (key, value) => {
      writes += 1;
      write(key, value);
    };

    first.run.peek();

    expect(writes).toBe(0);
    first.store.write(
      KEY,
      JSON.stringify({
        at: 0,
        acted: 1,
        path: { done: 1, stalled: true },
        steps: [],
        notes: [],
      }),
    );
    const second = again(first, steps);
    expect(second.peek()).toBeString();
    expect(second.paused()).toEqual({ done: 1, stalled: true });
  });

  test('у шага без пути место — только шаг: запись на момент сохранения', async () => {
    const { run, chat } = await ready([{ who: 'anna', say: 'x' }]);
    chat.onSend = () => chat.to('anna', 'ответ');

    const place = run.mark(1);
    await run.next('one');

    expect(place).toEqual({ step: 1 });
    expect(run.note('ок', place)?.screen).toBe('ответ');
  });

  test('другой чат посреди «весь шаг» — путь цел, «Дальше» продолжает', async () => {
    const { run, chat } = await walking();
    chat.onPress = (_id, label) => {
      if (label === 'Хлеб') chat.room = 'Группа';
      else chat.to('anna', 'Кому?', [['Отмена']]);
    };

    const failed = await run.next('all');

    expect(failed?.trace).toEqual({ done: 2 });
    expect(failed).toMatchObject({
      status: 'failed',
      reason: 'Открыт другой чат.',
      error:
        'открыт чат «Группа», а прогон — в чате «Учебный бот»: вернись в него, действие не выполнено',
    });
    expect(run.paused()).toEqual({ done: 2 });

    chat.room = 'Учебный бот';
    chat.to('anna', 'Хлеб', [['Назначить']]);
    const passed = await run.next('all');

    expect(passed).toMatchObject({ status: 'done', trace: { done: 3 } });
    expect(labels(chat)).toEqual(['Хлеб', 'Назначить']);
  });

  test('«Повторить» в другом чате место в пути не стирает', async () => {
    const { run, chat, store } = await walking();
    await run.next('one');
    chat.room = 'Группа';

    const record = await run.repeat('one');

    expect(record?.reason).toBe('Открыт другой чат.');
    expect(run.paused()).toEqual({ done: 1 });
    expect(saved(store)).toMatchObject({ acted: 1, path: { done: 1 } });
    expect(chat.sent).toEqual(['/persona anna', '/start']);
  });

  test('поздний ответ на паузе снимает «экран не сменился» и меняет отпечаток паузы', async () => {
    const { run, chat, store } = await ready(steps);
    chat.onSend = () => {};
    expect(run.peek()).toBeUndefined();
    await run.next('one');
    const silent = run.peek();

    expect(run.peek()).toBe(silent as string);
    chat.to('anna', 'Меню', [['Хлеб']]);

    expect(run.peek()).not.toBe(silent);
    expect(run.paused()).toEqual({ done: 1 });
    expect(JSON.parse(store.read(KEY) ?? '{}').path).toEqual({ done: 1 });
  });

  test('нажатие человека на паузе меняет отпечаток', async () => {
    const { run, chat } = await walking();
    await run.next('one');
    const before = run.peek();

    chat.to('anna', 'Настройки', [['Назад']]);

    expect(run.peek()).not.toBe(before);
  });

  test('после перезагрузки «экран не сменился» уходит только на новое в чате', async () => {
    const first = await ready(steps);
    first.chat.onSend = () => {};
    first.chat.to('anna', 'Старое', [['Нет']]);
    await first.run.next('one');
    const second = again(first, steps);
    await second.ping();

    second.peek();
    expect(second.paused()).toEqual({ done: 1, stalled: true });
    first.chat.to('anna', 'Меню', [['Хлеб']]);
    second.peek();

    expect(second.paused()).toEqual({ done: 1 });
  });

  test('ответ считается от действия, а не от начала шага: второе без ответа — stalled через 4 с', async () => {
    const { run, chat, clock } = await walking();
    chat.onPress = () => {};
    await run.next('one');
    const start = clock.now();

    await run.next('one');

    expect(clock.now() - start).toBeGreaterThanOrEqual(4000);
    expect(run.paused()).toEqual({ done: 2, stalled: true });
  });

  test('замечание до «Бот отвечает?» не стирает место пути: вторая перезагрузка — на паузе', async () => {
    const first = await walking();
    await first.run.next('one');
    const second = again(first, steps);

    second.note('до проверки');
    const third = again(first, steps);

    expect(third.paused()).toEqual({ done: 1 });
  });

  test('замечание на паузе без взятого места — живой экран и действие; до шага 0 — тоже', async () => {
    const first = await walking();
    await first.run.next('one');

    const note = first.run.note('меню');
    const second = again(first, steps);

    expect(note).toMatchObject({ after: '/start', screen: 'Меню' });
    expect([second.noteStep(), second.spot().after]).toEqual([1, '/start']);
  });

  test('снятый посреди ожидания паузы прогон во вкладку не пишет', async () => {
    const { run, chat, store, clock } = await walking();
    let kept: string | null = null;
    chat.onSend = () => {
      clock.later(1000, () => {
        kept = store.read(KEY);
        run.stop();
      });
    };

    expect(await run.next('one')).toBeUndefined();

    expect(kept).not.toBeNull();
    expect(store.read(KEY)).toBe(kept);
  });
});

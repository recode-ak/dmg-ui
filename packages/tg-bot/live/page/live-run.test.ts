import { describe, expect, test } from 'bun:test';
import type { ChatCase, ChatStep } from '../../testing/case/chat-case.types';
import { LiveRun } from './live-run';
import {
  LiveClock,
  LiveFakeChat,
  LiveMemoryStore,
  liveConfig,
} from './live-run.fixture';
import type { LiveNote, LiveReport, LiveStepRecord } from './live-run.types';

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
    expect(run.label(1)).toBe('Анна: пишет «/start»');
  });

  test('бот молчит 4 с — шаг 0 не прошёл, «Дальше» выключена', async () => {
    const { run, chat, clock } = setup([{ who: 'anna', say: '/start' }]);
    chat.silent = true;

    const record = await run.ping();

    expect(record.status).toBe('failed');
    expect(record.error).toBe('бот не ответил на /persona за 4 с');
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
      'Анна: пишет «/start» (вручную: со второго телефона)',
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
    expect(run.label(1)).toBe('часы +2d');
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

    expect((await run.next())?.error).toStartWith(error);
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
      label: 'Анна: пишет «/start»',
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

    expect(record?.error).toContain('не найдено: лента чата');
  });
});

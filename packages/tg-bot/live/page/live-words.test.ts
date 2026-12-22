import { describe, expect, test } from 'bun:test';
import type { ChatStep } from '../../testing/case/chat-case.types';
import { ChatStepLabel } from '../../testing/case/chat-step-label';
import type { LiveProgress, LiveStepRecord } from './live-run.types';
import { LiveWords } from './live-words';

// Слова панели (R-84): ожидаемые тексты — из образца панели.

const NAMES: Readonly<Record<string, string>> = { dev: 'Алексей' };
const person = (key: string) => NAMES[key];

const path: ChatStep = {
  who: 'dev',
  path: [
    '/start',
    'Школа',
    'Потоки',
    'JS Core — Поток 2',
    'Студенты',
    'Показать выбывших',
  ],
  expectBtn: 'Скрыть выбывших',
};
const say: ChatStep = { who: 'dev', say: 'late1' };
const clock: ChatStep = { clock: '+2d' };

const record = (more: Partial<LiveStepRecord> = {}): LiveStepRecord => ({
  n: 1,
  label: 'шаг',
  status: 'done',
  screen: '',
  buttons: [],
  ...more,
});

const all: ChatStep = {
  who: 'dev',
  press: 'Да',
  expect: 'а',
  until: 'б',
  expectBtn: 'в',
  toast: 'г',
  absent: 'д',
  absentBtn: 'е',
};
const TEXTS = [
  'текст «а»',
  'текст «б» — может идти до 30 секунд',
  'кнопка «в»',
  'всплывающий ответ «г»',
  'текста «д» нет',
  'кнопки «е» нет',
];

describe('LiveWords — ожидания', () => {
  test('впереди — шесть видов по порядку, не проверены', () => {
    expect(LiveWords.expectations(all, undefined, person)).toEqual({
      heading: 'Ждём:',
      lines: TEXTS.map((text) => ({ mark: 'wait', text })),
    });
  });

  test('пройден — «Ждали», знаки по checks', () => {
    const checks = [
      { kind: 'expect', text: 'а', ok: true },
      { kind: 'absentBtn', text: 'е', ok: true },
    ] as const;

    expect(LiveWords.expectations(all, record({ checks }), person)).toEqual({
      heading: 'Ждали:',
      lines: [
        { mark: 'ok', text: 'текст «а»' },
        { mark: 'ok', text: 'кнопки «е» нет' },
      ],
    });
  });

  test('неудача сверки — «Ждём», сошедшееся ✓, несошедшееся ✗', () => {
    const checks = [
      { kind: 'until', text: 'б', ok: true },
      { kind: 'toast', text: 'г', ok: false },
      { kind: 'absent', text: 'д', ok: false },
    ] as const;

    expect(
      LiveWords.expectations(all, record({ status: 'failed', checks }), person),
    ).toEqual({
      heading: 'Ждём:',
      lines: [
        { mark: 'ok', text: 'текст «б» — может идти до 30 секунд' },
        { mark: 'bad', text: 'всплывающий ответ «г»' },
        { mark: 'bad', text: 'текста «д» нет' },
      ],
    });
  });

  test('до сверки не дошло — «Не проверено», всё ○', () => {
    expect(
      LiveWords.expectations(path, record({ status: 'failed' }), person),
    ).toEqual({
      heading: 'Не проверено — ждём в конце пути:',
      lines: [{ mark: 'wait', text: 'кнопка «Скрыть выбывших»' }],
    });
  });

  test('старая запись пройденного без checks — всё сошлось', () => {
    expect(LiveWords.expectations(path, record(), person)).toEqual({
      heading: 'Ждали в конце пути:',
      lines: [{ mark: 'ok', text: 'кнопка «Скрыть выбывших»' }],
    });
  });

  test.each<[string, ChatStep, string]>([
    [
      'to — имя чата, даже у пути',
      { who: 'x', path: ['/start', 'a'], to: 'dev', expect: 'а' },
      'Ждём в чате «Алексей»:',
    ],
    [
      'to без имени — ключ',
      { who: 'dev', say: 'a', to: 'gleb', expect: 'а' },
      'Ждём в чате «gleb»:',
    ],
    ['путь', path, 'Ждём в конце пути:'],
    ['прочее', { who: 'dev', say: 'a', expect: 'а' }, 'Ждём:'],
  ])('где: %s', (_name, step, heading) => {
    expect(LiveWords.expectations(step, undefined, person).heading).toBe(
      heading,
    );
  });

  test('ожиданий нет — впереди и пройден; часы', () => {
    const words = (step: ChatStep, r?: LiveStepRecord) =>
      LiveWords.expectations(step, r, person);

    expect(words(say)).toEqual({
      heading:
        'Ждём: любой ответ бота. Чего именно, кейс не говорит — верно ли, решаешь ты.',
      lines: [],
    });
    expect(words({ who: 'x', say: 'a', to: 'dev' }).heading).toBe(
      'Ждём в чате «Алексей»: любой ответ бота. Чего именно, кейс не говорит — верно ли, решаешь ты.',
    );
    expect(words(say, record())).toEqual({
      heading: 'Бот ответил. Чего ждать, кейс не говорит — сверь экран сам.',
      lines: [],
    });
    expect(words(clock)).toEqual({
      heading: 'Ждём: бот подтвердит, что часы сдвинуты.',
      lines: [],
    });
  });
});

describe('LiveWords — засчитанный шаг', () => {
  const accepted = (more: Partial<LiveStepRecord> = {}) =>
    record({ status: 'accepted', ...more });

  test('сверка была — «Ждали», несошедшееся ○, а не ✗', () => {
    const checks = [
      { kind: 'expect', text: 'а', ok: true },
      { kind: 'toast', text: 'г', ok: false },
    ] as const;

    expect(LiveWords.expectations(all, accepted({ checks }), person)).toEqual({
      heading: 'Ждали:',
      lines: [
        { mark: 'ok', text: 'текст «а»' },
        { mark: 'wait', text: 'всплывающий ответ «г»' },
      ],
    });
  });

  test('сверки не было — «Не проверено — ждали», всё ○', () => {
    expect(LiveWords.expectations(path, accepted(), person)).toEqual({
      heading: 'Не проверено — ждали в конце пути:',
      lines: [{ mark: 'wait', text: 'кнопка «Скрыть выбывших»' }],
    });
  });

  test('ожиданий нет — «Ждали»', () => {
    expect(LiveWords.expectations(say, accepted(), person).heading).toBe(
      'Ждали: любой ответ бота. Чего именно, кейс не говорит — верно ли, решаешь ты.',
    );
    expect(LiveWords.expectations(clock, accepted(), person).heading).toBe(
      'Ждали: бот подтвердит, что часы сдвинуты.',
    );
  });
});

describe('LiveWords — пришло, путь, неудача', () => {
  test.each<[string, Partial<LiveStepRecord>, string | undefined]>([
    ['text', { came: { text: 'Меню', by: 'text' } }, 'Пришло: «Меню»'],
    [
      'button',
      { came: { text: 'Меню', by: 'button' } },
      'Пришло: «Меню» с этой кнопкой',
    ],
    [
      'toast',
      { came: { text: 'Нельзя', by: 'toast' } },
      'Пришло: всплывающий ответ «Нельзя»',
    ],
    ['без came — screen', { screen: 'Экран' }, 'Пришло: «Экран»'],
    ['пусто', {}, undefined],
  ])('пришло: %s', (_name, more, words) => {
    expect(LiveWords.came(record(more))).toBe(words as string);
  });

  test('цитата — первая непустая строка; 60 знаков целиком, 61 — с «…»', () => {
    const sixty = 'я'.repeat(60);

    expect(LiveWords.quote('\n  \nПервая\nВторая')).toBe('«Первая»');
    expect(LiveWords.quote(sixty)).toBe(`«${sixty}»`);
    expect(LiveWords.quote(`${sixty}ю`)).toBe(`«${sixty}…»`);
    expect(LiveWords.quote(`${'я'.repeat(59)}👍ю`)).toBe(
      `«${'я'.repeat(59)}👍…»`,
    );
  });

  test.each([
    [1, '1 нажатие'],
    [2, '2 нажатия'],
    [5, '5 нажатий'],
    [11, '11 нажатий'],
    [21, '21 нажатие'],
  ])('счёт %d', (n, words) => {
    expect(LiveWords.presses(n)).toBe(words);
  });

  test('путь пройден — только у path', () => {
    expect(LiveWords.pathPassed(path)).toBe('Путь пройден: /start и 5 нажатий');
    expect(LiveWords.pathPassed(say)).toBeUndefined();
  });

  test.each<[string, Partial<LiveStepRecord>, string[]]>([
    [
      'причина и экран',
      { reason: 'Кнопки нет.', error: 'длинно', screen: 'Потоки\nещё' },
      ['Кнопки нет.', 'На экране: «Потоки»'],
    ],
    [
      'неудача сверки — только экран',
      {
        error: 'нет «а»',
        checks: [{ kind: 'expect', text: 'а', ok: false }],
        screen: 'Потоки',
      },
      ['На экране: «Потоки»'],
    ],
    ['старая запись — error', { error: 'нет «а»' }, ['нет «а»']],
  ])('неудача: %s', (_name, more, lines) => {
    expect(LiveWords.failure(record({ status: 'failed', ...more }))).toEqual(
      lines,
    );
  });

  test('подозрение — по последнему нажатому; без stalled его нет', () => {
    expect(
      LiveWords.suspicion(path, record({ trace: { done: 4, stalled: true } })),
    ).toBe('После «JS Core — Поток 2» экран не сменился.');
    expect(
      LiveWords.suspicion(path, record({ trace: { done: 4 } })),
    ).toBeUndefined();
    expect(LiveWords.suspicion(path, record())).toBeUndefined();
  });
});

describe('LiveWords — короткая подпись', () => {
  test('путь — «идёт до»; стрелка в кнопке не режет', () => {
    const step: ChatStep = {
      who: 'dev',
      path: ['/start', 'Далее → всё', 'Вперёд →'],
    };

    expect(LiveWords.short(step, ChatStepLabel.of(step, 'Алексей'))).toBe(
      'Алексей идёт до «Вперёд →»',
    );
  });

  test('пометка manual сохраняется', () => {
    const step: ChatStep = {
      who: 'dev',
      path: ['/start', 'Школа'],
      manual: 'с телефона',
    };

    expect(LiveWords.short(step, ChatStepLabel.of(step, 'Алексей'))).toBe(
      'Алексей идёт до «Школа» (вручную: с телефона)',
    );
  });

  test('не путь и чужая подпись — как есть', () => {
    expect(LiveWords.short(say, 'Алексей пишет «late1»')).toBe(
      'Алексей пишет «late1»',
    );
    expect(LiveWords.short(path, 'шаг 4')).toBe('шаг 4');
  });
});

describe('LiveWords — статус', () => {
  test('впереди: путь, прочее, после пройденного', () => {
    expect(LiveWords.ahead(path, 20, 29, true)).toBe(
      'Впереди шаг 20 из 29: /start и 5 нажатий.',
    );
    expect(LiveWords.ahead(say, 21, 29, false)).toBe('Впереди шаг 21 из 29.');
    expect(LiveWords.ahead(say, 21, 29, true)).toBe(
      'Шаг 20 прошёл. Впереди шаг 21 из 29.',
    );
  });

  const tail = 'Кнопки включатся, когда шаг закончится.';
  test.each<[string, ChatStep, LiveProgress | undefined, string]>([
    ['вход', path, { phase: 'act', done: 0 }, ': пишу /start'],
    ['нажатие', path, { phase: 'act', done: 3 }, ': нажатие 3 из 5'],
    ['нажато всё', path, { phase: 'act', done: 6 }, ': жду ответа'],
    ['сверка', path, { phase: 'check', done: 6 }, ': жду ответа'],
    ['сверка не пути', say, { phase: 'check', done: 1 }, ': жду ответа'],
    ['персона', path, { phase: 'persona', done: 0 }, ''],
    ['действие не пути', say, { phase: 'act', done: 0 }, ''],
    ['ход неизвестен', path, undefined, ''],
  ])('идёт: %s', (_name, step, progress, middle) => {
    expect(LiveWords.running(step, 20, 29, progress)).toBe(
      `Делаю шаг 20 из 29${middle}. ${tail}`,
    );
  });

  test('не сошёлся: путь и прочее', () => {
    expect(LiveWords.failed(path, 20)).toBe(
      'Шаг 20 не сошёлся. «Повторить действие» — путь заново с /start, «Засчитать» — если на экране всё верно.',
    );
    expect(LiveWords.failed(say, 20)).toBe(
      'Шаг 20 не сошёлся. «Повторить действие» — сделать заново, «Засчитать» — если на экране всё верно.',
    );
  });

  test('пишется замечание', () => {
    expect(LiveWords.writing(20, 21)).toBe(
      'Пишешь замечание к шагу 20. Шаг 21 подождёт: «Дальше» — мышью или после Esc.',
    );
  });
});

describe('LiveWords — слова не говорят о несделанном', () => {
  const torn = record({ trace: { done: 2 } });

  test('путь прерван и сошёлся сверкой — названо, докуда дошли', () => {
    expect(LiveWords.pathPassed(path, torn)).toBe(
      'Панель дошла до «Школа», дальше только сверила экран.',
    );
    expect(LiveWords.expectations(path, torn, person).heading).toBe('Ждали:');
  });

  test('путь пройден целиком — прежние слова', () => {
    const whole = record({ trace: { done: 6 } });

    expect(LiveWords.pathPassed(path, whole)).toBe(
      'Путь пройден: /start и 5 нажатий',
    );
    expect(LiveWords.expectations(path, whole, person).heading).toBe(
      'Ждали в конце пути:',
    );
  });

  test('бот промолчал: ожиданий нет — так и сказано; «На экране» вместо «Пришло»', () => {
    const silent = record({ silent: true, screen: 'Старый экран' });

    expect(LiveWords.expectations(say, silent, person).heading).toBe(
      'Нового ответа бота панель не увидела — сверь экран сам.',
    );
    expect(
      LiveWords.expectations({ ...say, to: 'dev' }, silent, person).heading,
    ).toBe(
      'Нового ответа бота в чате «Алексей» панель не увидела — сверь экран сам.',
    );
    expect(LiveWords.came(silent)).toBe('На экране: «Старый экран»');
    expect(
      LiveWords.came({ ...silent, came: { text: 'Меню', by: 'text' } }),
    ).toBe('На экране: «Старый экран»');
    expect(LiveWords.came(record({ silent: true }))).toBeUndefined();
  });

  test('действие не сделано — выключенная кнопка не называется', () => {
    expect(LiveWords.failed(say, 20, false)).toBe(
      'Шаг 20 не сошёлся. «Дальше» — сделать заново, «Засчитать» — если на экране всё верно.',
    );
    expect(LiveWords.failed(path, 20, false)).toBe(
      'Шаг 20 не сошёлся. «Дальше» — путь заново с /start, «Засчитать» — если на экране всё верно.',
    );
  });

  test('ручной шаг не сошёлся — сверить ещё раз или сделать вручную заново', () => {
    expect(LiveWords.failed({ ...say, manual: 'с телефона' }, 3, true)).toBe(
      'Шаг 3 не сошёлся. «Дальше» — сверить ещё раз, «Повторить действие» — сделать вручную заново, «Засчитать» — если на экране всё верно.',
    );
  });

  test('после шага 0 — без «Шаг 0 прошёл»', () => {
    expect(LiveWords.ahead(say, 1, 29, true)).toBe('Впереди шаг 1 из 29.');
  });
});

describe('LiveWords — путь по одному действию и место замечания', () => {
  const steps = path.path as readonly string[];

  test('указатель: вход пишут, дальше жмут', () => {
    expect(LiveWords.action(steps, 0)).toBe('напишет /start');
    expect(LiveWords.action(steps, 2)).toBe('нажмёт «Потоки»');
    expect(LiveWords.action(['Хлеб', 'Да'], 0)).toBe('напишет «Хлеб»');
  });

  test.each<[number, readonly string[], string]>([
    [1, steps, 'сделано /start'],
    [3, steps, 'сделано /start и 2 из 5 нажатий'],
    [2, ['/start', 'Да', 'Нет'], 'сделано /start и 1 из 2 нажатий'],
    [2, ['/start', 'Да'], 'сделано /start и 1 из 1 нажатия'],
  ])('статус паузы после %i действий', (done, list, words) => {
    expect(LiveWords.paused(list, 20, 29, done)).toBe(
      `Пауза в шаге 20 из 29: ${words}. Посмотри экран.`,
    );
  });

  test('после перезагрузки и после неудачи с целым путём', () => {
    expect(LiveWords.reloaded(steps, 3)).toBe(
      'Вкладка перезагружена. Нажми «Бот отвечает?»: путь продолжится после «Потоки».',
    );
    expect(LiveWords.unanswered(steps, 3)).toBe(
      'Бот не ответил. Нажми «Бот отвечает?» ещё раз: путь продолжится после «Потоки».',
    );
    expect(LiveWords.broken(steps, 20, 3)).toBe(
      'Шаг 20 не сошёлся. «Дальше» — продолжить путь после «Потоки», «Повторить действие» — путь заново с /start.',
    );
  });

  test('место замечания: шаг, а на паузе — и действие', () => {
    expect([LiveWords.place(20), LiveWords.place(20, 'Потоки')]).toEqual([
      'шаг 20',
      'шаг 20, после «Потоки»',
    ]);
    expect(LiveWords.toward(20, 'Потоки')).toBe('шагу 20, после «Потоки»');
    expect(LiveWords.writing(20, 20, 'Потоки')).toBe(
      'Пишешь замечание к шагу 20, после «Потоки». Шаг 20 подождёт: «Дальше» — мышью или после Esc.',
    );
  });

  test('подозрение на паузе — по ходу пути без записи шага', () => {
    expect(
      LiveWords.suspicion(path, { trace: { done: 2, stalled: true } }),
    ).toBe('После «Школа» экран не сменился.');
  });
});

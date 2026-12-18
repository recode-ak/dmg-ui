import { describe, expect, test } from 'bun:test';
import type { ChatCase, ChatStep } from './chat-case.types';
import { ChatCaseSchema } from './chat-case-schema';

// Схема языка кейса: кейс — данные; функция, лишнее поле, значение не по
// схеме, неверное сочетание полей шага — отказ до прогона, текстом с номером
// шага и полем.

/** Образец формы: поручение, нажатие в уведомлении, часы, путь и ручной шаг. */
const sample: ChatCase = {
  title: 'Поручение задачи',
  version: 1,
  steps: [
    { who: 'anna', say: '/start' },
    { who: 'anna', say: 'Хлеб', expectBtn: 'Хлеб' },
    { who: 'anna', press: 'Хлеб' },
    { who: 'anna', press: 'Назначить' },
    { who: 'anna', say: 'uuid', to: 'boris', expectBtn: ['Выполнить'] },
    { who: 'boris', pressIn: ['Хлеб', 'Выполнить'], toast: 'выполнена' },
    { clock: '+2d' },
    { clock: '+90m', to: 'anna', expect: 'Напоминание', absent: 'Хлеб' },
    {
      who: 'boris',
      path: ['/assigned', 'Карточка исполнителя'],
      manual: 'со своего телефона',
      until: 'Карточка',
      absentBtn: 'Удалить',
    },
  ],
};

/** Кейс из одного шага. */
const one = (step: unknown) => ({ title: 'к', version: 1, steps: [step] });

describe('схема кейса', () => {
  test('образец формы — принят как есть', () => {
    expect(ChatCaseSchema.parse(sample)).toEqual(sample);
  });

  const refusals: readonly [string, unknown, string][] = [
    ['не объект', 5, 'ChatCase: кейс: ждём объект кейса'],
    [
      'лишнее поле кейса',
      { ...sample, author: 'я' },
      'ChatCase: author: лишнее поле',
    ],
    [
      'пустой title',
      { ...sample, title: '' },
      'ChatCase: title: пустая строка',
    ],
    [
      'version не целое',
      { ...sample, version: 1.5 },
      'ChatCase: version: ждём целое ≥ 1',
    ],
    [
      'version 0',
      { ...sample, version: 0 },
      'ChatCase: version: ждём целое ≥ 1',
    ],
    [
      'steps пуст',
      { ...sample, steps: [] },
      'ChatCase: steps: пустой список шагов',
    ],
    ['шаг не объект', one('say'), 'ChatCase: шаг 1: ждём объект шага'],
    [
      'функция в значении',
      one({ who: 'anna', say: () => 'x' }),
      'ChatCase: шаг 1, say: ждём строку',
    ],
    ['функция шагом', one(() => ({})), 'ChatCase: шаг 1: ждём объект шага'],
    [
      'лишнее поле шага',
      one({ who: 'anna', sya: 'x' }),
      'ChatCase: шаг 1, sya: лишнее поле',
    ],
    [
      'пустой фрагмент',
      one({ who: 'anna', say: 'x', expect: '' }),
      'ChatCase: шаг 1, expect: пустая строка',
    ],
    [
      'пустой список фрагментов',
      one({ who: 'anna', say: 'x', expect: [] }),
      'ChatCase: шаг 1, expect: пустой список',
    ],
    [
      'фрагмент — число',
      one({ who: 'anna', say: 'x', absentBtn: 5 }),
      'ChatCase: шаг 1, absentBtn: ждём строку или список строк',
    ],
    [
      'pressIn без подписи',
      one({ who: 'anna', pressIn: ['Хлеб'] }),
      'ChatCase: шаг 1, pressIn.1: ждём строку',
    ],
    [
      'path из одного входа',
      one({ who: 'anna', path: ['/start'] }),
      'ChatCase: шаг 1, path: вход и хотя бы одно нажатие',
    ],
    [
      'шаг без действия',
      one({ who: 'anna', expect: 'x' }),
      'ChatCase: шаг 1: ровно одно действие — say, press, pressIn, path или clock',
    ],
    [
      'два действия',
      one({ who: 'anna', say: 'x', press: 'y' }),
      'ChatCase: шаг 1: ровно одно действие — say, press, pressIn, path или clock',
    ],
    [
      'действие человека без who',
      one({ say: 'x' }),
      'ChatCase: шаг 1: у действия человека нет who',
    ],
    [
      'часы с who',
      one({ clock: '+2d', who: 'anna' }),
      'ChatCase: шаг 1: у шага часов нет who, manual и toast',
    ],
    [
      'часы с manual',
      one({ clock: '+2d', manual: 'руками' }),
      'ChatCase: шаг 1: у шага часов нет who, manual и toast',
    ],
    [
      'toast у say',
      one({ who: 'anna', say: 'x', toast: 'y' }),
      'ChatCase: шаг 1: toast — только у нажатия: press, pressIn, path',
    ],
    [
      'absent без положительного ожидания',
      one({ who: 'anna', say: 'x', absent: 'y' }),
      'ChatCase: шаг 1: правило пары: absent и absentBtn — только с expect, expectBtn, until или toast того же шага',
    ],
    [
      'absentBtn без положительного ожидания — и у часов с to',
      one({ clock: '+2d', to: 'anna', absentBtn: 'y' }),
      'ChatCase: шаг 1: правило пары: absent и absentBtn — только с expect, expectBtn, until или toast того же шага',
    ],
    [
      'ожидание у часов без to',
      one({ clock: '+2d', expect: 'x' }),
      'ChatCase: шаг 1: у шага часов ожидания — только с to',
    ],
    [
      'часы с toast',
      one({ clock: '+2d', toast: 'да' }),
      'ChatCase: шаг 1: у шага часов нет who, manual и toast',
    ],
    ...(['absent', 'expectBtn', 'absentBtn', 'until'] as const).map(
      (check): [string, unknown, string] => [
        `${check} у часов без to`,
        one({ clock: '+2d', [check]: 'x' }),
        'ChatCase: шаг 1: у шага часов ожидания — только с to',
      ],
    ),
    [
      'pressIn — не пара',
      one({ who: 'anna', pressIn: 'Хлеб' }),
      'ChatCase: шаг 1, pressIn: ждём [текст, подпись]',
    ],
    [
      'path — не список',
      one({ who: 'anna', path: '/start' }),
      'ChatCase: шаг 1, path: ждём список',
    ],
    [
      'version — строка',
      { ...sample, version: '1' },
      'ChatCase: version: ждём целое ≥ 1',
    ],
    [
      'steps — не список',
      { ...sample, steps: { who: 'anna', say: 'x' } },
      'ChatCase: steps: ждём список шагов',
    ],
    [
      'часы назад',
      one({ clock: '-1d' }),
      'ChatCase: шаг 1, clock: сдвиг часов — только вперёд: +<n><m|h|d>',
    ],
    [
      'часы на ноль',
      one({ clock: '+0d' }),
      'ChatCase: шаг 1, clock: сдвиг часов — только вперёд: +<n><m|h|d>',
    ],
    [
      'часы без знака',
      one({ clock: '2d' }),
      'ChatCase: шаг 1, clock: сдвиг часов — только вперёд: +<n><m|h|d>',
    ],
    [
      'часы в неделях',
      one({ clock: '+2w' }),
      'ChatCase: шаг 1, clock: сдвиг часов — только вперёд: +<n><m|h|d>',
    ],
  ];

  for (const [name, value, refusal] of refusals) {
    test(`${name} — отказ «${refusal}»`, () => {
      expect(() => ChatCaseSchema.parse(value)).toThrow(refusal);
    });
  }

  test('toast у press и у path — принят: ответ на нажатие есть у любого нажатия', () => {
    const value = {
      title: 'к',
      version: 1,
      steps: [
        { who: 'anna', press: 'Хлеб', toast: 'открыта' },
        { who: 'anna', path: ['/start', 'Хлеб'], toast: 'открыта' },
      ],
    };

    expect(ChatCaseSchema.parse(value)).toEqual(value as ChatCase);
  });

  test('правило пары: якорь — expect, expectBtn, until или toast того же шага', () => {
    for (const anchor of [
      { expect: 'x' },
      { expectBtn: 'x' },
      { until: 'x' },
      { toast: 'x' },
    ]) {
      expect(() =>
        ChatCaseSchema.parse(
          one({
            who: 'anna',
            press: 'x',
            absent: 'y',
            absentBtn: 'z',
            ...anchor,
          }),
        ),
      ).not.toThrow();
    }
  });

  test('номер шага — с единицы по порядку кейса', () => {
    const value = { ...sample, steps: [...sample.steps, { who: 'anna' }] };

    expect(() => ChatCaseSchema.parse(value)).toThrow(
      `ChatCase: шаг ${sample.steps.length + 1}: ровно одно действие`,
    );
  });

  test('типы: два действия, toast у say, who у часов — ошибка tsc', () => {
    // @ts-expect-error — два действия
    const two: ChatStep = { who: 'anna', say: 'x', press: 'y' };
    // @ts-expect-error — toast у say
    const toast: ChatStep = { who: 'anna', say: 'x', toast: 'y' };
    // @ts-expect-error — who у часов
    const clock: ChatStep = { clock: '+2d', who: 'anna' };
    // @ts-expect-error — часы мимо формы
    const back: ChatStep = { clock: '-1d' };

    for (const step of [two, toast, clock, back]) {
      expect(() => ChatCaseSchema.parse(one(step))).toThrow('ChatCase: шаг 1');
    }
  });
});

import { describe, expect, test } from 'bun:test';
import { F } from 'dmg-core';
import * as v from 'valibot';
import { FieldDescription } from './field-description';
import type { FieldShape } from './field-description.types';

// Описание поля по схеме valibot: подпись, вид, обязательность, подсказка,
// пример и пределы. Слой не знает ни экрана, ни UI: выход — данные JSON.

/** Описание поля `field` под именем `name` (по умолчанию `f`). */
const shape = (entry: v.GenericSchema, name = 'f'): FieldShape =>
  new FieldDescription(name, entry).describe();

describe('FieldDescription — подпись', () => {
  test('title побеждает description', () => {
    const entry = v.pipe(v.string(), v.description('Описание'), v.title('Имя'));

    expect(shape(entry).label).toBe('Имя');
  });

  test('только description — подпись из него', () => {
    expect(shape(v.pipe(v.string(), v.description('Описание'))).label).toBe(
      'Описание',
    );
  });

  test('ни title, ни description — подпись равна имени поля', () => {
    expect(shape(v.string(), 'owner').label).toBe('owner');
  });

  test('title на обёрнутой схеме необязательного поля — подпись из него', () => {
    const entry = v.optional(v.pipe(v.string(), v.title('Внутри')));

    expect(shape(entry).label).toBe('Внутри');
  });

  test('title обёрнутой схемы раньше description самого поля', () => {
    const entry = v.pipe(
      v.optional(v.pipe(v.string(), v.title('Заголовок внутри'))),
      v.description('Описание снаружи'),
    );

    expect(shape(entry).label).toBe('Заголовок внутри');
  });

  test('description самого поля раньше description обёрнутой схемы', () => {
    const outer = v.pipe(
      v.optional(v.pipe(v.string(), v.description('Внутри'))),
      v.description('Снаружи'),
    );
    const inner = v.optional(v.pipe(v.string(), v.description('Внутри')));

    expect(shape(outer).label).toBe('Снаружи');
    expect(shape(inner).label).toBe('Внутри');
  });
});

describe('FieldDescription — обязательность', () => {
  test('обычное поле обязательное', () => {
    expect(shape(v.string()).optional).toBe(false);
  });

  test.each([
    ['optional', v.optional(v.string())],
    ['exact_optional', v.exactOptional(v.string())],
    ['nullish', v.nullish(v.string())],
  ])('%s — необязательное, вид берётся с обёрнутой схемы', (_, entry) => {
    expect(shape(entry)).toMatchObject({ optional: true, kind: 'string' });
  });

  test('optional над числом — вид number, пределы с обёрнутой схемы', () => {
    const entry = v.optional(
      v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(9)),
    );

    expect(shape(entry)).toMatchObject({
      optional: true,
      kind: 'number',
      limits: { min: 1, max: 9, integer: true },
    });
  });
});

describe('FieldDescription — вид поля', () => {
  test('строка — string', () => {
    expect(shape(v.string()).kind).toBe('string');
  });

  test('число — number', () => {
    expect(shape(v.number()).kind).toBe('number');
  });

  test('булево — boolean', () => {
    expect(shape(v.boolean()).kind).toBe('boolean');
  });

  test('picklist — choice с вариантами options', () => {
    const entry = v.picklist(['low', 'high']);

    expect(shape(entry)).toMatchObject({
      kind: 'choice',
      options: ['low', 'high'],
    });
  });

  test('picklist в pipe с подписью — choice, подпись читается', () => {
    const entry = F.picklist(['low', 'high'], 'Приоритет');

    expect(shape(entry)).toMatchObject({
      kind: 'choice',
      label: 'Приоритет',
      options: ['low', 'high'],
    });
  });

  test('enum — choice', () => {
    expect(shape(v.enum({ Low: 'low', High: 'high' })).kind).toBe('choice');
  });

  test('union литералов — choice', () => {
    const entry = v.union([v.literal('a'), v.literal('b')]);

    expect(shape(entry).kind).toBe('choice');
  });

  test('union из пустого списка — не choice, а string', () => {
    expect(shape(v.union([])).kind).toBe('string');
  });

  test.each([
    ['isoDate — формат date', v.pipe(v.string(), v.isoDate()), 'date'],
    ['F.day — формат date', F.day('Срок'), 'date'],
    [
      'isoDateTime — формат datetime',
      v.pipe(v.string(), v.isoDateTime()),
      'datetime',
    ],
    [
      'isoTimestamp — формат timestamp',
      v.pipe(v.string(), v.isoTimestamp()),
      'timestamp',
    ],
  ])('дата ISO: %s', (_, entry, format) => {
    expect(shape(entry)).toMatchObject({ kind: 'date', format });
  });

  test('необязательная дата — формат с обёрнутой схемы', () => {
    const entry = v.optional(v.pipe(v.string(), v.isoDateTime()));

    expect(shape(entry)).toMatchObject({
      kind: 'date',
      optional: true,
      format: 'datetime',
    });
  });

  test('у выбора формата нет', () => {
    expect(shape(v.picklist(['a']))).not.toHaveProperty('format');
  });

  test('у даты пределов нет', () => {
    expect(shape(v.pipe(v.string(), v.isoDate()))).not.toHaveProperty('limits');
  });

  test.each([
    ['массив объектов', v.array(v.object({ a: v.string() }))],
    ['массив чисел', v.array(v.number())],
    ['объект', v.object({ a: v.string() })],
    ['v.date()', v.date()],
  ])('неподдержанное (%s) — откат на string без броска', (_, entry) => {
    expect(() => shape(entry)).not.toThrow();
    expect(shape(entry).kind).toBe('string');
    expect(shape(entry)).not.toHaveProperty('options');
  });
});

describe('FieldDescription — множественный выбор (choices)', () => {
  test('массив picklist — вид choices с вариантами options', () => {
    expect(shape(v.array(v.picklist(['a', 'b'])))).toMatchObject({
      kind: 'choices',
      options: ['a', 'b'],
      optional: false,
    });
  });

  test('массив строк без вариантов — вид choices без options', () => {
    const described = shape(v.array(v.string()));

    expect(described.kind).toBe('choices');
    expect(described).not.toHaveProperty('options');
  });

  test('minLength и maxLength массива — limits как число вариантов', () => {
    const entry = v.pipe(
      v.array(v.picklist(['a', 'b', 'c'])),
      v.minLength(1),
      v.maxLength(3),
    );

    expect(shape(entry)).toMatchObject({
      kind: 'choices',
      limits: { minLength: 1, maxLength: 3 },
    });
  });

  test('nonEmpty массива — minLength 1', () => {
    const entry = v.pipe(v.array(v.string()), v.nonEmpty());

    expect(shape(entry).limits).toStrictEqual({ minLength: 1 });
  });

  test('без пределов — ключа limits нет', () => {
    expect(shape(v.array(v.picklist(['a'])))).not.toHaveProperty('limits');
  });

  test('под optional — необязательное, вид и варианты с обёрнутой схемы', () => {
    const entry = v.optional(
      v.pipe(v.array(v.picklist(['a', 'b'])), v.maxLength(2)),
    );

    expect(shape(entry)).toMatchObject({
      kind: 'choices',
      optional: true,
      options: ['a', 'b'],
      limits: { maxLength: 2 },
    });
  });

  test('подпись и подсказка читаются как у прочих видов', () => {
    const entry = F.meaning(
      v.pipe(v.array(v.picklist(['a', 'b'])), v.title('Дни')),
      { hint: 'Выбери дни' },
    );

    expect(shape(entry)).toMatchObject({
      label: 'Дни',
      hint: 'Выбери дни',
    });
  });
});

describe('FieldDescription — nullable (очистка в правке)', () => {
  test.each([
    ['nullish', v.nullish(v.string())],
    ['nullable под optional', v.optional(v.nullable(v.string()))],
    ['nullable под exact_optional', v.exactOptional(v.nullable(v.string()))],
  ])('%s — необязательное и nullable', (_, entry) => {
    expect(shape(entry)).toMatchObject({
      optional: true,
      nullable: true,
      kind: 'string',
    });
  });

  test('nullable без optional — поле обязательное: optional false', () => {
    expect(shape(v.nullable(v.string()))).toMatchObject({
      optional: false,
      nullable: true,
    });
  });

  test.each([
    ['optional', v.optional(v.string())],
    ['exact_optional', v.exactOptional(v.string())],
    ['обычное поле', v.string()],
  ])('%s без null — ключа nullable нет', (_, entry) => {
    expect(shape(entry)).not.toHaveProperty('nullable');
  });

  test('вид и варианты под nullable разворачиваются', () => {
    expect(shape(v.optional(v.nullable(v.picklist(['a', 'b']))))).toMatchObject(
      {
        kind: 'choice',
        options: ['a', 'b'],
        nullable: true,
      },
    );
    expect(shape(v.nullable(v.picklist(['a', 'b'])))).toMatchObject({
      kind: 'choice',
      options: ['a', 'b'],
    });
  });

  test('пределы и choices под nullable разворачиваются', () => {
    const num = v.nullish(v.pipe(v.number(), v.integer(), v.minValue(1)));
    const set = v.nullish(
      v.pipe(v.array(v.picklist(['a', 'b'])), v.maxLength(2)),
    );

    expect(shape(num)).toMatchObject({
      kind: 'number',
      limits: { min: 1, integer: true },
    });
    expect(shape(set)).toMatchObject({
      kind: 'choices',
      options: ['a', 'b'],
      limits: { maxLength: 2 },
      nullable: true,
    });
  });
});

describe('FieldDescription — пределы', () => {
  test('целое число с пределами', () => {
    const entry = v.pipe(
      v.number(),
      v.integer(),
      v.minValue(1),
      v.maxValue(99),
    );

    expect(shape(entry).limits).toStrictEqual({
      min: 1,
      max: 99,
      integer: true,
    });
  });

  test('число без целости и только с нижним пределом', () => {
    expect(shape(v.pipe(v.number(), v.minValue(0))).limits).toStrictEqual({
      min: 0,
    });
  });

  test('минимум и максимум нуль — пределы есть', () => {
    const entry = v.pipe(v.number(), v.minValue(0), v.maxValue(0));

    expect(shape(entry).limits).toStrictEqual({ min: 0, max: 0 });
  });

  test('minLength и maxLength строки', () => {
    const entry = v.pipe(v.string(), v.minLength(3), v.maxLength(10));

    expect(shape(entry).limits).toStrictEqual({ minLength: 3, maxLength: 10 });
  });

  test('length — и минимум, и максимум длины', () => {
    expect(shape(v.pipe(v.string(), v.length(5))).limits).toStrictEqual({
      minLength: 5,
      maxLength: 5,
    });
  });

  test('nonEmpty — minLength 1', () => {
    expect(shape(v.pipe(v.string(), v.nonEmpty())).limits).toStrictEqual({
      minLength: 1,
    });
  });

  test('без пределов — ключа limits нет', () => {
    expect(shape(v.string())).not.toHaveProperty('limits');
    expect(shape(v.number())).not.toHaveProperty('limits');
    expect(shape(v.boolean())).not.toHaveProperty('limits');
  });

  test('тексты ошибок pipe-действий на пределы не влияют', () => {
    const entry = v.pipe(v.number('Введи число'), v.minValue(1, 'Не меньше 1'));

    expect(shape(entry).limits).toStrictEqual({ min: 1 });
  });
});

describe('FieldDescription — подсказка и пример', () => {
  const MEANING = { label: 'Заголовок', hint: 'Совет', example: 'Хлеб' };

  test.each([
    ['F.string с смыслом', F.string('Описание', MEANING)],
    ['F.meaning на схеме', F.meaning(v.string(), MEANING)],
    ['под optional', v.optional(F.string('Описание', MEANING))],
    ['над optional', F.meaning(v.optional(v.string()), MEANING)],
    ['под nullish', v.nullish(F.string('Описание', MEANING))],
  ])('подпись, подсказка и пример — из смысла: %s', (_, entry) => {
    expect(shape(entry)).toMatchObject({
      label: 'Заголовок',
      hint: 'Совет',
      example: 'Хлеб',
    });
  });

  test('смысл главнее v.title и v.examples той же схемы', () => {
    const entry = F.meaning(
      v.pipe(v.string(), v.title('Старая'), v.examples(['старый'])),
      { label: 'Новая', example: 'новый' },
    );

    expect(shape(entry)).toMatchObject({ label: 'Новая', example: 'новый' });
  });

  test('внешние v.title и v.examples не перекрывают смысл внутреннего слоя', () => {
    const entry = v.pipe(
      F.string('Описание', { label: 'Из домена', example: 'домен' }),
      v.title('Экран'),
      v.examples(['экран']),
    );

    expect(shape(entry)).toMatchObject({
      label: 'Из домена',
      example: 'домен',
    });
  });

  test('ключ, которого в смысле нет, читается из v.title и v.examples', () => {
    const entry = F.meaning(
      v.pipe(v.string(), v.title('Своя'), v.examples(['пример'])),
      { hint: 'Только подсказка' },
    );

    expect(shape(entry)).toMatchObject({
      label: 'Своя',
      hint: 'Только подсказка',
      example: 'пример',
    });
  });

  test('чужая схема с v.metadata({ hint }) — подсказка читается', () => {
    const entry = v.pipe(v.string(), v.metadata({ hint: 'Из метаданных' }));

    expect(shape(entry).hint).toBe('Из метаданных');
  });

  test('пример — первый скаляр v.examples: строка, число, булево', () => {
    expect(
      shape(v.pipe(v.string(), v.examples(['Хлеб', 'Молоко']))).example,
    ).toBe('Хлеб');
    expect(shape(v.pipe(v.number(), v.examples([2, 3]))).example).toBe(2);
    expect(shape(v.pipe(v.boolean(), v.examples([false]))).example).toBe(false);
  });

  test('без подсказки и примера — ключей hint и example нет', () => {
    const described = shape(v.pipe(v.string(), v.title('Имя')));

    expect(described).not.toHaveProperty('hint');
    expect(described).not.toHaveProperty('example');
  });

  test('метаданные не про подсказку не создают hint', () => {
    expect(
      shape(v.pipe(v.string(), v.metadata({ other: 'x' }))),
    ).not.toHaveProperty('hint');
  });
});

describe('FieldDescription — базовые поля dmg-core', () => {
  test('F.secret: вид строки, пример не отдаётся, подсказка остаётся', () => {
    const entry = F.meaning(
      v.pipe(F.secret(v.string()), v.examples(['secret@example.org'])),
      { hint: 'Только для связи' },
    );

    const described = shape(entry);

    expect(described.kind).toBe('string');
    expect(described.secret).toBe(true);
    expect(described.hint).toBe('Только для связи');
    expect(described).not.toHaveProperty('example');
  });

  test('F.secret на обёрнутой схеме необязательного поля — secret: true', () => {
    const entry = v.optional(F.secret(v.string()));

    expect(shape(entry)).toMatchObject({ optional: true, secret: true });
  });

  test.each([
    ['nullable', v.nullable(F.secret(v.string()))],
    ['exact_optional', v.exactOptional(F.secret(v.string()))],
    ['undefinedable', v.undefinedable(F.secret(v.string()))],
    ['optional над nullable', v.optional(v.nullable(F.secret(v.string())))],
    [
      'optional над nullable над pipe с меткой',
      v.optional(v.nullable(v.pipe(F.secret(v.string()), v.nonEmpty()))),
    ],
  ])('метка под обёртками: %s — secret: true', (_, entry) => {
    expect(shape(entry).secret).toBe(true);
  });

  test.each([
    ['обычное поле', v.picklist(['a'])],
    ['F.sensitive', F.sensitive(v.string())],
    ['F.sensitive под optional', v.optional(F.sensitive(v.string()))],
  ])('%s — ключа secret нет', (_, entry) => {
    expect(shape(entry)).not.toHaveProperty('secret');
  });

  test('F.sensitive: примера нет, подсказка остаётся', () => {
    const entry = F.meaning(
      v.pipe(F.sensitive(v.string()), v.examples(['ivan@example.org'])),
      { hint: 'Только для связи' },
    );

    const described = shape(entry);

    expect(described.kind).toBe('string');
    expect(described.hint).toBe('Только для связи');
    expect(described).not.toHaveProperty('example');
  });

  test('пример из смысла у чувствительного поля не отдаётся, подсказка остаётся', () => {
    const entry = v.pipe(
      F.string('Контакт', { hint: 'Только для связи', example: 'ivan@x.org' }),
      v.metadata({ sensitive: true }),
    );

    const described = shape(entry);

    expect(described.hint).toBe('Только для связи');
    expect(described).not.toHaveProperty('example');
  });

  test('F.uuid: строка с подписью «Идентификатор …», пределов нет', () => {
    expect(shape(F.uuid('задачи'), 'taskId')).toStrictEqual({
      name: 'taskId',
      label: 'Идентификатор задачи',
      kind: 'string',
      optional: false,
    });
  });

  test('F.timestamp: целое число от нуля', () => {
    expect(shape(F.timestamp('создания'), 'at')).toStrictEqual({
      name: 'at',
      label: 'Время создания',
      kind: 'number',
      optional: false,
      limits: { min: 0, integer: true },
    });
  });

  test('F.expectedVersion: необязательное целое от нуля, подпись снаружи', () => {
    expect(shape(F.expectedVersion('задачи'), 'version')).toStrictEqual({
      name: 'version',
      label: 'Версия задачи, которую видел клиент',
      kind: 'number',
      optional: true,
      limits: { min: 0, integer: true },
    });
  });
});

describe('FieldDescription — полное описание', () => {
  test('числовое поле: все части вместе', () => {
    const entry = F.meaning(
      v.pipe(
        v.number('Введи количество'),
        v.integer(),
        v.minValue(1, 'Не меньше одного'),
        v.maxValue(99, 'Не больше 99'),
        v.description('Количество штук'),
      ),
      { label: 'Количество', hint: 'Сколько штук, от одной', example: 2 },
    );

    expect(shape(entry, 'qty')).toStrictEqual({
      name: 'qty',
      label: 'Количество',
      kind: 'number',
      optional: false,
      hint: 'Сколько штук, от одной',
      example: 2,
      limits: { min: 1, max: 99, integer: true },
    });
  });
});

describe('FieldDescription — служебное поле (F.service)', () => {
  test('описание без отличий от поля без метки, секретом не считается', () => {
    const plain = v.pipe(v.string(), v.title('Счётчик'));

    expect(shape(F.service(plain))).toEqual(shape(plain));
    expect(FieldDescription.secret(F.service(plain))).toBe(false);
  });

  test('F.service(F.secret(x)) — по-прежнему секрет', () => {
    expect(shape(F.service(F.secret(v.string()))).secret).toBe(true);
  });
});

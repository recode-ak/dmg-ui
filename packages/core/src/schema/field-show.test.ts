import { describe, expect, test } from 'bun:test';
import { F } from 'dmg-core';
import * as v from 'valibot';
import { ActionFields } from '../manifest/action-fields';
import { ActionInput } from '../screen/action-input';
import { FieldDescription } from './field-description';
import { FIELD_SHOW_KEY, FieldShow, fieldShow } from './field-show';

// Показ смысла поля в форме (D-UI-160): экран решает, что из подписи,
// подсказки и примера видно; по умолчанию пример скрыт. Смысл поля
// (`FieldDescription.describe`) не меняется — показ применяется к нему.

const MEANING = { label: 'Имя', hint: 'Как зовут', example: 'Марина' };

/** Поле формы `f` по схеме — как его видит канал. */
const field = (entry: v.GenericSchema) =>
  FieldShow.of(entry).apply(new FieldDescription('f', entry).describe());

describe('fieldShow — метка показа', () => {
  test('ключ метаданных — show, значение — заданные ключи', () => {
    expect(FIELD_SHOW_KEY).toBe('show');
    expect(
      v.getMetadata(v.pipe(v.string(), fieldShow({ example: true }))),
    ).toEqual({ [FIELD_SHOW_KEY]: { example: true } });
  });
});

describe('FieldShow — показ смысла', () => {
  test('по умолчанию подпись и подсказка видны, примера нет', () => {
    const shown = field(F.string('Имя', MEANING));

    expect(shown).toMatchObject({ label: 'Имя', hint: 'Как зовут' });
    expect(shown).not.toHaveProperty('example');
    expect(shown).not.toHaveProperty('labelHidden');
  });

  test('example: true — пример виден', () => {
    const shown = field(
      v.pipe(F.string('Имя', MEANING), fieldShow({ example: true })),
    );

    expect(shown.example).toBe('Марина');
  });

  test('hint: false — подсказки нет', () => {
    expect(
      field(v.pipe(F.string('Имя', MEANING), fieldShow({ hint: false }))),
    ).not.toHaveProperty('hint');
  });

  test('label: false — подпись остаётся данными, в вопросе скрыта', () => {
    const shown = field(
      v.pipe(F.string('Имя', MEANING), fieldShow({ label: false })),
    );

    expect(shown).toMatchObject({ label: 'Имя', labelHidden: true });
  });

  test('внешний слой побеждает по ключам, прочие ключи — от внутреннего', () => {
    const entry = v.pipe(
      v.optional(
        v.pipe(F.string('Имя', MEANING), fieldShow({ example: true })),
      ),
      fieldShow({ hint: false }),
    );

    const shown = field(entry);

    expect(shown.example).toBe('Марина');
    expect(shown).not.toHaveProperty('hint');
  });

  test('внешний слой снимает то, что включил внутренний', () => {
    const entry = v.pipe(
      v.pipe(F.string('Имя', MEANING), fieldShow({ example: true })),
      fieldShow({ example: false }),
    );

    expect(field(entry)).not.toHaveProperty('example');
  });

  test('неразбираемое значение метки — показ по умолчанию', () => {
    const entry = v.pipe(
      F.string('Имя', MEANING),
      v.metadata({ [FIELD_SHOW_KEY]: 'всё' }),
    );

    expect(field(entry)).toMatchObject({ hint: 'Как зовут' });
    expect(field(entry)).not.toHaveProperty('example');
  });
});

describe('Показ смысла в полях действия', () => {
  test('ActionInput: пример скрыт по умолчанию и виден по метке', () => {
    const fields = new ActionInput(
      v.object({
        name: F.string('Имя', MEANING),
        at: v.pipe(
          F.string('Время', { example: '05.12.2026 19:00' }),
          fieldShow({ example: true }),
        ),
      }),
    ).fields();

    expect(fields[0]).not.toHaveProperty('example');
    expect(fields[1]?.example).toBe('05.12.2026 19:00');
  });

  test('правка fields: show с fieldShow принимается и включает пример', () => {
    const uc = { input: v.object({ name: F.string('Имя', MEANING) }) };
    const schema = new ActionFields('screen', 'rename', {
      label: 'Имя',
      description: 'Переименовать',
      uc: uc as never,
      fields: [{ name: 'name', show: [fieldShow({ example: true })] }],
    }).input();

    const [shown] = new ActionInput(schema as never).fields();

    expect(shown?.example).toBe('Марина');
  });
});

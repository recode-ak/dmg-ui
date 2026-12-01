import { describe, expect, test } from 'bun:test';
import * as v from 'valibot';
import { fieldOf, formOf } from '../../testing/ui-form-bench.fixture';
import { fieldLong } from '../schema/field-long';
import { ActionInput } from '../screen/action-input';
import { InputForm } from './input-form';

// Признак длинного текста в форме (D-UI-135): `fields()[].long` и
// круг черновика `FormJson`. Метка и её чтение схемой — `schema/field-long.test.ts`.

describe('InputForm — признак длинного текста', () => {
  const card = new ActionInput(
    v.object({
      title: v.pipe(v.string(), v.title('Название')),
      about: v.optional(
        v.pipe(v.string(), v.maxLength(500), v.title('Описание'), fieldLong()),
      ),
      level: v.pipe(v.picklist(['low', 'high']), fieldLong()),
    }),
  );

  test('поле описания несёт long из схемы, у прочих ключа нет', () => {
    const form = formOf(card);

    expect(fieldOf(form, 'about')).toMatchObject({
      kind: 'string',
      long: true,
      limits: { maxLength: 500 },
    });
    expect(fieldOf(form, 'title')).not.toHaveProperty('long');
    expect(fieldOf(form, 'level')).not.toHaveProperty('long');
  });

  test('toJSON несёт long в поле черновика', () => {
    const json = formOf(card).toJSON();

    expect(json.fields.find((field) => field.name === 'about')?.long).toBe(
      true,
    );
    expect(
      json.fields.find((field) => field.name === 'title'),
    ).not.toHaveProperty('long');
  });

  test('круг через JSON: long не теряется, поля и черновик те же', () => {
    const form = formOf(card);
    form.enter('about', 'Подробности');
    const json = JSON.parse(JSON.stringify(form.toJSON()));

    const res = InputForm.fromJson(json, card);

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(fieldOf(res.value, 'about').long).toBe(true);
    expect(res.value.fields()).toEqual(form.fields());
    expect(res.value.toJSON()).toEqual(form.toJSON());
  });
});

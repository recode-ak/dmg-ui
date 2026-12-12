import { describe, expect, test } from 'bun:test';
import * as v from 'valibot';
import { formOf } from '../../testing/ui-form-bench.fixture';
import { fieldSkip } from '../schema/field-skip';
import { ActionInput } from '../screen/action-input';
import { InputForm } from './input-form';

// Подпись пропуска в форме (заявка R-8 п. 2): `field().skip` и круг
// черновика `FormJson`. Метка и её чтение схемой — `schema/field-skip.test.ts`.

describe('InputForm — подпись пропуска', () => {
  const decline = new ActionInput(
    v.object({
      reason: v.pipe(v.string(), v.title('Причина')),
      word: v.optional(
        v.pipe(
          v.string(),
          v.title('Слово организатора'),
          fieldSkip('Без слова'),
        ),
      ),
    }),
  );

  test('необязательное поле несёт skip из схемы, у прочих ключа нет', () => {
    const form = formOf(decline);

    expect(form.field('word')).toMatchObject({
      optional: true,
      skip: 'Без слова',
    });
    expect(form.field('reason')).not.toHaveProperty('skip');
  });

  test('круг через JSON: skip не теряется, поля и черновик те же', () => {
    const form = formOf(decline);
    form.enter('reason', 'Мест нет');
    const json = JSON.parse(JSON.stringify(form.toJSON()));

    const res = InputForm.fromJson(json, decline);

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.field('word').skip).toBe('Без слова');
    expect(res.value.toJSON()).toEqual(form.toJSON());
  });
});

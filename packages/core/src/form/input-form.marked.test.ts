import { describe, expect, test } from 'bun:test';
import * as v from 'valibot';
import { formOf } from '../../testing/ui-form-bench.fixture';
import { fieldMarked } from '../schema/field-marked';
import { ActionInput } from '../screen/action-input';
import { InputForm } from './input-form';

// Признак оформления в форме: `fields()[].marked`, круг черновика и значение
// для человека — видимые слова без знаков.

const place = { locale: 'ru-RU', timeZone: 'Asia/Oral' };

describe('InputForm — признак оформления', () => {
  const card = new ActionInput(
    v.object({
      title: v.pipe(v.string(), v.title('Название')),
      about: v.optional(v.pipe(v.string(), v.title('Описание'), fieldMarked())),
    }),
  );

  test('поле несёт marked из схемы, у прочих ключа нет', () => {
    const form = formOf(card);

    expect(form.field('about').marked).toBe(true);
    expect(form.field('title')).not.toHaveProperty('marked');
  });

  test('круг через JSON: marked не теряется', () => {
    const form = formOf(card);
    form.enter('about', '**а**');
    const json = JSON.parse(JSON.stringify(form.toJSON()));

    const res = InputForm.fromJson(json, card);

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.field('about').marked).toBe(true);
    expect(res.value.fields()).toEqual(form.fields());
  });

  test('значение для человека и строка итога — видимые слова', () => {
    const form = formOf(card);
    form.enter('about', '**Сайты** и [боты](https://a.kz)');
    form.enter('title', '**как есть**');

    expect(form.valueText('about', place)).toBe('Сайты и боты');
    expect(form.valueText('title', place)).toBe('**как есть**');
    expect(form.summary(place).map((row) => row.text)).toEqual([
      'Название: **как есть**',
      'Описание: Сайты и боты',
    ]);
  });
});

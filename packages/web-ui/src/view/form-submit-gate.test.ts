import { describe, expect, test } from 'bun:test';
import { ActionInput, InputForm } from 'dmg-ui';
import * as v from 'valibot';
import { FormSubmitGate } from './form-submit-gate';
import type { PageForm } from './page-form.types';

// Ворота «Отправить» — одна точка: кнопка включена, когда форма доступна по
// виду и готова по снимку ядра. Причина — текст вида, затем причина снимка.
// Граница — сервер (D-UI-29): ворота — подсказка показа.

const input = new ActionInput(
  v.object({
    title: v.pipe(
      v.string(),
      v.nonEmpty('Название не может быть пустым'),
      v.title('Название'),
    ),
  }),
);

const READY = 'Задача';
const VIEW_REASON = 'Список закрыт для записи';

const pageForm = (
  title: string | undefined,
  head: Partial<PageForm> = {},
): PageForm => ({
  kind: 'action',
  name: 'create',
  key: 'action:create',
  label: 'Создать',
  description: '',
  primary: true,
  available: true,
  form: InputForm.of(input, {
    fields: input
      .fields()
      .map((field) =>
        title === undefined ? field : { ...field, initial: title },
      ),
  }),
  ...head,
});

describe('FormSubmitGate.of', () => {
  test('доступна и готова — включена, причины нет', () => {
    const gate = FormSubmitGate.of(pageForm(READY));

    expect(gate.enabled).toBe(true);
    expect(gate).not.toHaveProperty('reason');
  });

  test('доступна, но не готова — выключена, причина из снимка', () => {
    const page = pageForm(undefined);

    const gate = FormSubmitGate.of(page);

    expect(gate.enabled).toBe(false);
    expect(gate.reason).toBe(page.form?.snapshot().reason);
    expect(gate.reason).toBeDefined();
  });

  test('готова, но недоступна по виду без причины (нет связи) — выключена без причины', () => {
    const gate = FormSubmitGate.of(pageForm(READY, { available: false }));

    expect(gate.enabled).toBe(false);
    expect(gate).not.toHaveProperty('reason');
  });

  test('недоступна и не готова — причина вида первой', () => {
    const gate = FormSubmitGate.of(
      pageForm(undefined, { available: false, reason: VIEW_REASON }),
    );

    expect(gate).toEqual({ enabled: false, reason: VIEW_REASON });
  });

  test('недоступна по виду, форма готова — причина вида', () => {
    const gate = FormSubmitGate.of(
      pageForm(READY, { available: false, reason: VIEW_REASON }),
    );

    expect(gate).toEqual({ enabled: false, reason: VIEW_REASON });
  });

  test('ворота читают снимок при каждом вызове: ввод включает кнопку', () => {
    const page = pageForm(undefined);
    expect(FormSubmitGate.of(page).enabled).toBe(false);

    page.form?.enter('title', 'Хлеб');

    expect(FormSubmitGate.of(page)).toEqual({ enabled: true });
  });

  test('форма набора сверх предела: readiness готова, ворота закрыты по снимку', () => {
    const many = new ActionInput(
      v.object({
        days: v.pipe(
          v.array(v.picklist(['mon', 'tue', 'wed'])),
          v.maxLength(1, 'Не больше одного'),
          v.title('Дни'),
        ),
      }),
    );
    const form = InputForm.of(many, { fields: many.fields() });
    form.toggle('days', 'mon');
    form.toggle('days', 'tue');
    const page: PageForm = { ...pageForm(READY), form };

    const gate = FormSubmitGate.of(page);

    expect(form.snapshot().ready).toBe(false);
    expect(gate.enabled).toBe(false);
  });
});

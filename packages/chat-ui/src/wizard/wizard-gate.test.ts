import { describe, expect, test } from 'bun:test';
import { FORM_TEXTS } from 'dmg-ui';
import {
  createForm,
  editForm,
  jumpForm,
  leadForm,
  TEXTS,
} from '../../testing/wizard-form.fixture';
import { WizardGate } from './wizard-gate';

// Ворота шага (D-UI-135, В-4, D-UI-100): канал не решает, готово ли поле, —
// он спрашивает ядро (`blockOf`, `readiness`). Ворота только читают: форму не
// меняют, причину отдают текстом; кнопка с причиной — 🚫, причина — на
// нажатие. «Пропустить» отменён: у необязательного поля «След.» проходит.

describe('WizardGate.next — можно ли «След.» с поля', () => {
  test('обязательное пусто — «Заполните: Название»', () => {
    const gate = new WizardGate(createForm());

    expect(gate.next('title')).toBe(`${FORM_TEXTS.required}: Название`);
  });

  test('обязательное введено — проходит', () => {
    const form = createForm();
    form.enter('title', 'Помыть полы');

    expect(new WizardGate(form).next('title')).toBeUndefined();
  });

  test('необязательное пусто — проходит (вместо «Пропустить»)', () => {
    expect(new WizardGate(createForm()).next('comment')).toBeUndefined();
  });

  test('обязательное пустое «Дни» — причина «Заполните», а не текст схемы', () => {
    expect(new WizardGate(createForm()).next('days')).toBe(
      `${FORM_TEXTS.required}: Дни`,
    );
  });

  test('замечание поля — его текст', () => {
    const form = createForm();
    form.enter('title', 'я'.repeat(81));

    expect(new WizardGate(form).next('title')).toBe(TEXTS.titleMax);
  });

  test('замечание отказа сервера на поле — его текст', () => {
    const form = createForm();
    form.enter('title', 'Помыть полы');
    form.reject({
      issues: [{ field: 'title', text: 'Такое название занято' }],
    });

    expect(new WizardGate(form).next('title')).toBe('Такое название занято');
  });

  test('набор выше предела — `many(maxLength)`', () => {
    const form = createForm();
    form.enter('days', ['mon', 'tue', 'wed', 'thu']);

    expect(new WizardGate(form).next('days')).toBe(FORM_TEXTS.many(3));
  });

  test('набор в пределах — проходит', () => {
    const form = createForm();
    form.enter('days', ['mon', 'tue', 'wed']);

    expect(new WizardGate(form).next('days')).toBeUndefined();
  });

  test('скрытое условное поле не держит', () => {
    const form = leadForm();
    form.enter('kind', 'person');

    expect(new WizardGate(form).next('org')).toBeUndefined();
  });

  test('видимое условное поле пусто — требуется', () => {
    const form = leadForm();
    form.enter('kind', 'org');

    expect(new WizardGate(form).next('org')).toBe(
      `${FORM_TEXTS.required}: Организация`,
    );
  });

  test('одно поле: пусто — «Заполните: Часть», введено — проходит', () => {
    const form = jumpForm();
    const gate = new WizardGate(form);

    const empty = gate.next('part');
    form.enter('part', '7');

    expect(empty).toBe(`${FORM_TEXTS.required}: Часть`);
    expect(gate.next('part')).toBeUndefined();
  });

  test('ворота форму не меняют', () => {
    const form = createForm();
    form.enter('title', 'я'.repeat(81));
    const before = JSON.stringify(form.toJSON());
    const gate = new WizardGate(form);

    gate.next('title');
    gate.next('days');
    gate.send();
    gate.clearShown('title');
    gate.clearBlock('title');

    expect(JSON.stringify(form.toJSON())).toBe(before);
  });
});

describe('WizardGate.send — можно ли «✅ Отправить»', () => {
  const ready = () => {
    const form = createForm();
    form.enter('title', 'Помыть полы');
    form.enter('priority', 'urgent');
    form.enter('days', ['mon', 'wed']);
    form.enter('dueOn', '12.12.2026 09:30');
    return form;
  };

  test('форма готова — проходит (комментарий необязателен)', () => {
    expect(new WizardGate(ready()).send()).toBeUndefined();
  });

  test('не заполнено обязательное — «Заполните: …» из готовности ядра', () => {
    const form = createForm();
    form.enter('title', 'Помыть полы');
    const reason = form.readiness().reason();

    const blocked = new WizardGate(form).send();

    expect(blocked).toBe(reason);
    expect(blocked).toMatch(/^Заполните: Приоритет/);
  });

  test('замечание поля — «Исправьте: …»', () => {
    const form = ready();
    form.enter('dueOn', 'завтра утром');

    expect(new WizardGate(form).send()).toBe(`${FORM_TEXTS.issue}: Срок`);
  });

  test('правка без изменений — «Ничего не изменилось»', () => {
    expect(new WizardGate(editForm()).send()).toBe(FORM_TEXTS.unchanged);
  });

  test('правка с изменением — проходит', () => {
    const form = editForm();
    form.enter('title', 'Помыть полы завтра');

    expect(new WizardGate(form).send()).toBeUndefined();
  });

  test('замечание формы без поля отправку не держит (А-5)', () => {
    const form = ready();
    form.reject({
      refusal: {
        code: 'FORBIDDEN',
        text: 'Нет прав на такую задачу',
        caught: true,
      },
    });

    expect(form.notes()).toEqual(['Нет прав на такую задачу']);
    expect(new WizardGate(form).send()).toBeUndefined();
  });
});

describe('WizardGate.clearShown и clearBlock — «Очистить»', () => {
  test.each([
    ['строка пуста', 'title', false],
    ['набор пуст', 'days', false],
    ['необязательное пусто', 'comment', false],
  ])('создание: %s — кнопки нет', (_name, field, shown) => {
    expect(new WizardGate(createForm()).clearShown(field)).toBe(shown);
  });

  test.each([
    ['строка', 'title', 'Помыть полы'],
    ['выбор', 'priority', 'urgent'],
    ['набор', 'days', ['mon']],
    ['необязательное', 'comment', 'Позвонить'],
  ] as const)(
    'создание: введено значение (%s) — кнопка есть, отказа нет',
    (_name, field, value) => {
      const form = createForm();
      form.enter(field, value);
      const gate = new WizardGate(form);

      expect(gate.clearShown(field)).toBe(true);
      expect(gate.clearBlock(field)).toBeUndefined();
    },
  );

  test('правка: у необязательного поля без `null` — кнопка есть, но отказ `clearRefused`', () => {
    const gate = new WizardGate(editForm());

    expect(gate.clearShown('comment')).toBe(true);
    expect(gate.clearBlock('comment')).toBe(FORM_TEXTS.clearRefused);
  });

  test('правка: у обязательного поля очистка допустима', () => {
    const gate = new WizardGate(editForm());

    expect(gate.clearShown('title')).toBe(true);
    expect(gate.clearBlock('title')).toBeUndefined();
  });

  // Секрет, заданный на сервере, очисткой не снимается (пустой ввод — оставить
  // как есть): кнопки нет, есть только у введённого в этой форме.
  test('правка: секрет задан на сервере — кнопки нет', () => {
    expect(new WizardGate(editForm(true)).clearShown('accessCode')).toBe(false);
  });

  test('правка: секрет не задан — кнопки нет; введён — есть', () => {
    const form = editForm(false);
    const gate = new WizardGate(form);

    const before = gate.clearShown('accessCode');
    form.enter('accessCode', 'S3cr3t-Pass-9Q');

    expect(before).toBe(false);
    expect(gate.clearShown('accessCode')).toBe(true);
  });
});

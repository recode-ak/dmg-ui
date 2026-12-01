import { describe, expect, test } from 'bun:test';
import { FORM_TEXTS } from 'dmg-ui';
import {
  createForm,
  editForm,
  fieldOf,
  jumpForm,
  levelForm,
  PLACE,
  pickForm,
  remindForm,
  TEXTS,
} from '../../testing/wizard-form.fixture';
import { WizardAnswer } from './wizard-answer';

// Разбор текста человека (D-UI-135, В-3): канал находит вариант по подписи или
// номеру, делит набор на токены; значение приводит и проверяет ядро формы
// (`InputForm.enter`). Непонятное не доходит до формы: поле ждёт.

const ENTERED = { kind: 'entered' } as const;
const UNCLEAR = { kind: 'unclear' } as const;

describe('WizardAnswer — одиночный выбор', () => {
  test.each([
    ['Срочный', 'urgent'],
    ['Обычный', 'normal'],
    ['1', 'normal'],
    ['2', 'urgent'],
  ])('«%s» — значение варианта %s', (text, value) => {
    const form = createForm();

    const result = new WizardAnswer(form).apply('priority', text);

    expect(result).toEqual(ENTERED);
    expect(fieldOf(form, 'priority').value).toBe(value);
    expect(fieldOf(form, 'priority').issues).toEqual([]);
  });

  test('подпись важнее номера: подпись «2» — третий вариант, а не второй', () => {
    const form = pickForm([
      { value: 'x', label: 'Первый' },
      { value: 'y', label: 'Второй' },
      { value: 'z', label: '2' },
    ]);

    const result = new WizardAnswer(form).apply('pick', '2');

    expect(result).toEqual(ENTERED);
    expect(fieldOf(form, 'pick').value).toBe('z');
  });

  test.each(['0', '3', '-1', '1.5', 'Когда-нибудь', 'срочный!'])(
    '«%s» — не вариант: поле ждёт, форма не тронута',
    (text) => {
      const form = pickForm([
        { value: 'x', label: 'Первый' },
        { value: 'y', label: 'Второй' },
      ]);

      const result = new WizardAnswer(form).apply('pick', text);

      expect(result).toEqual(UNCLEAR);
      expect(fieldOf(form, 'pick').value).toBeUndefined();
      expect(fieldOf(form, 'pick').issues).toEqual([]);
    },
  );

  test('после непонятного ответа верный принимается', () => {
    const form = pickForm([
      { value: 'x', label: 'Первый' },
      { value: 'y', label: 'Второй' },
    ]);
    const answer = new WizardAnswer(form);

    answer.apply('pick', '3');
    const result = answer.apply('pick', '1');

    expect(result).toEqual(ENTERED);
    expect(fieldOf(form, 'pick').value).toBe('x');
  });

  test('новый выбор заменяет прежний', () => {
    const form = createForm();
    const answer = new WizardAnswer(form);

    answer.apply('priority', 'Обычный');
    answer.apply('priority', 'Срочный');

    expect(fieldOf(form, 'priority').value).toBe('urgent');
  });
});

describe('WizardAnswer — булево и числовой выбор', () => {
  test.each([
    ['Да', true],
    ['Нет', false],
    ['1', true],
    ['2', false],
  ])(
    '«Срочно»: «%s» — %p (неявные «Да» и «Нет», а не число и не строка)',
    (text, value) => {
      const form = remindForm();

      const result = new WizardAnswer(form).apply('urgent', text);

      expect(result).toEqual(ENTERED);
      expect(fieldOf(form, 'urgent').value).toBe(value);
    },
  );

  test('булево: текст не из вариантов — не принят, значения нет', () => {
    const form = remindForm();

    const result = new WizardAnswer(form).apply('urgent', 'может быть');

    expect(result).toEqual(UNCLEAR);
    expect(fieldOf(form, 'urgent').value).toBeUndefined();
  });

  test('числовой выбор: «2» — второй вариант по номеру, а не число 2', () => {
    const form = levelForm([
      { value: 10, label: 'Низкий' },
      { value: 20, label: 'Высокий' },
    ]);

    new WizardAnswer(form).apply('level', '2');

    expect(fieldOf(form, 'level').value).toBe(20);
  });

  test('числовой выбор: подпись, совпавшая с числом, выбирает вариант', () => {
    const form = levelForm([
      { value: 100, label: '5' },
      { value: 200, label: '6' },
    ]);

    new WizardAnswer(form).apply('level', '6');

    expect(fieldOf(form, 'level').value).toBe(200);
  });
});

describe('WizardAnswer — скаляр: значение и замечание — у ядра', () => {
  test('число из текста — числом, замечаний нет', () => {
    const form = jumpForm();

    const result = new WizardAnswer(form).apply('part', '3');

    expect(result).toEqual(ENTERED);
    expect(fieldOf(form, 'part').value).toBe(3);
    expect(fieldOf(form, 'part').issues).toEqual([]);
  });

  test('число вне предела — замечание схемы, значение не теряется', () => {
    const form = jumpForm();

    const result = new WizardAnswer(form).apply('part', '150');

    expect(result).toEqual(ENTERED);
    expect(fieldOf(form, 'part').value).toBe(150);
    expect(fieldOf(form, 'part').issues).toEqual([TEXTS.partMax]);
  });

  test('не число — замечание типа', () => {
    const form = jumpForm();

    new WizardAnswer(form).apply('part', 'abc');

    expect(fieldOf(form, 'part').issues).toEqual([TEXTS.partType]);
  });

  test('верный ответ снимает замечание', () => {
    const form = jumpForm();
    const answer = new WizardAnswer(form);

    answer.apply('part', 'abc');
    answer.apply('part', '5');

    expect(fieldOf(form, 'part').value).toBe(5);
    expect(fieldOf(form, 'part').issues).toEqual([]);
  });

  test('дата и время `12.12.2026 09:30` — момент в зоне места (UTC+5)', () => {
    const form = createForm();

    const result = new WizardAnswer(form).apply('dueOn', '12.12.2026 09:30');

    expect(result).toEqual(ENTERED);
    expect(fieldOf(form, 'dueOn').value).toBe('2026-12-12T04:30:00.000Z');
    expect(fieldOf(form, 'dueOn').issues).toEqual([]);
    expect(form.valueText('dueOn', PLACE)).toBe('12.12.2026 09:30');
  });

  test('дата без времени — `ДД.ММ.ГГГГ` в ISO', () => {
    const form = remindForm();

    new WizardAnswer(form).apply('remindOn', '12.12.2026');

    expect(fieldOf(form, 'remindOn').value).toBe('2026-12-12');
  });

  test('мусор вместо даты — замечание схемы, поле остаётся с видом даты', () => {
    const form = createForm();

    const result = new WizardAnswer(form).apply('dueOn', 'завтра утром');

    expect(result).toEqual(ENTERED);
    expect(fieldOf(form, 'dueOn').issues).toEqual([TEXTS.dueOn]);
    expect(fieldOf(form, 'dueOn').format).toBe('timestamp');
    expect(FORM_TEXTS.format('timestamp')).toBe('Формат: ДД.ММ.ГГГГ ЧЧ:ММ');
  });

  test('строка длиннее предела — замечание, текст не теряется', () => {
    const form = createForm();
    const long = 'я'.repeat(81);

    new WizardAnswer(form).apply('title', long);

    expect(fieldOf(form, 'title').value).toBe(long);
    expect(fieldOf(form, 'title').issues).toEqual([TEXTS.titleMax]);
  });

  test('секрет: значение у формы, в полях его нет, итог — «задано»', () => {
    const form = editForm(false);

    const result = new WizardAnswer(form).apply('accessCode', 'S3cr3t-Pass-9Q');

    expect(result).toEqual(ENTERED);
    expect(fieldOf(form, 'accessCode').value).toBeUndefined();
    expect(form.valueText('accessCode', PLACE)).toBe(FORM_TEXTS.secretSet);
  });
});

describe('WizardAnswer — множественный выбор', () => {
  test.each([
    ['1 3', ['mon', 'wed']],
    ['1, 3', ['mon', 'wed']],
    ['1,3', ['mon', 'wed']],
    ['1;3', ['mon', 'wed']],
    ['  1   3  ', ['mon', 'wed']],
    ['1 , ; 3', ['mon', 'wed']],
    ['3 1', ['mon', 'wed']],
    ['1 1', ['mon']],
    ['7', ['sun']],
    ['Пн Ср', ['mon', 'wed']],
    ['Пн, 3', ['mon', 'wed']],
  ])('«%s» — набор %p, порядок вариантов, повторы схлопнуты', (text, value) => {
    const form = createForm();

    const result = new WizardAnswer(form).apply('days', text);

    expect(result).toEqual(ENTERED);
    expect(fieldOf(form, 'days').value).toEqual(value);
    expect(fieldOf(form, 'days').issues).toEqual([]);
  });

  test.each(['1 9', '0', 'Пн Ай', 'абв', '1.5 3', 'Пн-Ср'])(
    '«%s» — непонятный токен: вся строка отвергнута, прежний набор цел',
    (text) => {
      const form = createForm();
      form.enter('days', ['tue']);

      const result = new WizardAnswer(form).apply('days', text);

      expect(result).toEqual(UNCLEAR);
      expect(fieldOf(form, 'days').value).toEqual(['tue']);
      expect(fieldOf(form, 'days').issues).toEqual([]);
    },
  );

  test('набор из текста заменяет прежний, а не дополняет', () => {
    const form = createForm();
    form.enter('days', ['tue', 'fri']);

    new WizardAnswer(form).apply('days', '1 3');

    expect(fieldOf(form, 'days').value).toEqual(['mon', 'wed']);
  });

  test.each(['1 2 3 4', '1 2 3 4 5 6 7'])(
    '«%s» — сверх предела 3: набор добавлен целиком, причина — `many`',
    (text) => {
      const form = createForm();

      const result = new WizardAnswer(form).apply('days', text);

      expect(result).toEqual(ENTERED);
      expect(fieldOf(form, 'days').value).toHaveLength(text.split(' ').length);
      expect(form.blockOf('days')).toBe(FORM_TEXTS.many(3));
    },
  );
});

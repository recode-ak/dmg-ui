import { describe, expect, test } from 'bun:test';
import { FORM_TEXTS } from 'dmg-ui';
import {
  ADDRESS,
  createForm,
  editForm,
  fieldOf,
  formOf,
  jumpForm,
  localTarget,
  PLACE,
  TEXTS,
  target,
  type WizardFormName,
  wizardForms,
} from '../../testing/wizard-form.fixture';
import { Wizard } from './wizard';
import { WIZARD_TEXTS } from './wizard.const';
import type { WizardFormFactory } from './wizard.types';

// Мастер чата без беседы (D-UI-135, В-2): оболочка над `InputForm` — форма
// держит значения, замечания, секрет и `requestId`; мастер — курсор (имя поля
// или итог), страницу вариантов и ходы. Ходы не бросают, а возвращают данные.
// Проверка значений — у ядра: канал находит вариант, ядро приводит и проверяет.

const MOVED = { kind: 'moved' } as const;
const SEND = { kind: 'send' } as const;
const UNCLEAR = { kind: 'unclear' } as const;
const refused = (reason: string) => ({ kind: 'refused', reason }) as const;

/** Мастер по имени формы: черновик 3 экрана 2, адрес и цель фикстуры. */
const started = (name: WizardFormName = 'create'): Wizard =>
  Wizard.start(3, 2, ADDRESS, target(name), formOf(name));

/** Имя поля курсора или `итог`. */
const at = (wizard: Wizard): string => {
  const cursor = wizard.cursor();
  return cursor.kind === 'field' ? cursor.name : 'итог';
};

/** Через JSON, как из снимка беседы в хранилище. */
const viaJson = (wizard: Wizard, forms = wizardForms()): Wizard | undefined =>
  Wizard.from(JSON.parse(JSON.stringify(wizard.toJSON())), forms);

/** Тот же мастер с курсором на итоге — как восстановленный из снимка. */
const onSummary = (wizard: Wizard): Wizard => {
  const restored = Wizard.from(
    {
      ...JSON.parse(JSON.stringify(wizard.toJSON())),
      cursor: { kind: 'summary' },
    },
    wizardForms(),
  );
  if (restored === undefined) throw new Error('мастер не восстановлен');
  return restored;
};

/** Курсор — «Дни»: название и приоритет введены. */
const atDays = (): Wizard => {
  const wizard = started();
  wizard.answer('Помыть полы');
  wizard.choose('priority', 'urgent');
  return wizard;
};

/** Курсор — «Срок»: набор введён мимо мастера (множественный — Ф3б). */
const atDueOn = (): Wizard => {
  const wizard = atDays();
  wizard.form().enter('days', ['mon', 'wed']);
  wizard.next();
  return wizard;
};

/** Курсор — итог: все поля «Заявки» введены. */
const atSummary = (): Wizard => {
  const wizard = atDueOn();
  wizard.answer('12.12.2026 09:30');
  wizard.answer('Позвонить');
  return wizard;
};

describe('Wizard.start — старт', () => {
  test('данные мастера, курсор на первом поле, страница 0, форма та же', () => {
    const form = createForm();

    const wizard = Wizard.start(3, 2, ADDRESS, target('create'), form);

    expect(wizard.serial()).toBe(3);
    expect(wizard.screen()).toBe(2);
    expect(wizard.address()).toEqual(ADDRESS);
    expect(wizard.target()).toEqual(target('create'));
    expect(wizard.form()).toBe(form);
    expect(wizard.cursor()).toEqual({ kind: 'field', name: 'title' });
    expect(wizard.shownPage()).toBe(0);
    expect(wizard.form().route().total).toBe(5);
    expect(wizard.progress()).toEqual({ filled: 0, total: 5 });
    expect(wizard.touched()).toBe(false);
  });

  test('правка: начальные значения — не «введено»; курсор на первом поле', () => {
    const wizard = started('edit');

    expect(at(wizard)).toBe('title');
    expect(wizard.touched()).toBe(false);
    expect(wizard.progress()).toEqual({ filled: 6, total: 6 });
  });

  test('условные поля скрыты: маршрут из видимых, курсор на первом', () => {
    const wizard = started('lead');

    expect(at(wizard)).toBe('kind');
    expect(wizard.form().route().total).toBe(2);
  });
});

describe('Wizard — вперёд после ответа', () => {
  test('скаляр принят — следующее поле', () => {
    const wizard = started();

    const move = wizard.answer('Помыть полы');

    expect(move).toEqual(MOVED);
    expect(at(wizard)).toBe('priority');
    expect(fieldOf(wizard.form(), 'title').value).toBe('Помыть полы');
  });

  test('нажатие варианта одиночного выбора — значение варианта и вперёд', () => {
    const wizard = started();
    wizard.answer('Помыть полы');

    const move = wizard.choose('priority', 'urgent');

    expect(move).toEqual(MOVED);
    expect(at(wizard)).toBe('days');
    expect(fieldOf(wizard.form(), 'priority').value).toBe('urgent');
  });

  test('вариант текстом: подпись и нажатие дают одно значение', () => {
    const typed = started();
    typed.answer('Помыть полы');
    const pressed = started();
    pressed.answer('Помыть полы');

    typed.answer('Срочный');
    pressed.choose('priority', 'urgent');

    expect(fieldOf(typed.form(), 'priority').value).toBe('urgent');
    expect(typed.form().toJSON().values).toEqual(
      pressed.form().toJSON().values,
    );
    expect(at(typed)).toBe(at(pressed));
  });

  test('булево нажатием «Нет» — значение false, вперёд', () => {
    const wizard = started('remind');

    const move = wizard.choose('urgent', false);

    expect(move).toEqual(MOVED);
    expect(fieldOf(wizard.form(), 'urgent').value).toBe(false);
    expect(at(wizard)).toBe('remindOn');
  });

  test('ответ на последнем поле — итог', () => {
    const wizard = atDueOn();
    wizard.answer('12.12.2026 09:30');

    const move = wizard.answer('Позвонить');

    expect(move).toEqual(MOVED);
    expect(at(wizard)).toBe('итог');
  });

  test('поля по порядку маршрута, готовый вход уходит один раз с итога', () => {
    const wizard = started();
    const trail = [at(wizard)];

    for (const step of [
      () => wizard.answer('Помыть полы'),
      () => wizard.choose('priority', 'urgent'),
      () => wizard.form().enter('days', ['mon', 'wed']),
      () => wizard.next(),
      () => wizard.answer('12.12.2026 09:30'),
      () => wizard.answer('Позвонить'),
    ]) {
      step();
      trail.push(at(wizard));
    }

    expect(trail).toEqual([
      'title',
      'priority',
      'days',
      'days',
      'dueOn',
      'comment',
      'итог',
    ]);
    const submitted = wizard.submit();
    expect(submitted.ok && submitted.value.input).toEqual({
      title: 'Помыть полы',
      priority: 'urgent',
      days: ['mon', 'wed'],
      dueOn: '2026-12-12T04:30:00.000Z',
      comment: 'Позвонить',
    });
  });

  test('одно поле: верный ответ — отправка, курсор на месте', () => {
    const wizard = started('jumpTo');

    const move = wizard.answer('7');

    expect(move).toEqual(SEND);
    expect(at(wizard)).toBe('part');
    const submitted = wizard.submit();
    expect(submitted.ok && submitted.value.input).toEqual({ part: 7 });
  });

  test('одно поле: число вне предела — замечание схемы, значение цело, не отправка', () => {
    const wizard = started('jumpTo');

    const move = wizard.answer('150');

    expect(move).toEqual(refused(TEXTS.partMax));
    expect(at(wizard)).toBe('part');
    expect(fieldOf(wizard.form(), 'part').value).toBe(150);
    expect(fieldOf(wizard.form(), 'part').issues).toEqual([TEXTS.partMax]);
  });

  test('замечание поля: курсор стоит, текст не теряется; верный ответ идёт дальше', () => {
    const wizard = started();
    const long = 'я'.repeat(81);

    const rejected = wizard.answer(long);
    const stayed = at(wizard);
    const fixed = wizard.answer('Помыть полы');

    expect(rejected).toEqual(refused(TEXTS.titleMax));
    expect(stayed).toBe('title');
    expect(fieldOf(wizard.form(), 'title').issues).toEqual([]);
    expect(fixed).toEqual(MOVED);
    expect(at(wizard)).toBe('priority');
  });

  test('вариант не распознан: поле ждёт, ничего не введено и не тронуто', () => {
    const wizard = started('remind');

    const move = wizard.answer('может быть');

    expect(move).toEqual(UNCLEAR);
    expect(at(wizard)).toBe('urgent');
    expect(fieldOf(wizard.form(), 'urgent').value).toBeUndefined();
    expect(wizard.touched()).toBe(false);
  });

  test('множественный: набор текстом «1 3» — курсор стоит; непонятное — unclear', () => {
    const wizard = atDays();

    const typed = wizard.answer('1 3');
    const unclear = wizard.answer('1 9');

    expect(typed).toEqual(MOVED);
    expect(unclear).toEqual(UNCLEAR);
    expect(at(wizard)).toBe('days');
    expect(fieldOf(wizard.form(), 'days').value).toEqual(['mon', 'wed']);
  });

  test('текст на итоге — подсказка, ничего не меняется и не отправляется', () => {
    const wizard = atSummary();
    const before = JSON.stringify(wizard.toJSON());

    const move = wizard.answer('что-нибудь');

    expect(move).toEqual(
      refused('Нажми «✅ Отправить» или вернись к шагу «◀️ Пред.»'),
    );
    expect(WIZARD_TEXTS.sendHint).toBe(
      'Нажми «✅ Отправить» или вернись к шагу «◀️ Пред.»',
    );
    expect(JSON.stringify(wizard.toJSON())).toBe(before);
  });
});

describe('Wizard.prev — «◀️ Пред.»', () => {
  test('назад на предыдущее поле, введённое цело', () => {
    const wizard = atDays();

    const move = wizard.prev();

    expect(move).toEqual(MOVED);
    expect(at(wizard)).toBe('priority');
    expect(fieldOf(wizard.form(), 'priority').value).toBe('urgent');
  });

  test('с итога — на последнее поле', () => {
    const wizard = atSummary();

    const move = wizard.prev();

    expect(move).toEqual(MOVED);
    expect(at(wizard)).toBe('comment');
  });

  test('на первом шаге — отказ «Это первый шаг», курсор на месте', () => {
    const wizard = started();

    const move = wizard.prev();

    expect(move).toEqual(refused('Это первый шаг'));
    expect(WIZARD_TEXTS.first).toBe('Это первый шаг');
    expect(at(wizard)).toBe('title');
  });

  test('скрытое условное поле пропускается', () => {
    const wizard = started('lead');
    wizard.choose('kind', 'person');

    const move = wizard.prev();

    expect(at(wizard)).toBe('kind');
    expect(move).toEqual(MOVED);
  });

  test('страница вариантов сбрасывается при смене поля', () => {
    const wizard = atDays();
    wizard.page(2);

    wizard.prev();

    expect(wizard.shownPage()).toBe(0);
  });
});

describe('Wizard.next — «След.»', () => {
  test('обязательное пусто — «Заполните: Название», курсор на месте', () => {
    const wizard = started();

    const move = wizard.next();

    expect(move).toEqual(refused('Заполните: Название'));
    expect(at(wizard)).toBe('title');
  });

  test('введённое — на следующее поле', () => {
    const wizard = started();
    wizard.form().enter('title', 'Помыть полы');

    const move = wizard.next();

    expect(move).toEqual(MOVED);
    expect(at(wizard)).toBe('priority');
  });

  test('необязательное пусто — проходит на итог (вместо «Пропустить»)', () => {
    const wizard = atDueOn();
    wizard.answer('12.12.2026 09:30');

    const move = wizard.next();

    expect(move).toEqual(MOVED);
    expect(at(wizard)).toBe('итог');
    const submitted = wizard.submit();
    expect(submitted.ok && submitted.value.input).not.toHaveProperty('comment');
  });

  test('поле с замечанием — отказ его текстом', () => {
    const wizard = started();
    wizard.answer('я'.repeat(81));

    const move = wizard.next();

    expect(move).toEqual(refused(TEXTS.titleMax));
    expect(at(wizard)).toBe('title');
  });

  test('одно поле: пусто — отказ, со значением — отправка', () => {
    const wizard = started('jumpTo');

    const empty = wizard.next();
    wizard.form().enter('part', '7');
    const filled = wizard.next();

    expect(empty).toEqual(refused('Заполните: Часть'));
    expect(filled).toEqual(SEND);
    expect(at(wizard)).toBe('part');
  });
});

describe('Wizard — условные поля', () => {
  test('ответ открывает поля: маршрут растёт, курсор идёт в открытое', () => {
    const wizard = started('lead');

    const move = wizard.choose('kind', 'org');

    expect(move).toEqual(MOVED);
    expect(
      wizard
        .form()
        .route()
        .steps.map((step) => step.name),
    ).toEqual(['kind', 'org', 'note', 'site']);
    expect(at(wizard)).toBe('org');
  });

  test('ответ закрывает поля: они пропускаются, курсор идёт на видимое', () => {
    const wizard = started('lead');
    wizard.choose('kind', 'org');
    wizard.prev();

    const move = wizard.choose('kind', 'person');

    expect(move).toEqual(MOVED);
    expect(wizard.form().route().total).toBe(2);
    expect(at(wizard)).toBe('note');
  });

  test('одно безусловное поле: «Позже» открывает «Дату» и ведёт в неё, «Сейчас» — отправка', () => {
    const now = started('slot');
    const later = started('slot');

    const sent = now.choose('mode', 'now');
    const opened = later.choose('mode', 'later');

    expect(sent).toEqual(SEND);
    expect(opened).toEqual(MOVED);
    expect(at(later)).toBe('at');
    expect(later.form().route().total).toBe(2);
  });

  test('поле курсора скрылось — курсор на ближайшее следующее видимое', () => {
    const wizard = started('lead');
    wizard.choose('kind', 'org');
    expect(at(wizard)).toBe('org');

    wizard.form().enter('kind', 'person');

    expect(at(wizard)).toBe('note');
  });

  test('скрылось последнее поле курсора — итог', () => {
    const wizard = started('lead');
    wizard.form().enter('kind', 'person');
    const json = JSON.parse(JSON.stringify(wizard.toJSON()));

    const restored = Wizard.from(
      { ...json, cursor: { kind: 'field', name: 'site' } },
      wizardForms(),
    );

    expect(restored && at(restored)).toBe('итог');
  });
});

describe('Wizard.clear — «Очистить»', () => {
  test('значение снято, курсор тот же', () => {
    const wizard = atDays();
    wizard.prev();
    wizard.prev();

    const move = wizard.clear();

    expect(move).toEqual(MOVED);
    expect(at(wizard)).toBe('title');
    expect(fieldOf(wizard.form(), 'title').value).toBeUndefined();
    expect(wizard.next()).toEqual(refused('Заполните: Название'));
  });

  test('правка: у необязательного поля без `null` — отказ ядра, значение на месте', () => {
    const wizard = started('edit');
    for (let step = 0; step < 4; step++) wizard.next();
    expect(at(wizard)).toBe('comment');

    const move = wizard.clear();

    expect(move).toEqual(refused(FORM_TEXTS.clearRefused));
    expect(fieldOf(wizard.form(), 'comment').value).toBe(
      'Позвонить в управляющую компанию',
    );
    expect(wizard.touched()).toBe(false);
  });

  test('правка: введённый секрет очищен — снова «не задано»', () => {
    const wizard = Wizard.start(3, 2, ADDRESS, target('edit'), editForm(false));
    for (let step = 0; step < 5; step++) wizard.next();
    wizard.answer('S3cr3t-Pass-9Q');
    wizard.prev();
    expect(at(wizard)).toBe('accessCode');
    expect(wizard.form().valueText('accessCode', PLACE)).toBe(
      FORM_TEXTS.secretSet,
    );

    const move = wizard.clear();

    expect(move).toEqual(MOVED);
    expect(wizard.form().valueText('accessCode', PLACE)).toBe(
      FORM_TEXTS.secretUnset,
    );
  });
});

describe('Wizard.page — страница вариантов', () => {
  test('страница держится на поле и сбрасывается при переходе к следующему', () => {
    const wizard = started();
    wizard.answer('Помыть полы');

    const turned = wizard.page(2);
    const shown = wizard.shownPage();
    const unclear = wizard.answer('Когда-нибудь');
    const stayed = wizard.shownPage();
    wizard.choose('priority', 'normal');

    expect(turned).toEqual(MOVED);
    expect(shown).toBe(2);
    expect(unclear).toEqual(UNCLEAR);
    expect(stayed).toBe(2);
    expect(wizard.shownPage()).toBe(0);
    expect(at(wizard)).toBe('days');
  });
});

describe('Wizard.touched и progress', () => {
  test('введено — touched; отказ «След.» не считается', () => {
    const wizard = started();

    wizard.next();
    const idle = wizard.touched();
    wizard.answer('Помыть полы');

    expect(idle).toBe(false);
    expect(wizard.touched()).toBe(true);
  });

  test('очищено — touched, заполнено на единицу меньше', () => {
    const wizard = started('edit');

    wizard.clear();

    expect(wizard.touched()).toBe(true);
    expect(wizard.progress()).toEqual({ filled: 5, total: 6 });
  });

  test('заполнено k из n растёт с ответами', () => {
    const wizard = started();
    wizard.answer('Помыть полы');
    wizard.choose('priority', 'urgent');

    expect(wizard.progress()).toEqual({ filled: 2, total: 5 });
  });
});

describe('Wizard.submit — «✅ Отправить»', () => {
  test('вход формы и requestId мастера; пустой комментарий не входит', () => {
    const wizard = atDueOn();
    wizard.answer('12.12.2026 09:30');
    wizard.next();

    const submitted = wizard.submit();

    expect(submitted.ok).toBe(true);
    expect(submitted.ok && submitted.value).toEqual({
      input: {
        title: 'Помыть полы',
        priority: 'urgent',
        days: ['mon', 'wed'],
        dueOn: '2026-12-12T04:30:00.000Z',
      },
      requestId: 'r-1',
    });
  });

  test('повторная отправка — тот же requestId, мастер на месте', () => {
    const wizard = atSummary();

    const first = wizard.submit();
    const second = wizard.submit();

    expect(first.ok).toBe(true);
    expect(second).toEqual(first);
    expect(at(wizard)).toBe('итог');
  });

  test('правка: версия записи уходит как expectedVersion', () => {
    const wizard = started('edit');
    wizard.answer('Помыть полы завтра');

    const submitted = wizard.submit();

    expect(submitted.ok && submitted.value.expectedVersion).toBe(3);
    expect(submitted.ok && submitted.value.requestId).toBe('r-1');
    expect(submitted.ok && submitted.value.input).toMatchObject({
      title: 'Помыть полы завтра',
    });
  });

  test('форма не готова: причина — текст готовности ядра, курсор — на первом поле причины', () => {
    const wizard = onSummary(started());
    const reason = wizard.form().readiness().reason() ?? '';

    const submitted = wizard.submit();

    expect(reason).toMatch(/^Заполните: Название/);
    expect(submitted.ok).toBe(false);
    expect(!submitted.ok && submitted.error).toEqual({ reason });
    expect(at(wizard)).toBe('title');
  });

  test('замечание поля: «Исправьте: Срок», курсор — на поле замечания', () => {
    const wizard = atDueOn();
    wizard.answer('завтра утром');
    wizard.next();
    const summary = onSummary(wizard);

    const submitted = summary.submit();

    expect(!submitted.ok && submitted.error).toEqual({
      reason: `${FORM_TEXTS.issue}: Срок`,
    });
    expect(at(summary)).toBe('dueOn');
  });

  test('правка без изменений: «Ничего не изменилось», курсор остаётся на итоге', () => {
    const summary = onSummary(started('edit'));

    const submitted = summary.submit();

    expect(!submitted.ok && submitted.error).toEqual({
      reason: FORM_TEXTS.unchanged,
    });
    expect(at(summary)).toBe('итог');
  });
});

describe('Wizard.reject — отказ сервера', () => {
  test('замечание на поле: курсор — на поле, прочее введённое цело', () => {
    const wizard = atSummary();

    wizard.reject({
      issues: [{ field: 'title', text: 'Такое название занято' }],
    });

    expect(at(wizard)).toBe('title');
    expect(fieldOf(wizard.form(), 'title').issues).toEqual([
      'Такое название занято',
    ]);
    expect(fieldOf(wizard.form(), 'title').value).toBe('Помыть полы');
    expect(fieldOf(wizard.form(), 'priority').value).toBe('urgent');
  });

  test('несколько замечаний: курсор — на первом поле по порядку маршрута', () => {
    const wizard = atSummary();

    wizard.reject({
      issues: [
        { field: 'dueOn', text: 'Дата в прошлом' },
        { field: 'priority', text: 'Недоступно' },
      ],
    });

    expect(at(wizard)).toBe('priority');
  });

  test('отказ действия с полем из `catches` — на поле', () => {
    const wizard = atSummary();

    wizard.reject({
      refusal: {
        code: 'PAST',
        text: 'Дата в прошлом',
        caught: true,
        field: 'dueOn',
      },
    });

    expect(at(wizard)).toBe('dueOn');
    expect(fieldOf(wizard.form(), 'dueOn').issues).toEqual(['Дата в прошлом']);
  });

  test('замечание поля, которого нет у формы, и отказ без поля — на итоге, текстом формы', () => {
    const outside = atSummary();
    const refusal = atSummary();

    outside.reject({ issues: [{ field: 'other', text: 'Чужое поле' }] });
    refusal.reject({
      refusal: {
        code: 'FORBIDDEN',
        text: 'Нет прав на такую задачу',
        caught: true,
      },
    });

    expect(at(outside)).toBe('итог');
    expect(outside.form().notes()).toEqual(['Чужое поле']);
    expect(at(refusal)).toBe('итог');
    expect(refusal.form().notes()).toEqual(['Нет прав на такую задачу']);
  });

  test('отказ без поля: «Отправить» доступна, значения целы, requestId прежний', () => {
    const wizard = atSummary();
    wizard.reject({
      refusal: {
        code: 'FORBIDDEN',
        text: 'Нет прав на такую задачу',
        caught: true,
      },
    });

    const submitted = wizard.submit();

    expect(submitted.ok && submitted.value.requestId).toBe('r-1');
    expect(submitted.ok && submitted.value.input).toMatchObject({
      title: 'Помыть полы',
    });
  });

  test('исправление поля снимает замечание и ведёт дальше', () => {
    const wizard = atSummary();
    wizard.reject({
      issues: [{ field: 'title', text: 'Такое название занято' }],
    });

    const move = wizard.answer('Помыть окна');

    expect(move).toEqual(MOVED);
    expect(fieldOf(wizard.form(), 'title').issues).toEqual([]);
    expect(at(wizard)).toBe('priority');
  });
});

describe('Wizard.toJSON и Wizard.from — круг через снимок', () => {
  test('данные: номер, экран, адрес, цель, форма, курсор, страница', () => {
    const wizard = started();

    expect(wizard.toJSON()).toEqual({
      serial: 3,
      screen: 2,
      address: ADDRESS,
      target: target('create'),
      form: wizard.form().toJSON(),
      cursor: { kind: 'field', name: 'title' },
      page: 0,
    });
  });

  test('посреди шагов: курсор, страница, введённое и замечания те же', () => {
    const wizard = atDueOn();
    wizard.answer('завтра утром');
    wizard.page(1);

    const restored = viaJson(wizard);

    expect(restored?.serial()).toBe(3);
    expect(restored?.screen()).toBe(2);
    expect(restored?.address()).toEqual(ADDRESS);
    expect(restored?.target()).toEqual(target('create'));
    expect(restored && at(restored)).toBe('dueOn');
    expect(restored?.shownPage()).toBe(1);
    expect(restored?.form().toJSON()).toEqual(wizard.form().toJSON());
    expect(restored?.form().fields()).toEqual(wizard.form().fields());
    expect(restored?.touched()).toBe(true);
  });

  test('после круга ввод продолжается с того же шага', () => {
    const restored = viaJson(atDueOn());

    const move = restored?.answer('12.12.2026 09:30');

    expect(move).toEqual(MOVED);
    expect(restored && at(restored)).toBe('comment');
  });

  test('курсор на итоге переживает круг', () => {
    const restored = viaJson(atSummary());

    expect(restored && at(restored)).toBe('итог');
  });

  test('цель локального действия: круг сохраняет вид цели и ревизию', () => {
    const wizard = Wizard.start(
      5,
      4,
      ADDRESS,
      localTarget('jumpTo'),
      jumpForm(),
    );
    wizard.answer('7');

    const restored = viaJson(wizard);

    expect(restored?.target()).toEqual({
      kind: 'local',
      local: 'jumpTo',
      revision: 2,
    });
    expect(restored?.screen()).toBe(4);
    expect(
      restored
        ?.form()
        .fields()
        .find((f) => f.name === 'part')?.value,
    ).toBe(7);
  });

  test('построитель форм получает адрес, цель и данные формы из снимка', () => {
    const wizard = atDueOn();
    const calls: unknown[][] = [];
    const real = wizardForms();
    const spy: WizardFormFactory = {
      fromJson: (address, to, json) => {
        calls.push([address, to, json]);
        return real.fromJson(address, to, json);
      },
    };

    const restored = viaJson(wizard, spy);

    expect(restored).toBeDefined();
    expect(calls).toEqual([
      [
        ADDRESS,
        target('create'),
        JSON.parse(JSON.stringify(wizard.form().toJSON())),
      ],
    ]);
  });

  test('секрет в снимок не попадает; после круга его нет в полях', () => {
    const wizard = started('edit');
    for (let step = 0; step < 5; step++) wizard.next();
    wizard.answer('S3cr3t-Pass-9Q');

    const text = JSON.stringify(wizard.toJSON());
    const restored = viaJson(wizard);

    expect(text).not.toContain('S3cr3t');
    expect(
      restored
        ?.form()
        .fields()
        .find((f) => f.name === 'accessCode')?.value,
    ).toBeUndefined();
  });

  test('курсор на поле, ставшем скрытым после восстановления, — следующее видимое', () => {
    const wizard = started('lead');
    wizard.choose('kind', 'org');
    const json = JSON.parse(JSON.stringify(wizard.toJSON()));
    json.form.values.kind = 'person';

    const restored = Wizard.from(json, wizardForms());

    expect(restored && at(restored)).toBe('note');
  });

  test.each([
    ['форма другой версии', { form: 99 }],
    ['форма — строка', 'мусор'],
    ['формы нет', null],
    ['форма без полей', { form: 1 }],
  ])('снимок не по схеме формы (%s) — мастера нет', (_name, form) => {
    const json = JSON.parse(JSON.stringify(started().toJSON()));

    expect(Wizard.from({ ...json, form }, wizardForms())).toBeUndefined();
  });

  test('цель, которой построитель не знает, — мастера нет', () => {
    const json = JSON.parse(JSON.stringify(started().toJSON()));

    expect(
      Wizard.from({ ...json, target: target('unknown') }, wizardForms()),
    ).toBeUndefined();
  });
});

describe('Wizard.parked — отложен или жив (В-10)', () => {
  test('жив: номер показанного экрана совпал с экраном мастера', () => {
    expect(started().parked(2)).toBe(false);
  });

  test('отложен: показан другой экран', () => {
    expect(started().parked(5)).toBe(true);
  });

  test('отложен: живого экрана нет', () => {
    expect(started().parked(undefined)).toBe(true);
  });

  test('после круга через снимок признак тот же: номер экрана сохранён', () => {
    const restored = viaJson(atDueOn());

    expect(restored?.parked(2)).toBe(false);
    expect(restored?.parked(3)).toBe(true);
  });
});

describe('Wizard.moved — продолжение на новом экране (В-10)', () => {
  /** Введено: название и приоритет; курсор — «Дни», страница вариантов 1. */
  const interrupted = (name: WizardFormName = 'create'): Wizard => {
    const wizard = started(name);
    wizard.answer('Помыть полы');
    wizard.choose('priority', 'urgent');
    wizard.page(1);
    return wizard;
  };

  test('номер экрана и ревизия цели — новые; жив на новом экране', () => {
    const moved = interrupted().moved(9, 7);

    expect(moved.screen()).toBe(9);
    expect(moved.target()).toEqual({
      kind: 'action',
      action: 'create',
      revision: 7,
    });
    expect(moved.parked(9)).toBe(false);
    expect(moved.parked(2)).toBe(true);
  });

  test('адрес, курсор, страница, значения и прогресс прежние', () => {
    const before = interrupted();
    const fields = before.form().fields();
    const progress = before.progress();

    const moved = before.moved(9, 7);

    expect(moved.address()).toEqual(ADDRESS);
    expect(at(moved)).toBe('days');
    expect(moved.shownPage()).toBe(1);
    expect(moved.form().fields()).toEqual(fields);
    expect(moved.progress()).toEqual(progress);
    expect(moved.touched()).toBe(true);
  });

  test('цель локального действия: вид и имя прежние, ревизия новая', () => {
    const wizard = Wizard.start(
      3,
      2,
      ADDRESS,
      localTarget('jumpTo'),
      jumpForm(),
    );

    const moved = wizard.moved(9, 7);

    expect(moved.target()).toEqual({
      kind: 'local',
      local: 'jumpTo',
      revision: 7,
    });
  });

  test('база правки и ключ повтора прежние: expectedVersion и requestId те же, что у отложенного', () => {
    const before = started('edit');
    before.answer('Помыть полы завтра');
    const first = before.submit();

    const submitted = before.moved(9, 7).submit();

    expect(first.ok && first.value.expectedVersion).toBe(3);
    expect(submitted.ok && submitted.value.expectedVersion).toBe(3);
    expect(submitted.ok ? submitted.value.requestId : undefined).toBe(
      first.ok ? first.value.requestId : undefined,
    );
    expect(submitted.ok && submitted.value.input).toMatchObject({
      title: 'Помыть полы завтра',
    });
  });

  test('в снимок идут новый экран и новая ревизия, прочее — прежнее', () => {
    const before = interrupted();

    const json = before.moved(9, 7).toJSON();

    expect(json).toEqual({
      ...before.toJSON(),
      screen: 9,
      target: { kind: 'action', action: 'create', revision: 7 },
    });
  });
});

describe('Wizard.choose — множественный выбор нажатием', () => {
  /** Курсор — «Дни»: набор пуст. */
  const days = (...chosen: string[]): Wizard => {
    const wizard = atDays();
    for (const value of chosen) wizard.choose('days', value);
    return wizard;
  };

  const chosen = (wizard: Wizard, name = 'days') =>
    fieldOf(wizard.form(), name).value;

  test('нажатие добавляет вариант в набор: курсор стоит, ход — «на месте»', () => {
    const wizard = days();

    const move = wizard.choose('days', 'mon');

    expect(move).toEqual(MOVED);
    expect(at(wizard)).toBe('days');
    expect(chosen(wizard)).toEqual(['mon']);
  });

  test('следующее нажатие дополняет набор, а не заменяет его', () => {
    const wizard = days('mon');

    wizard.choose('days', 'wed');

    expect(chosen(wizard)).toEqual(['mon', 'wed']);
  });

  test('повторное нажатие снимает вариант; пустой набор — значения нет', () => {
    const wizard = days('mon', 'wed');

    wizard.choose('days', 'mon');
    expect(chosen(wizard)).toEqual(['wed']);
    wizard.choose('days', 'wed');

    expect(chosen(wizard)).toBeUndefined();
    expect(at(wizard)).toBe('days');
  });

  test('порядок значений — порядок вариантов, а не нажатий', () => {
    const wizard = days('fri', 'mon', 'wed');

    expect(chosen(wizard)).toEqual(['mon', 'wed', 'fri']);
  });

  test('страница вариантов при нажатии не меняется', () => {
    const wizard = days();
    wizard.page(2);

    wizard.choose('days', 'fri');

    expect(wizard.shownPage()).toBe(2);
  });

  test('на пределе невыбранный вариант — отказ `many`, набор прежний, замечания нет', () => {
    const wizard = days('mon', 'wed', 'fri');

    const move = wizard.choose('days', 'tue');

    expect(move).toEqual(refused(FORM_TEXTS.many(3)));
    expect(chosen(wizard)).toEqual(['mon', 'wed', 'fri']);
    expect(fieldOf(wizard.form(), 'days').issues).toEqual([]);
  });

  test('на пределе выбранный вариант снимается: освободилось место — другой добавляется', () => {
    const wizard = days('mon', 'wed', 'fri');

    expect(wizard.choose('days', 'wed')).toEqual(MOVED);
    expect(wizard.choose('days', 'tue')).toEqual(MOVED);

    expect(chosen(wizard)).toEqual(['mon', 'tue', 'fri']);
  });

  test('набор сверх предела (текстом «1 3 5 7»): невыбранный отказ, выбранный снимается; в пределе «След.» проходит', () => {
    const wizard = days();
    wizard.answer('1 3 5 7');
    expect(wizard.next()).toEqual(refused(FORM_TEXTS.many(3)));

    expect(wizard.choose('days', 'tue')).toEqual(refused(FORM_TEXTS.many(3)));
    expect(wizard.choose('days', 'sun')).toEqual(MOVED);

    expect(chosen(wizard)).toEqual(['mon', 'wed', 'fri']);
    expect(wizard.next()).toEqual(MOVED);
    expect(at(wizard)).toBe('dueOn');
  });

  test('ниже минимума «След.» отказывает причиной `few`; набрано минимум — проходит; снято — снова отказ', () => {
    const wizard = started('team');
    wizard.answer('Отряд');

    wizard.choose('members', 'm2');
    expect(wizard.next()).toEqual(refused(FORM_TEXTS.few(2)));
    wizard.choose('members', 'm3');
    wizard.choose('members', 'm2');

    expect(chosen(wizard, 'members')).toEqual(['m3']);
    expect(wizard.next()).toEqual(refused(FORM_TEXTS.few(2)));
    wizard.choose('members', 'm2');
    expect(wizard.next()).toEqual(MOVED);
    expect(at(wizard)).toBe('итог');
  });

  test('М=1: переключение не двигает курсор, «След.» — отправка, вход — набор в порядке вариантов', () => {
    const wizard = started('week');

    expect(wizard.choose('days', 'wed')).toEqual(MOVED);
    expect(wizard.choose('days', 'mon')).toEqual(MOVED);
    expect(at(wizard)).toBe('days');
    expect(wizard.next()).toEqual(SEND);

    const submitted = wizard.submit();
    expect(submitted.ok && submitted.value.input).toEqual({
      days: ['mon', 'wed'],
    });
  });

  test('М=1: на пустом наборе «След.» отказывает «Заполните: Дни»', () => {
    const wizard = started('week');

    expect(wizard.next()).toEqual(refused('Заполните: Дни'));
  });
});

describe('Wizard.choose — значение кнопки, которого нет среди нынешних вариантов (D-UI-136)', () => {
  test('одиночный выбор: отказ «Этот шаг уже пройден…», значение не записано, курсор на месте', () => {
    const wizard = started();
    wizard.answer('Помыть полы');

    const move = wizard.choose('priority', 'ghost');

    expect(move).toEqual(refused(WIZARD_TEXTS.gone));
    expect(at(wizard)).toBe('priority');
    expect(fieldOf(wizard.form(), 'priority').value).toBeUndefined();
    expect(fieldOf(wizard.form(), 'priority').issues).toEqual([]);
  });

  test('набор: отказ, набор прежний, замечания у поля нет', () => {
    const wizard = atDays();
    wizard.choose('days', 'mon');

    const move = wizard.choose('days', 'ghost');

    expect(move).toEqual(refused(WIZARD_TEXTS.gone));
    expect(fieldOf(wizard.form(), 'days').value).toEqual(['mon']);
    expect(fieldOf(wizard.form(), 'days').issues).toEqual([]);
    expect(at(wizard)).toBe('days');
  });

  test('значение есть среди вариантов: нажатие работает как прежде', () => {
    const wizard = atDays();

    expect(wizard.choose('days', 'tue')).toEqual(MOVED);
    expect(fieldOf(wizard.form(), 'days').value).toEqual(['tue']);
  });

  test('булево поле (вариантов у ядра нет): «Да» и «Нет» нажимаются как прежде', () => {
    const wizard = started('remind');

    expect(wizard.choose('urgent', true)).toEqual(MOVED);
    expect(fieldOf(wizard.form(), 'urgent').value).toBe(true);
  });
});

describe('Wizard — введённый секрет после круга через снимок (D-UI-136)', () => {
  const SECRET = 'S3cr3t-Pass-9Q';

  /** Правка: название изменено, необязательный код доступа введён, курсор на итоге. */
  const editedWithSecret = (): Wizard => {
    const wizard = started('edit');
    wizard.answer('Новое название');
    for (let step = 0; step < 4; step++) wizard.next();
    wizard.answer(SECRET);
    return wizard;
  };

  test('без круга: итог, отправка проходит со значением секрета (характеризация)', () => {
    const wizard = editedWithSecret();

    const submitted = wizard.submit();

    expect(at(wizard)).toBe('итог');
    expect(submitted.ok && submitted.value.input).toMatchObject({
      title: 'Новое название',
      accessCode: SECRET,
    });
  });

  test('после круга: отправка отказывает «Введи заново: Код доступа», курсор — на поле секрета, вызова нет', () => {
    const restored = viaJson(editedWithSecret());

    const submitted = restored?.submit();

    expect(submitted?.ok).toBe(false);
    expect(!submitted?.ok && submitted?.error.reason).toBe(
      FORM_TEXTS.reenter('Код доступа'),
    );
    expect(restored && at(restored)).toBe('accessCode');
  });

  test('после круга секрет введён заново: отправка проходит со значением, курсор — итог', () => {
    const restored = viaJson(editedWithSecret());
    restored?.submit();

    const move = restored?.answer(SECRET);
    const submitted = restored?.submit();

    expect(move).toEqual(MOVED);
    expect(restored && at(restored)).toBe('итог');
    expect(submitted?.ok && submitted.value.input).toMatchObject({
      title: 'Новое название',
      accessCode: SECRET,
    });
    expect(JSON.stringify(restored?.toJSON())).not.toContain(SECRET);
  });
});

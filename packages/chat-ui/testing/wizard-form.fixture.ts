import { F } from 'dmg-core';
import {
  type ActionEditing,
  type ActionField,
  ActionInput,
  type AddressJson,
  type Choice,
  type FormField,
  fieldHint,
  fieldLong,
  fieldWhen,
  InputForm,
  type Place,
} from 'dmg-ui';
import * as v from 'valibot';

// Формовая часть примеров мастера чата (D-UI-136): учебная форма «Заявка» —
// создание, правка с секретом и версией, форма из одного поля, форма с
// условным полем и короткая форма «Срочно/Когда». Только входы и фабрики
// `InputForm`: экран и беседа — фикстуры тестов беседы. Тексты замечаний схем
// заданы здесь явно, чтобы тесты не зависели от текстов valibot.

/** Зона места: Уральск, UTC+5 — `12.12.2026 09:30` это `04:30Z`. */
export const TIME_ZONE = 'Asia/Oral';

/** Место показа итога. */
export const PLACE: Place = { timeZone: TIME_ZONE, locale: 'ru-RU' };

export const PRIORITIES: readonly Choice[] = [
  { value: 'normal', label: 'Обычный' },
  { value: 'urgent', label: 'Срочный' },
];

/** Семь дней недели: значение — код, подпись — сокращение. */
export const DAYS: readonly Choice[] = [
  { value: 'mon', label: 'Пн' },
  { value: 'tue', label: 'Вт' },
  { value: 'wed', label: 'Ср' },
  { value: 'thu', label: 'Чт' },
  { value: 'fri', label: 'Пт' },
  { value: 'sat', label: 'Сб' },
  { value: 'sun', label: 'Вс' },
];

export const KINDS: readonly Choice[] = [
  { value: 'person', label: 'Человек' },
  { value: 'org', label: 'Компания' },
];

export const MODES: readonly Choice[] = [
  { value: 'now', label: 'Сейчас' },
  { value: 'later', label: 'Позже' },
];

export const TEXTS = {
  /** Замечание схемы «Срок»: мусор вместо даты и времени. */
  dueOn: 'Укажи дату и время',
  /** Замечание схемы «Часть»: не число. */
  partType: 'Введи число',
  /** Замечание схемы «Часть»: больше предела. */
  partMax: 'Не больше 99',
  /** Замечание схемы «Название»: длиннее предела. */
  titleMax: 'Не длиннее 80 символов',
  /** Замечание схемы «Организация» пустой строки. */
  org: 'Нужно название',
} as const;

const TITLE = v.pipe(
  v.string(),
  v.nonEmpty(),
  v.maxLength(80, TEXTS.titleMax),
  v.title('Название'),
  fieldHint('Коротко: что нужно сделать'),
  v.examples(['Помыть полы']),
);

const PRIORITY = v.pipe(v.picklist(['normal', 'urgent']), v.title('Приоритет'));

const DAYS_FIELD = v.pipe(
  v.array(v.picklist(['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'])),
  v.minLength(1),
  v.maxLength(3),
  v.title('Дни'),
);

const DUE_ON = v.pipe(
  v.string(),
  v.isoTimestamp(TEXTS.dueOn),
  v.title('Срок'),
  fieldHint('Когда задача должна быть готова'),
);

const COMMENT = v.optional(
  v.pipe(v.string(), v.maxLength(1000), v.title('Комментарий'), fieldLong()),
);

/** Создание заявки: пять полей, три обязательных скаляра/выбора и набор. */
export const CreateInput = v.object({
  title: TITLE,
  priority: PRIORITY,
  days: DAYS_FIELD,
  dueOn: DUE_ON,
  comment: COMMENT,
});

/** Правка заявки: те же поля и необязательный секрет — код доступа. */
export const EditInput = v.object({
  title: TITLE,
  priority: PRIORITY,
  days: DAYS_FIELD,
  dueOn: DUE_ON,
  comment: COMMENT,
  accessCode: v.optional(v.pipe(F.secret(v.string()), v.title('Код доступа'))),
});

/** Подпись варианта длиннее предела кнопки: 66 графем и больше. */
export const LONG_LABEL =
  'Очень длинная подпись участника, которая не помещается в кнопку мессенджера';

/** Двадцать пять участников: первый — с длинной подписью, остальные — `Участник N`. */
export const MEMBERS: readonly Choice[] = Array.from(
  { length: 25 },
  (_, i) => ({
    value: `m${i + 1}`,
    label: i === 0 ? LONG_LABEL : `Участник ${i + 1}`,
  }),
);

/** Вход «Дни недели»: единственное поле — набор из семи вариантов, от 1 до 3. */
export const WeekInput = v.object({
  days: v.pipe(
    v.array(v.picklist(['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'])),
    v.minLength(1),
    v.maxLength(3),
    v.title('Дни'),
  ),
});

/** Вход «Команда»: название и набор из двадцати пяти участников, от 2 до 3. */
export const TeamInput = v.object({
  title: v.pipe(v.string(), v.nonEmpty(), v.title('Название')),
  members: v.pipe(
    v.array(v.picklist(MEMBERS.map((member) => String(member.value)))),
    v.minLength(2),
    v.maxLength(3),
    v.title('Состав'),
  ),
});

/** Один шаг: целое от 1 до 99. */
export const JumpToInput = v.object({
  part: v.pipe(
    v.number(TEXTS.partType),
    v.integer(TEXTS.partType),
    v.minValue(1, 'Не меньше 1'),
    v.maxValue(99, TEXTS.partMax),
    v.title('Часть'),
  ),
});

/** Условные поля: «Организация» и «Сайт» видны, только когда вид — компания. */
export const LeadInput = v.object({
  kind: v.pipe(v.picklist(['person', 'org']), v.title('Вид')),
  org: v.optional(
    v.pipe(
      v.string(),
      v.nonEmpty(TEXTS.org),
      v.title('Организация'),
      fieldWhen({ field: 'kind', in: ['org'] }),
    ),
  ),
  note: v.optional(v.pipe(v.string(), v.title('Заметка'))),
  site: v.optional(
    v.pipe(
      v.string(),
      v.title('Сайт'),
      fieldWhen({ field: 'kind', in: ['org'] }, { optional: true }),
    ),
  ),
});

/** Условное поле при единственном безусловном: «Дата» видна при «Позже». */
export const SlotInput = v.object({
  mode: v.pipe(v.picklist(['now', 'later']), v.title('Отправка')),
  at: v.optional(
    v.pipe(
      v.string(),
      v.isoDate('Дата в виде ГГГГ-ММ-ДД'),
      v.title('Дата'),
      fieldWhen({ field: 'mode', in: ['later'] }),
    ),
  ),
});

/** Два поля, как `taskCard.remind` примера: булево и дата. */
export const RemindInput = v.object({
  urgent: v.pipe(v.boolean(), v.title('Срочно')),
  remindOn: v.pipe(
    v.string(),
    v.isoDate('Дата в виде ГГГГ-ММ-ДД'),
    v.title('Когда'),
    fieldHint('День напоминания'),
    v.examples(['2026-12-31']),
  ),
});

/** Что код экрана добавляет к описанию схемы при сборке полей входа. */
export type WizardFormSetup = {
  readonly initial?: Readonly<Record<string, unknown>>;
  readonly assigned?: readonly string[];
  readonly choices?: Readonly<Record<string, readonly Choice[]>>;
  readonly editing?: ActionEditing;
};

/** Поля входа, как их отдаёт `ScreenLogic.fields`: схема, варианты, начальные. */
export const fieldsOf = (
  input: ActionInput,
  setup: WizardFormSetup = {},
): readonly ActionField[] =>
  input.fields().map((field) => {
    const choices = setup.choices?.[field.name];
    const { initial } = setup;
    return {
      ...field,
      ...(choices === undefined
        ? {}
        : {
            kind:
              field.kind === 'choices'
                ? ('choices' as const)
                : ('choice' as const),
            choices,
          }),
      ...(initial !== undefined && field.name in initial
        ? { initial: initial[field.name] }
        : {}),
      ...(setup.assigned?.includes(field.name) ? { assigned: true } : {}),
    };
  });

/** Генератор `requestId`: `r-1`, `r-2`, … — новая форма берёт следующий. */
export const counter = (): (() => string) => {
  let n = 0;
  return () => `r-${++n}`;
};

const CHOICES = { priority: PRIORITIES, days: DAYS };

const CREATE = new ActionInput(CreateInput);
const EDIT = new ActionInput(EditInput);
const JUMP_TO = new ActionInput(JumpToInput);
const LEAD = new ActionInput(LeadInput);
const SLOT = new ActionInput(SlotInput);
const REMIND = new ActionInput(RemindInput);
const WEEK = new ActionInput(WeekInput);
const TEAM = new ActionInput(TeamInput);

/** Начальные значения правки: запись версии 3, секрет задан на сервере. */
export const EDIT_INITIAL = {
  title: 'Помыть полы',
  priority: 'normal',
  days: ['mon'],
  dueOn: '2026-12-12T04:30:00.000Z',
  comment: 'Позвонить в управляющую компанию',
} as const;

/** Версия записи, с которой начата правка. */
export const EDIT_VERSION = 3;

/** Создание заявки: пустая форма, зона Уральска, `requestId` — `r-1`. */
export const createForm = (): InputForm =>
  InputForm.of(CREATE, {
    fields: fieldsOf(CREATE, { choices: CHOICES }),
    requestIds: counter(),
    timeZone: TIME_ZONE,
  });

/**
 * Правка заявки: начальные значения, версия — `EDIT_VERSION`; секрет задан на
 * сервере, если не сказано иное.
 */
export const editForm = (secretAssigned = true): InputForm =>
  InputForm.of(EDIT, {
    fields: fieldsOf(EDIT, {
      choices: CHOICES,
      initial: EDIT_INITIAL,
      assigned: secretAssigned ? ['accessCode'] : [],
    }),
    editing: { version: EDIT_VERSION },
    requestIds: counter(),
    timeZone: TIME_ZONE,
  });

/** Форма из одного поля: число 1…99. */
export const jumpForm = (): InputForm =>
  InputForm.of(JUMP_TO, {
    fields: fieldsOf(JUMP_TO),
    requestIds: counter(),
    timeZone: TIME_ZONE,
  });

/** Форма с условными «Организация» и «Сайт»: видны, когда «Вид» — компания. */
export const leadForm = (): InputForm =>
  InputForm.of(LEAD, {
    fields: fieldsOf(LEAD, { choices: { kind: KINDS } }),
    requestIds: counter(),
    timeZone: TIME_ZONE,
  });

/** Форма с одним безусловным полем: «Дата» открывается выбором «Позже». */
export const slotForm = (): InputForm =>
  InputForm.of(SLOT, {
    fields: fieldsOf(SLOT, { choices: { mode: MODES } }),
    requestIds: counter(),
    timeZone: TIME_ZONE,
  });

/** Форма из одного обязательного выбора `pick` с заданными вариантами. */
export const pickForm = (choices: readonly Choice[]): InputForm => {
  const input = new ActionInput(
    v.object({ pick: v.pipe(v.string(), v.title('Выбор')) }),
  );
  return InputForm.of(input, {
    fields: fieldsOf(input, { choices: { pick: choices } }),
    requestIds: counter(),
  });
};

/** Форма из одного числового выбора `level`: значение варианта — число. */
export const levelForm = (choices: readonly Choice[]): InputForm => {
  const input = new ActionInput(
    v.object({ level: v.pipe(v.number(), v.title('Уровень')) }),
  );
  return InputForm.of(input, {
    fields: fieldsOf(input, { choices: { level: choices } }),
    requestIds: counter(),
  });
};

/** Форма из одного набора: «Дни», семь вариантов, от 1 до 3. */
export const weekForm = (): InputForm =>
  InputForm.of(WEEK, {
    fields: fieldsOf(WEEK, { choices: { days: DAYS } }),
    requestIds: counter(),
  });

/** Форма «Команда»: название и набор из двадцати пяти участников, от 2 до 3. */
export const teamForm = (): InputForm =>
  InputForm.of(TEAM, {
    fields: fieldsOf(TEAM, { choices: { members: MEMBERS } }),
    requestIds: counter(),
  });

/** Короткая форма: «Срочно» (Да/Нет) и «Когда» (дата без времени). */
export const remindForm = (): InputForm =>
  InputForm.of(REMIND, {
    fields: fieldsOf(REMIND),
    requestIds: counter(),
    timeZone: TIME_ZONE,
  });

/**
 * Цель мастера: действие или локальное действие экрана на ревизии показа.
 * Структурно совпадает с `WizardTarget` — фикстура `src/` не импортирует.
 */
export type WizardFormTarget =
  | {
      readonly kind: 'action';
      readonly action: string;
      readonly revision: number;
    }
  | {
      readonly kind: 'local';
      readonly local: string;
      readonly revision: number;
    };

/** Построитель форм для восстановления мастера (структурно — `WizardFormFactory`). */
export type WizardFormsStub = {
  fromJson(
    address: AddressJson,
    to: WizardFormTarget,
    json: unknown,
  ): InputForm | undefined;
};

/** Адрес экрана «Заявка»: экран с параметрами, как в снимке беседы. */
export const ADDRESS: AddressJson = {
  screen: 'taskRequest',
  params: { id: 'req-1' },
};

/** Цель — действие экрана на ревизии показа 4. */
export const target = (action: string): WizardFormTarget => ({
  kind: 'action',
  action,
  revision: 4,
});

/** Цель — локальное действие экрана на ревизии показа 2. */
export const localTarget = (local: string): WizardFormTarget => ({
  kind: 'local',
  local,
  revision: 2,
});

/** Имена форм фикстуры: они же имена действий и локальных действий целей. */
export type WizardFormName =
  | 'create'
  | 'edit'
  | 'jumpTo'
  | 'lead'
  | 'remind'
  | 'slot'
  | 'team'
  | 'week';

const BUILDERS: Readonly<Record<WizardFormName, () => InputForm>> = {
  create: createForm,
  edit: () => editForm(),
  jumpTo: jumpForm,
  lead: leadForm,
  remind: remindForm,
  slot: slotForm,
  team: teamForm,
  week: weekForm,
};

const INPUTS: ReadonlyMap<string, ActionInput> = new Map<string, ActionInput>([
  ['create', CREATE],
  ['edit', EDIT],
  ['jumpTo', JUMP_TO],
  ['lead', LEAD],
  ['remind', REMIND],
  ['slot', SLOT],
  ['team', TEAM],
  ['week', WEEK],
]);

/** Имя действия или локального действия цели. */
const nameOf = (to: WizardFormTarget): string =>
  to.kind === 'action' ? to.action : to.local;

/**
 * Построитель форм для `Wizard.from`: по имени цели — схема входа, зона места;
 * `InputForm.fromJson` не принял — `undefined`. Каждый вызов — новая форма
 * со своим `requestId`, как `WizardForms` беседы.
 */
export const wizardForms = (): WizardFormsStub => ({
  fromJson(_address, to, json) {
    const input = INPUTS.get(nameOf(to));
    if (input === undefined) return undefined;
    const restored = InputForm.fromJson(json, input, {
      timeZone: TIME_ZONE,
      requestIds: counter(),
    });
    return restored.ok ? restored.value : undefined;
  },
});

/** Новая форма по имени действия — как строит её `WizardForms` беседы. */
export const formOf = (name: WizardFormName): InputForm => BUILDERS[name]();

/** Поле формы по имени; нет поля — ошибка теста. */
export const fieldOf = (form: InputForm, name: string): FormField => {
  const found = form.fields().find((field) => field.name === name);
  if (found === undefined) throw new Error(`в форме нет поля ${name}`);
  return found;
};

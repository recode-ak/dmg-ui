import { InputForm } from '../src/form/input-form';
import type { FormField } from '../src/form/input-form.types';
import type { InputSchema } from '../src/manifest/screen-def.types';
import type { Place } from '../src/screen/action-context.types';
import type { ActionInput } from '../src/screen/action-input';
import type { ActionField } from '../src/screen/action-input.types';
import type { Choice } from '../src/screen/screen-code.types';

// Стенд тестов ядра формы: поля входа собираются так же, как это делает
// `ScreenLogic.fields` — описание схемы, варианты кода, начальные значения.
// Помощники — функции теста, а не API: состояния у стенда нет. Внутренний
// помощник тестов ядра.

/** Что код экрана добавляет к описанию схемы при сборке полей. */
export type FormSetup = {
  readonly initial?: Readonly<Record<string, unknown>>;
  readonly assigned?: readonly string[];
  readonly choices?: Readonly<Record<string, readonly Choice[]>>;
  readonly editing?: { readonly version?: number };
};

/** Место показа итога: русский язык и зона Уральска. */
export const PLACE: Place = { timeZone: 'Asia/Oral', locale: 'ru-RU' };

/**
 * Поля входа, как их отдаёт `ScreenLogic.fields`: описание схемы, варианты
 * кода (у `choices` вид сохраняется, у прочих — `choice`), начальное, assigned.
 */
export const fieldsOf = <S extends InputSchema>(
  input: ActionInput<S>,
  setup: FormSetup = {},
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

/** Генератор `requestId`: `r-1`, `r-2`, … */
export const counter = () => {
  let n = 0;
  return () => `r-${++n}`;
};

export const formOf = <S extends InputSchema>(
  input: ActionInput<S>,
  setup: FormSetup = {},
) =>
  InputForm.of(input, {
    fields: fieldsOf(input, setup),
    ...(setup.editing === undefined ? {} : { editing: setup.editing }),
    requestIds: counter(),
  });

/** Поле формы по имени; нет поля — ошибка теста. */
export const fieldOf = (form: InputForm, name: string): FormField => {
  const found = form.fields().find((field) => field.name === name);
  if (found === undefined) throw new Error(`в форме нет поля ${name}`);
  return found;
};

/** Имена видимых полей в порядке формы. */
export const visibleOf = (form: InputForm): string[] =>
  form
    .fields()
    .filter((field) => field.visible)
    .map((field) => field.name);

/** Первая причина блокировки текстом: `reason()` готовности. */
export const reasonOf = (form: InputForm) => form.readiness().reason();

/** Виды причин блокировки по порядку. */
export const kindsOf = (form: InputForm) =>
  form.readiness().reasons.map((reason) => reason.kind);

/** Строка итога по имени поля; нет строки — ошибка теста. */
export const rowOf = (form: InputForm, name: string, place = PLACE) => {
  const row = form.summary(place).find((item) => item.name === name);
  if (row === undefined) throw new Error(`в итоге нет поля ${name}`);
  return row;
};

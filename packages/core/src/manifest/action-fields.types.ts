import type { FieldMeaningJson } from 'dmg-core';
import type * as v from 'valibot';
import type { ActionSpec, InputSchemaOf } from './screen-def.types';

/**
 * Правка поля формы действия поверх поля входа UC: `meaning` — смысл уровня
 * экрана (главнее смысла UC и сущности по ключам), `schema` — своя схема
 * вместо поля UC (тип и проверка — её), `show` — метки показа
 * (`fieldLong`, `fieldLayout`, `fieldWhen`). Хотя бы один ключ кроме `name`.
 */
export type ActionFieldEdit = {
  readonly name: string;
  readonly meaning?: FieldMeaningJson;
  readonly schema?: v.GenericSchema;
  readonly show?: readonly v.GenericMetadata[];
};

/**
 * Поля формы действия из входа UC: `'all'` — все поля в порядке входа,
 * список — выбранные в порядке списка, имя или правка поля.
 */
export type ActionFieldsSpec = 'all' | readonly (string | ActionFieldEdit)[];

/** Поля входа UC действия; вход не объект полей — `never`. */
type UcEntriesOf<U> = U extends {
  readonly input: { readonly entries: infer E extends v.ObjectEntries };
}
  ? E
  : never;

/** Имя поля из элемента списка `fields`. */
type FieldNameOf<F> = F extends string
  ? F
  : F extends { readonly name: infer N extends string }
    ? N
    : never;

/** Схема поля из элемента списка: своя схема правки или поле входа UC. */
type FieldSchemaOf<F, E extends v.ObjectEntries> = F extends {
  readonly schema: infer S extends v.GenericSchema;
}
  ? S
  : E[FieldNameOf<F> & keyof E];

/** Поля формы по списку `fields`: имя → схема; `'all'` — поля входа UC. */
type FormEntriesOf<L, E extends v.ObjectEntries> = L extends readonly unknown[]
  ? { readonly [F in L[number] as FieldNameOf<F>]: FieldSchemaOf<F, E> }
  : E;

/**
 * Схема входа действия по спеке: с `fields` — объект выбранных полей входа UC
 * (у правки со `schema` — её схема), иначе — `input` спеки. Метки `meaning` и
 * `show` вход и выход схемы поля не меняют (`v.metadata`), поэтому в тип не
 * входят.
 */
export type ActionInputOf<A extends ActionSpec> = A extends {
  readonly fields: infer L;
  readonly uc: infer U;
}
  ? v.ObjectSchema<FormEntriesOf<L, UcEntriesOf<U>>, undefined>
  : InputSchemaOf<A>;

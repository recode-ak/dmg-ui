import type * as v from 'valibot';
import type { Refusal } from '../runtime/outcome.types';
import type { FieldIssue } from '../schema/schema-check.types';
import type { ActionField, InputRejection } from '../screen/action-input.types';
import type { ActionEditing } from '../screen/screen-code.types';
import type { FORM_FIELD } from './input-form.const';

/** Значение поля, которое собрала форма: только данные JSON. */
export type FormValue = string | number | boolean | readonly string[];

/**
 * Откуда значение поля: начальное, введённое человеком, очищенное в правке
 * (уходит `null`) или пусто.
 */
export type FormValueSource = 'initial' | 'entered' | 'cleared' | 'empty';

/**
 * Поле формы для канала: описание поля входа, текущее значение и то, что
 * выводится из состояния формы. Значения секрета здесь нет никогда.
 */
export type FormField = Omit<ActionField, 'assigned'> & {
  readonly value?: FormValue;
  readonly source: FormValueSource;
  readonly changed: boolean;
  /** Секрет задан на сервере или введён сейчас. */
  readonly assigned: boolean;
  /** Условие `fieldWhen` выполнено: поле видно, требуется и показывается. */
  readonly visible: boolean;
  /** Очистка доступна: у поля без `null` в правке — только когда значения нет. */
  readonly clearable: boolean;
  readonly issues: readonly string[];
};

/** Причина, по которой форма не готова к отправке. */
export type FormBlock =
  | { readonly kind: 'required'; readonly field: string }
  | { readonly kind: 'reenter'; readonly field: string }
  | { readonly kind: 'issue'; readonly field?: string; readonly text: string }
  | { readonly kind: 'unchanged' };

/** Отказ отправки: форма не готова или не проходит схему входа. */
export type FormBlocked = { readonly reasons: readonly FormBlock[] };

/** Вход действия, готовый к вызову UC: ключ повтора и версия правки. */
export type FormSubmission = {
  readonly input: Readonly<Record<string, unknown>>;
  readonly requestId: string;
  readonly expectedVersion?: number;
};

/** Состояние формы, из которого создаётся экземпляр. */
export type FormState = {
  readonly requestId: string;
  readonly fields: readonly ActionField[];
  readonly values: Readonly<Record<string, FormValue>>;
  readonly entered: readonly string[];
  /** Введённые секреты после перезапуска: имя без значения, ввод нужен заново. */
  readonly reenter: readonly string[];
  /** Очищенные в правке поля: во вход уходят `null`. */
  readonly cleared: readonly string[];
  readonly issues: readonly FieldIssue[];
  readonly editing: ActionEditing | undefined;
};

/** Вход `InputForm.of`: готовые поля действия и режим работы. */
export type FormSpec = {
  readonly fields: readonly ActionField[];
  readonly editing?: ActionEditing;
  /** Генератор ключа черновика; по умолчанию — случайный UUID. */
  readonly requestIds?: () => string;
  /**
   * Зона для ввода `timestamp`; без неё текст момента не разбирается и
   * остаётся строкой — его отвергнет схема.
   */
  readonly timeZone?: string;
};

/** Вход `InputForm.fromJson`: зона ввода и генератор ключа нового черновика. */
export type FormJsonSpec = {
  readonly timeZone?: string;
  readonly requestIds?: () => string;
};

/** Вход `InputForm.rebase`: свежие поля действия и обновлённый режим правки. */
export type FormRebaseSpec = {
  readonly fields: readonly ActionField[];
  readonly editing?: ActionEditing;
};

/** Разобранное поле черновика до свёртки `when`. */
export type FormFieldJson = v.InferOutput<typeof FORM_FIELD>;

/** Сохраняемое состояние формы; версия формата своя, не снимка беседы. */
export type FormJson = {
  readonly form: 1;
  readonly requestId: string;
  readonly editing?: ActionEditing;
  readonly fields: readonly ActionField[];
  readonly values: Readonly<Record<string, FormValue>>;
  readonly entered: readonly string[];
  /** Имена введённых секретов без значений; у старого черновика ключа нет. */
  readonly secrets?: readonly string[];
  /** Очищенные поля; у старого черновика ключа нет — читается как пусто. */
  readonly cleared?: readonly string[];
  readonly issues: readonly FieldIssue[];
};

/** Строка итога формы: подпись, текст «Подпись: значение» и признак изменения. */
export type SummaryRow = {
  readonly name: string;
  readonly label: string;
  readonly text: string;
  readonly changed: boolean;
};

/** Итог очистки поля: отказ в правке несёт текст причины. */
export type FormClearResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: string };

/** Отказ сервера: замечания схемы или отказ действия. */
export type FormRejection = InputRejection | { readonly refusal: Refusal };

/** Почему черновик не возобновлён. */
export type FormJsonError = { readonly reason: string };

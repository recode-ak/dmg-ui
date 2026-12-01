/** Состояние чипа шага: замечание, текущий, правка, заполнено, пусто. */
export type StepChipState =
  | 'current'
  | 'issue'
  | 'changed'
  | 'filled'
  | 'empty';

/** Чип шага: имя поля, подпись, состояние и текст «Шаг N/M: подпись». */
export type StepChip = {
  readonly name: string;
  readonly label: string;
  readonly state: StepChipState;
  readonly text: string;
};

/** Итог шага вперёд: шаг сдвинулся или это последний видимый шаг. */
export type StepNextResult =
  | { readonly ok: true; readonly last: boolean }
  | { readonly ok: false; readonly reason: string };

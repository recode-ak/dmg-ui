import type { InstanceView } from 'dmg-ui';
import { ChoiceList } from '../view/choice-list';
import type { AnyScreenPresenter } from '../view/view.types';

/** Разбор набранного номера: строка действия или номер вне списка. */
export type TypedChoiceHit =
  | {
      readonly kind: 'row';
      readonly action: string;
      readonly input: Readonly<Record<string, string | number | boolean>>;
    }
  | { readonly kind: 'missing'; readonly number: number };

/** Номер строки — до четырёх цифр; пробелы вокруг снимает `trim`. */
const NUMBER = /^\d{1,4}$/;

/**
 * Номер текстом (D-UI-159): свободный текст из одного числа на экране с
 * ровно одним доступным действием выбора, показанным номерами, — строка
 * этого номера. Нет такого действия, их больше одного или текст не число —
 * `undefined`: текст идёт основному действию, как раньше.
 * @see conversation-row-actions.test.ts
 */
export class TypedChoice {
  constructor(
    private readonly view: InstanceView,
    private readonly presenter: AnyScreenPresenter,
  ) {}

  of(text: string): TypedChoiceHit | undefined {
    const trimmed = text.trim();
    if (!NUMBER.test(trimmed)) return undefined;
    const numbered = this.view.actions.filter(
      (action) =>
        action.availability.kind === 'available' &&
        new ChoiceList(action, this.presenter.choice(action.name)).numbered(),
    );
    const [action] = numbered;
    if (action === undefined || numbered.length > 1) return undefined;
    const number = Number(trimmed);
    const row = new ChoiceList(action, 'numbers').at(number);
    const field = action.fields[0];
    if (row === undefined || field === undefined) {
      return { kind: 'missing', number };
    }
    return {
      kind: 'row',
      action: action.name,
      input: { [field.name]: row.value },
    };
  }
}

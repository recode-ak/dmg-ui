import type { BoundChoice, FieldBinding } from 'dmg-ui';
import type { PageForm } from 'dmg-ui/web-ui';
import type { PickModel } from './screen-model.types';
import type { ScreenSession } from './screen-session';

/**
 * Отправка формы экрана. Форма не готова — после отрисовки замечаний фокус в
 * первое поле с замечанием.
 * @see ./screen-acts.test.ts
 */
export const sendForm = async (
  session: Pick<ScreenSession, 'send'>,
  form: PageForm,
  element: Pick<Element, 'querySelector'>,
  drawn: () => Promise<unknown>,
): Promise<void> => {
  const outcome = await session.send(form);
  if (outcome?.kind !== 'incomplete') return;
  await drawn();
  element.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
};

/** Отметка строки: значение — в форму отметки, форма — в отправку. */
export const pickRow = (
  session: Pick<ScreenSession, 'send'>,
  { form, field, value }: PickModel,
): void => {
  form.form?.enter(field, value);
  void session.send(form);
};

/**
 * Свёрнутую форму раскрывает замечание; закрывает только человек — иначе блок
 * захлопнулся бы, пока замечание исправляют.
 */
export const unfold = (node: HTMLDetailsElement, open: boolean) => {
  const update = (next: boolean) => {
    if (next) node.open = true;
  };
  update(open);
  return { update };
};

/** Номер выбранного варианта списка; пусто — не выбрано. */
export const chosenIndex = (choices: readonly BoundChoice[] = []): string => {
  const index = choices.findIndex((choice) => choice.chosen);
  return index < 0 ? '' : String(index);
};

/** Выбор в списке: значение элемента — номер варианта, пусто — ничего. */
export const selectChoice = (binding: FieldBinding, index: string): void => {
  if (index === '') {
    binding.onInput('');
    return;
  }
  const choice = binding.choices?.[Number(index)];
  if (choice !== undefined) binding.onInput(choice.value);
};

/** Одиночный флажок «да/нет»: отмечен — первый вариант, снят — второй. */
export const flip = (binding: FieldBinding, checked: boolean): void => {
  const choice = binding.choices?.[checked ? 0 : 1];
  if (choice !== undefined) binding.onInput(choice.value);
};

/**
 * Флажок набора. Вариант сверх предела форма не примет: отметка возвращается
 * к тому, что было.
 */
export const toggleChoice = (
  binding: FieldBinding,
  choice: BoundChoice,
  box: HTMLInputElement,
): void => {
  binding.onToggle(choice.value);
  if (choice.blocked !== undefined) box.checked = choice.chosen;
};

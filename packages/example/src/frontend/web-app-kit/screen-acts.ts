import type { BoundChoice, FieldBinding } from 'dmg-ui';
import type { ModuleSendOutcome, PageForm, PageRowButton } from 'dmg-ui/web-ui';
import type { PickModel } from './screen-model.types';
import type { ScreenSession } from './screen-session';

/** Кто спросил: сюда «Отмена» возвращает фокус. */
const askers = new WeakMap<object, HTMLElement>();

/**
 * Спросившая кнопка: пока стоял вопрос, её убирали, и на странице она новая —
 * находится по своему `data-ask`.
 */
const asked = (
  asker: HTMLElement | undefined,
  area: Element | null,
): HTMLElement | undefined => {
  if (asker === undefined || area === null) return undefined;
  if (asker.isConnected && area.contains(asker)) return asker;
  const key = asker.dataset.ask;
  if (key === undefined) return undefined;
  return [...area.querySelectorAll<HTMLElement>('[data-ask]')].find(
    (found) => found.dataset.ask === key,
  );
};

/**
 * Нажата эта кнопка: «Отправляем» на ней — с задержкой. Занятая без отметки
 * перерисована или показана снова — ответа уже ждут, и надпись стоит сразу
 * (стиль приложения).
 */
const pressed = (button: HTMLElement | null) => {
  if (button !== null) button.dataset.pressed = '';
};

/** Область кнопки: переживает перерисовку экрана внутри себя. */
const areaOf = (from: Element) => from.closest('[data-region]');

/** Фокуса нет: нажатая кнопка исчезла, человек начинал бы страницу сначала. */
const lost = (area: Element): boolean => {
  const { activeElement, body } = area.ownerDocument;
  return activeElement === null || activeElement === body;
};

/**
 * Ответ на нажатие — в окно: вопрос получает фокус (браузер прокрутит к нему),
 * заметка и замечание экрана прокручиваются, а фокус берут, только если он
 * пропал (нет заметки — заголовок). Ушедшего самого не трогают. Перечитывание
 * само ничего не двигает.
 */
const reveal = async (
  session: object,
  outcome: ModuleSendOutcome | undefined,
  area: Element | null,
  asker: HTMLElement | null,
  drawn: () => Promise<unknown>,
): Promise<void> => {
  if (outcome === undefined) return;
  const asks = outcome.kind === 'confirm';
  if (asks && asker !== null) askers.set(session, asker);
  await drawn();
  if (asks) area?.querySelector<HTMLElement>('[data-question]')?.focus();
  else if (area !== null) {
    const answer = area.querySelector<HTMLElement>('[data-answer]');
    if (lost(area)) {
      const to = answer ?? area.querySelector<HTMLElement>('h1');
      to?.focus({ preventScroll: true });
    }
    answer?.scrollIntoView({ block: 'nearest' });
  }
};

/**
 * Отправка формы экрана. Форма не готова — после отрисовки замечаний фокус в
 * первое поле с замечанием.
 * @see ./screen-acts.test.ts
 */
export const sendForm = async (
  session: Pick<ScreenSession, 'send'>,
  form: PageForm,
  element: Pick<Element, 'querySelector' | 'closest'>,
  drawn: () => Promise<unknown>,
): Promise<void> => {
  const area = areaOf(element as Element);
  const asker = element.querySelector<HTMLElement>('button[type="submit"]');
  pressed(asker);
  const outcome = await session.send(form);
  if (outcome?.kind !== 'incomplete') {
    return reveal(session, outcome, area, asker, drawn);
  }
  await drawn();
  element.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
};

/** Кнопка строки. */
export const pressRow = async (
  session: Pick<ScreenSession, 'press'>,
  source: PageRowButton,
  from: HTMLElement,
  drawn: () => Promise<unknown>,
): Promise<void> => {
  const area = areaOf(from);
  pressed(from);
  const outcome = await session.press(source);
  await reveal(session, outcome, area, from, drawn);
};

/** «Проверить»: кнопка остаётся и держит фокус; исчезла — фокус на ответ. */
export const checkScreen = async (
  session: Pick<ScreenSession, 'check'>,
  from: HTMLElement,
  drawn: () => Promise<unknown>,
): Promise<void> => {
  const area = areaOf(from);
  const outcome = await session.check();
  await reveal(session, outcome, area, null, drawn);
};

/** «Да» вопросу. */
export const confirmYes = async (
  session: Pick<ScreenSession, 'confirm'>,
  from: HTMLElement,
  drawn: () => Promise<unknown>,
): Promise<void> => {
  const area = areaOf(from);
  pressed(from);
  const outcome = await session.confirm();
  await reveal(session, outcome, area, null, drawn);
};

/** «Отмена»: фокус — спросившей кнопке, а нет её — заголовку экрана. */
export const declineQuestion = async (
  session: Pick<ScreenSession, 'decline'>,
  from: HTMLElement,
  drawn: () => Promise<unknown>,
): Promise<void> => {
  const area = areaOf(from);
  if (!session.decline()) return;
  await drawn();
  const to =
    asked(askers.get(session), area) ?? area?.querySelector<HTMLElement>('h1');
  to?.focus();
};

/**
 * Отметка строки: значение — в форму отметки, форма — в отправку. Флажок на
 * время ответа не гаснет (иначе теряет фокус), поэтому повтор по той же строке
 * возвращает его как был.
 */
export const pickRow = (
  session: Pick<ScreenSession, 'send'>,
  { form, field, value, busy }: PickModel,
  box: Pick<HTMLInputElement, 'checked'>,
): void => {
  if (busy) {
    box.checked = !box.checked;
    return;
  }
  form.form?.enter(field, value);
  void session.send(form, value);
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

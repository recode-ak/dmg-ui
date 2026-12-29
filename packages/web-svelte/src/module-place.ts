import { type ModuleHolder, retryStays, type SlotState } from 'dmg-ui/web-ui';
import type { ModulePlaceNote, ModulePlaceTexts } from './module-place.types';

/**
 * Слова места по состоянию. «Повторить», ведущее к перезагрузке, без связи
 * недоступно: вместо страницы была бы ошибка браузера, а набранное вне
 * черновиков пропало бы.
 */
export const placeNote = (
  state: SlotState,
  texts: ModulePlaceTexts,
): ModulePlaceNote | undefined => {
  switch (state.status) {
    case 'empty':
    case 'shown':
      return undefined;
    case 'loading':
      return { text: texts.loading };
    case 'waiting':
      return {
        text: state.link === 'offline' ? texts.waiting : texts.signedOut,
      };
    case 'failed':
      return {
        text: state.reason === 'slow' ? texts.slow : texts.failed,
        retry: {
          disabled: !retryStays(state.reason) && state.link !== undefined,
        },
      };
  }
};

/** Узел модуля — свой ребёнок места: снят он, а не само место. */
export const childHolder = <Child extends { remove(): void }>(
  place: { append(node: NoInfer<Child>): void },
  create: () => Child,
): ModuleHolder<Child> => ({
  open: () => {
    const node = create();
    place.append(node);
    return node;
  },
  close: (node) => node.remove(),
});

/** Сколько кадров после «Повторить» ждать, куда вернуть фокус, — около пяти секунд. */
const FOCUS_FRAMES = 300;

/**
 * Фокус после «Повторить» без перезагрузки: кнопка исчезает вместе с отказом.
 * Переводится, только пока человек остался на ней или на `body`, — на первую
 * цель, что его берёт. `targets` — цели нынешнего места (заголовок модуля или
 * новая кнопка), они рисуются не сразу, поэтому `drawn` — кадр; `undefined` —
 * место уже показывает другое, ждать нечего.
 */
export const returnFocus = async (
  page: { readonly activeElement: unknown; readonly body: unknown },
  pressed: unknown,
  targets: () => Iterable<{ focus(): void }> | undefined,
  drawn: () => Promise<unknown>,
): Promise<void> => {
  for (let frame = 0; frame < FOCUS_FRAMES; frame += 1) {
    await drawn();
    const active = page.activeElement;
    if (active !== null && active !== page.body && active !== pressed) return;
    const found = targets();
    if (found === undefined) return;
    for (const target of found) {
      target.focus();
      if (page.activeElement === target) return;
    }
  }
};

import { RepeatPress } from 'dmg-ui/web-ui';

/** Нажатие по ним отправляет или вызывает действие. */
const CLICKED = 'button, input[type="submit"]';

/** Где зажатый Enter повторяет действие: кнопка или отправка формы из поля. */
const pressesByEnter = (target: Element): boolean =>
  target.tagName === 'BUTTON' ||
  (target.tagName === 'INPUT' &&
    !['checkbox', 'radio'].includes((target as HTMLInputElement).type));

/**
 * Гасит лишние нажатия на кнопках до любого обработчика модуля: один слушатель
 * захвата на окно — для Svelte, React, разметки без фреймворка и форм шапки.
 * @see ./press-guard.test.ts
 */
export const guardPresses = (
  browser: Pick<Window, 'addEventListener'>,
): void => {
  browser.addEventListener(
    'click',
    (event) => {
      const { detail } = event as MouseEvent;
      if (!(event.target as Element | null)?.closest?.(CLICKED)) return;
      if (!RepeatPress.extra({ kind: 'click', detail })) return;
      event.preventDefault();
      event.stopImmediatePropagation();
    },
    true,
  );
  browser.addEventListener(
    'keydown',
    (event) => {
      const { key, repeat } = event as KeyboardEvent;
      const target = event.target as Element | null;
      if (target === null || !pressesByEnter(target)) return;
      if (RepeatPress.extra({ kind: 'key', key, repeat })) {
        event.preventDefault();
      }
    },
    true,
  );
};

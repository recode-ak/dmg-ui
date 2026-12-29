import type { ModuleHolder, SlotState } from 'dmg-ui/web-ui';
import type { ModulePlaceNote, ModulePlaceTexts } from './module-place.types';

type Failure = Extract<SlotState, { status: 'failed' }>['reason'];

/** Отказы, где перезагрузка не нужна: код есть или ещё едет. */
const stays = (reason: Failure): boolean =>
  reason === 'crashed' || reason === 'slow';

/**
 * «Повторить» отказавшего места. Упавший модуль показывается заново: код уже
 * есть; едущий долго — ждём дальше. Иначе — перезагрузка страницы: браузер
 * помнит неудачный `import()` до неё, а новый выпуск без неё не взять.
 */
export const retryModule = (
  reason: Failure,
  slot: { retry(): void },
  reload: () => void,
): void => {
  if (stays(reason)) slot.retry();
  else reload();
};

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
          disabled: !stays(state.reason) && state.link !== undefined,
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

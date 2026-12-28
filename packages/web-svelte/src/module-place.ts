import type { ModuleHolder, SlotState } from 'dmg-ui/web-ui';

type Failure = Extract<SlotState, { status: 'failed' }>['reason'];

/**
 * «Повторить» отказавшего места. Упавший модуль показывается заново: код уже
 * есть. Иначе — перезагрузка страницы: браузер помнит неудачный `import()` до
 * неё, а новый выпуск без неё не взять.
 */
export const retryModule = (
  reason: Failure,
  slot: { retry(): void },
  reload: () => void,
): void => {
  if (reason === 'crashed') slot.retry();
  else reload();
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

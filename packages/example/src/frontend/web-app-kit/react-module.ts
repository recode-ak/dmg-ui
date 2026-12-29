import {
  MODULE_CONTRACT,
  type ModuleCode,
  type ModuleGiven,
  type ModuleHost,
} from 'dmg-ui/web-ui';
import { createElement, type FunctionComponent } from 'react';
import { createRoot } from 'react-dom/client';
import type { RegionStore } from './region-store';
import type { StoreOf } from './store-of';

/** Что получает React-вид модуля. */
export type ReactViewProps = {
  readonly store: RegionStore;
  readonly given: ModuleGiven;
  readonly host: ModuleHost;
};

/** Корень React — то из него, чем пользуется адаптер. */
export type RootOf = (
  target: HTMLElement,
  options: { onUncaughtError(error: unknown): void },
) => {
  render(node: ReturnType<typeof createElement>): void;
  unmount(): void;
};

/**
 * React-компонент → код модуля. Бросок отрисовки и эффектов вида React
 * отдаёт корню — дальше `host.failed`; обработчик события — нет. Корень
 * сообщает из середины отрисовки, а снимать его там нельзя: отказ уходит
 * следующим ходом.
 */
export const reactModule = (
  View: FunctionComponent<ReactViewProps>,
  storeAt: StoreOf,
  rootOf: RootOf = createRoot,
): ModuleCode<HTMLElement> => ({
  contract: MODULE_CONTRACT,
  show(target, given, host) {
    const store = storeAt(given);
    const root = rootOf(target, {
      onUncaughtError: (error) => queueMicrotask(() => host.failed(error)),
    });
    const render = (next: ModuleGiven) =>
      root.render(createElement(View, { store, given: next, host }));
    render(given);
    return { update: render, remove: () => root.unmount() };
  },
});

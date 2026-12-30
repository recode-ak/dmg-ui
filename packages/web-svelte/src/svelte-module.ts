import type { ModuleCode, ModuleGiven, ModuleHost } from 'dmg-ui/web-ui';
import { type Component, mount, unmount } from 'svelte';
import Frame from './Frame.svelte';
import type { ModuleViewProps } from './module-place.types';
import { mountedModule } from './mounted-module';

/** Рамка как компонент с методом `update`: тип рамки из `.svelte` сверяется здесь. */
const FrameComponent: Component<
  {
    // biome-ignore lint/suspicious/noExplicitAny: вид со своими props; их сверяет `svelteModule`
    view: Component<any>;
    extra: object;
    first: ModuleGiven;
    host: ModuleHost;
  },
  { update(given: ModuleGiven): void }
> = Frame;

/**
 * Svelte-компонент → код модуля. Вид получает `given`, `host` и `props`;
 * новое `given` приходит в тот же экземпляр. Бросок отрисовки и эффектов вида
 * ловит рамка и отдаёт `host.failed`; обработчик события — нет.
 */
export const svelteModule = <Props extends object>(
  View: Component<Props & ModuleViewProps>,
  props?: Props,
): ModuleCode<HTMLElement> =>
  mountedModule(
    {
      mount: (target, frame) => mount(FrameComponent, { target, props: frame }),
      unmount: (app) => unmount(app as Record<string, unknown>),
    },
    View,
    props ?? {},
  );

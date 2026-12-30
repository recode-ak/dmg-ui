import type { ViewSource } from 'dmg-ui/web-ui';
import { createSubscriber } from 'svelte/reactivity';

/**
 * `ViewSource` → реактивное значение Svelte. Значение читается в момент
 * отрисовки, поэтому бросок вида от него ловит граница. Подписка на источник
 * одна на все чтения и живёт, пока читающие эффекты живы.
 */
export const sourceState = <T>(source: ViewSource<T>) => {
  const subscribe = createSubscriber((update) => {
    // Источник зовёт слушателя и сразу, внутри подписки, — это не перемена.
    let live = false;
    const stop = source.subscribe(() => {
      if (live) update();
    });
    live = true;
    return stop;
  });
  return {
    get current(): T {
      subscribe();
      return source.get();
    },
  };
};

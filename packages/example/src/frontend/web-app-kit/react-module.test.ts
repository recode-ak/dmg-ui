import { describe, expect, it } from 'bun:test';
import type { ModuleGiven, ModuleHost } from 'dmg-ui/web-ui';
import { reactModule } from './react-module';
import type { RegionStore } from './region-store';

const given = (href: string): ModuleGiven => ({
  app: {
    locale: 'ru',
    timeZone: 'UTC',
    theme: 'light',
    link: 'online',
    readOnly: false,
  },
  at: { kind: 'page', region: 'main', href },
});

const shown = () => {
  const renders: { type: unknown; props: unknown }[] = [];
  let unmounted = 0;
  let uncaught: ((error: unknown) => void) | undefined;
  const failed: unknown[] = [];
  const View = () => null;
  const store = {} as RegionStore;
  const host: ModuleHost = {
    id: 'module-1',
    go: () => {},
    failed: (error) => failed.push(error),
  };
  const view = reactModule(
    View,
    () => store,
    (_target, options) => {
      uncaught = options.onUncaughtError;
      return {
        render: (node) => renders.push(node),
        unmount: () => {
          unmounted += 1;
        },
      };
    },
  ).show({} as HTMLElement, given('/a'), host);
  return {
    view,
    View,
    store,
    renders,
    failed,
    throwInside: (error: unknown) => uncaught?.(error),
    unmounted: () => unmounted,
  };
};

describe('reactModule — адаптер React', () => {
  it('новое данное — тот же компонент в том же корне', () => {
    const { view, View, store, renders } = shown();

    view.update(given('/b'));

    expect(renders.map((node) => node.type)).toEqual([View, View]);
    expect(renders[1]?.props).toMatchObject({ store, given: given('/b') });
  });

  it('remove снимает корень', () => {
    const { view, unmounted } = shown();

    void view.remove();

    expect(unmounted()).toBe(1);
  });

  it('бросок отрисовки — host.failed следующим ходом', async () => {
    const { failed, throwInside } = shown();

    throwInside('сломалось');
    expect(failed).toEqual([]);
    await Promise.resolve();

    expect(failed).toEqual(['сломалось']);
  });
});

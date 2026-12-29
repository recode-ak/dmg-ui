import { describe, expect, it } from 'bun:test';
import type { ModuleGiven, ModuleHost } from 'dmg-ui/web-ui';
import { plainModule } from './plain-module';
import type { RegionStore } from './region-store';
import type { ScreenModel } from './region-store.types';

const stubStore = () => {
  let listener: (() => void) | undefined;
  let model = { note: 'первая' } as ScreenModel;
  const store = {
    get: () => model,
    subscribe: (next: () => void) => {
      listener = next;
      next();
      return () => {
        listener = undefined;
      };
    },
  } as unknown as RegionStore;
  return {
    store,
    change: (note: string) => {
      model = { note } as ScreenModel;
      listener?.();
    },
  };
};

const host = (failed: unknown[]): ModuleHost => ({
  id: 'module-1',
  go: () => {},
  failed: (error) => failed.push(error),
});

describe('plainModule — модуль без фреймворка', () => {
  it('рисует при показе и на смену области, после remove — нет', () => {
    const stub = stubStore();
    const drawn: (string | undefined)[] = [];
    const view = plainModule(
      () => stub.store,
      (_target, model) => drawn.push(model.note),
    ).show({} as HTMLElement, {} as ModuleGiven, host([]));

    stub.change('вторая');
    void view.remove();
    stub.change('третья');

    expect(drawn).toEqual(['первая', 'вторая']);
  });

  it('бросок отрисовки — host.failed', () => {
    const failed: unknown[] = [];
    const stub = stubStore();
    plainModule(
      () => stub.store,
      () => {
        throw 'сломалось';
      },
    ).show({} as HTMLElement, {} as ModuleGiven, host(failed));

    expect(failed).toEqual(['сломалось']);
  });
});

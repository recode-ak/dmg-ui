import { describe, expect, it } from 'bun:test';
import type {
  ModuleGiven,
  ModuleHost,
  ModulePage,
  ModuleRegion,
} from 'dmg-ui/web-ui';
import { plainModule } from './plain-module';

const stubPage = () => {
  let listener: ((region: ModuleRegion) => void) | undefined;
  const region = (note: string): ModuleRegion => ({
    state: { status: 'ready', note, refreshing: false, issues: [] },
    forms: { forms: [], links: [], rows: [] },
  });
  let current = region('первая');
  const page = {
    source: {
      get: () => current,
      subscribe: (next: (value: ModuleRegion) => void) => {
        listener = next;
        next(current);
        return () => {
          listener = undefined;
        };
      },
    },
  } as unknown as ModulePage;
  return {
    pages: { of: () => page },
    change: (note: string) => {
      current = region(note);
      listener?.(current);
    },
  };
};

const host = (failed: unknown[]): ModuleHost => ({
  id: 'module-1',
  go: () => {},
  keep: () => {},
  failed: (error) => failed.push(error),
});

describe('plainModule — модуль без фреймворка', () => {
  it('рисует при показе и на смену области, после remove — нет', () => {
    const stub = stubPage();
    const drawn: (string | undefined)[] = [];
    const view = plainModule(
      stub.pages,
      () => undefined,
      (_target, model) => drawn.push(model.note),
    ).show({} as HTMLElement, {} as ModuleGiven, host([]));

    stub.change('вторая');
    void view.remove();
    stub.change('третья');

    expect(drawn).toEqual(['первая', 'вторая']);
  });

  it('бросок отрисовки — host.failed', () => {
    const failed: unknown[] = [];
    const stub = stubPage();
    plainModule(
      stub.pages,
      () => undefined,
      () => {
        throw 'сломалось';
      },
    ).show({} as HTMLElement, {} as ModuleGiven, host(failed));

    expect(failed).toEqual(['сломалось']);
  });
});

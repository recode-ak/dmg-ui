import { describe, expect, it } from 'bun:test';
import { InputForm } from 'dmg-ui';
import type { ModulePage, ModuleRegion, PageForm } from 'dmg-ui/web-ui';
import * as v from 'valibot';
import { RegionStore } from './region-store';

const titleForm = (): InputForm =>
  InputForm.of(v.object({ title: v.pipe(v.string(), v.minLength(3)) }), {
    fields: [
      {
        name: 'title',
        label: 'Название',
        kind: 'string',
        required: true,
        secret: false,
      } as never,
    ],
  });

const page = (form: InputForm) => {
  const sent: string[] = [];
  let listener: (() => void) | undefined;
  let region: ModuleRegion = {
    state: {
      status: 'ready',
      address: { screen: 'set/mod/list', params: { page: 0 } },
      refreshing: false,
      issues: [],
    },
    forms: {
      forms: [
        {
          kind: 'action',
          name: 'create',
          key: 'r-1',
          label: 'Создать',
          description: '',
          primary: true,
          available: true,
          form,
        },
      ],
      links: [
        { name: 'a', label: 'Свой', link: 'https://example.org/a' },
        { name: 'b', label: 'Чужой', link: 'javascript:alert(1)' },
      ],
      rows: [],
    },
  };
  const port: ModulePage = {
    source: {
      get: () => region,
      subscribe: (next) => {
        listener = () => next(region);
        return () => {
          listener = undefined;
        };
      },
    },
    send: async (sending: PageForm) => {
      sending.form?.submit();
      sent.push(sending.name);
      return undefined;
    },
    press: async () => undefined,
    confirm: async () => undefined,
    open: async () => {},
    close: () => {},
  };
  return {
    port,
    sent,
    change: (next: Partial<ModuleRegion['state']>) => {
      region = { ...region, state: { ...region.state, ...next } };
      listener?.();
    },
  };
};

describe('RegionStore — модель области для вида', () => {
  it('тот же объект, пока область не менялась', () => {
    const store = new RegionStore(page(titleForm()).port, () => []);

    expect(store.get()).toBe(store.get());
    expect(store.get().screen).toBe('set/mod/list');
    expect(store.get().params).toEqual({ page: 0 });
  });

  it('смена области — новая модель и оповещение', () => {
    const stub = page(titleForm());
    const store = new RegionStore(stub.port, () => []);
    const first = store.get();
    let calls = 0;
    const stop = store.subscribe(() => {
      calls += 1;
    });

    stub.change({ note: 'заметка' });

    expect(calls).toBe(1);
    expect(store.get()).not.toBe(first);
    expect(store.get().note).toBe('заметка');
    stop();
  });

  it('ключ поля держится, пока жива форма, и новый у новой формы', () => {
    const stub = page(titleForm());
    const store = new RegionStore(stub.port, () => []);
    const key = store.get().forms[0]?.fields[0]?.key;
    stub.change({ note: 'перечитано' });
    expect(store.get().forms[0]?.fields[0]?.key).toBe(key);

    const other = new RegionStore(page(titleForm()).port, () => []);
    expect(other.get().forms[0]?.fields[0]?.key).not.toBe(key);
  });

  it('ввод ложится в форму, отправка неготовой — замечания видны', async () => {
    const stub = page(titleForm());
    const store = new RegionStore(stub.port, () => []);
    let calls = 0;
    store.subscribe(() => {
      calls += 1;
    });
    const field = store.get().forms[0]?.fields[0];
    if (field === undefined) throw new Error('нет поля');

    store.enter(field, 'ab');
    expect(store.get().forms[0]?.fields[0]?.value).toBe('ab');

    const form = store.get().forms[0];
    if (form === undefined) throw new Error('нет формы');
    await store.send(form);

    expect(stub.sent).toEqual(['create']);
    expect(store.get().forms[0]?.fields[0]?.issues.length).toBeGreaterThan(0);
    expect(calls).toBe(2);
  });

  it('небезопасный адрес ссылки не становится ссылкой', () => {
    const store = new RegionStore(page(titleForm()).port, () => []);

    expect(store.get().links).toEqual([
      { label: 'Свой', href: 'https://example.org/a' },
    ]);
  });

  it('строки данных — от видов экрана, только у готового вида с данными', () => {
    const stub = page(titleForm());
    const store = new RegionStore(stub.port, (screen, data) => [
      `${screen} ${JSON.stringify(data)}`,
    ]);
    expect(store.get().lines).toEqual([]);

    stub.change({ view: { data: { n: 1 } } as never });

    expect(store.get().lines).toEqual(['set/mod/list {"n":1}']);
  });
});

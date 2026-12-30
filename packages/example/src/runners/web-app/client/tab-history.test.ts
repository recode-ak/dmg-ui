import { describe, expect, it } from 'bun:test';
import type { PageBrowserWindow } from 'dmg-ui/web-ui';
import { TabHistory } from './tab-history';

const browser = () => {
  const location = { pathname: '/tasks', search: '?page=2' };
  const history = {
    state: null as unknown,
    pushed: 0,
    pushState(record: unknown, _title: string, _url: string) {
      this.pushed += 1;
      this.state = record;
    },
    replaceState(record: unknown, _title: string, url: string) {
      this.state = record;
      this.url = url;
    },
    url: '',
    back() {
      this.pushed -= 1;
    },
  };
  return { location, history, addEventListener: () => {} };
};

describe('TabHistory — история вкладки, с человеком которой расстаются', () => {
  it('forget: текущая запись без состояния, адрес прежний', () => {
    const fake = browser();
    const history = new TabHistory(fake as unknown as PageBrowserWindow);
    history.push('/tasks?page=2', 'состояние Анны');

    history.forget();

    expect(fake.history.state).toBeNull();
    expect(fake.history.url).toBe('/tasks?page=2');
  });

  it('после forget запоздавшая запись клиента состояние не возвращает', async () => {
    const fake = browser();
    const history = new TabHistory(fake as unknown as PageBrowserWindow);
    history.forget();

    history.replace('/tasks', 'состояние Анны');
    history.push('/tasks', 'состояние Анны');
    await history.back();

    expect(fake.history.state).toBeNull();
    expect(fake.history.pushed).toBe(0);
  });
});

describe('TabHistory — запись принадлежит человеку вкладки', () => {
  const made = () => browser() as unknown as PageBrowserWindow;

  it.each([
    ['свою запись читает', 'anna', 'anna', 'состояние'],
    ['чужую не читает: другой человек', 'anna', 'boris', null],
    ['чужую не читает: гость после выхода', 'anna', undefined, null],
    ['гость, который вошёл, своё сохраняет', undefined, 'anna', 'состояние'],
  ])('%s', (_name, writer, reader, record) => {
    const window = made();
    new TabHistory(window, writer).replace('/tasks', 'состояние');

    expect(new TabHistory(window, reader).current().record).toBe(record);
  });

  it('переход по записи отдаёт то же, что и текущая', () => {
    const fake = browser();
    const traversals: (() => void)[] = [];
    const window = {
      ...fake,
      addEventListener: (_type: string, handler: () => void) => {
        traversals.push(handler);
      },
    } as unknown as PageBrowserWindow;
    new TabHistory(window, 'anna').replace('/tasks', 'состояние');
    const read: unknown[] = [];
    new TabHistory(window, 'boris').onTraverse(({ record }) => {
      read.push(record);
    });

    for (const traversal of traversals) traversal();

    expect(read).toEqual([null]);
  });
});

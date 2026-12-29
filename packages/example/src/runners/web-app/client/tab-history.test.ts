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

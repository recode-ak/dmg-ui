import {
  PageBrowserHistory,
  type PageBrowserWindow,
  type PageHistoryEntry,
  type PageHistoryPort,
} from 'dmg-ui/web-ui';

/**
 * История вкладки, которая может проститься со своим человеком: запись хранит
 * состояние его экрана (выбор, шаг) и переживает перезагрузку.
 * @see ./tab-history.test.ts
 */
export class TabHistory implements PageHistoryPort {
  private readonly port: PageBrowserHistory;
  private forgotten = false;

  constructor(private readonly browser: PageBrowserWindow) {
    this.port = new PageBrowserHistory(browser);
  }

  /** Текущая запись — без состояния, адрес прежний; дальше клиент не пишет. */
  forget(): void {
    this.forgotten = true;
    const { pathname, search } = this.browser.location;
    this.browser.history.replaceState(null, '', `${pathname}${search}`);
  }

  current(): PageHistoryEntry {
    return this.port.current();
  }

  push(url: string, record: string): void {
    if (!this.forgotten) this.port.push(url, record);
  }

  replace(url: string, record: string): void {
    if (!this.forgotten) this.port.replace(url, record);
  }

  back(): void {
    if (!this.forgotten) this.port.back();
  }

  onTraverse(handler: (entry: PageHistoryEntry) => Promise<void> | void): void {
    this.port.onTraverse(handler);
  }
}

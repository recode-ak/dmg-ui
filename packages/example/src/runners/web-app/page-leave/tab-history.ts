import {
  PageBrowserHistory,
  type PageBrowserWindow,
  type PageHistoryEntry,
  type PageHistoryPort,
} from 'dmg-ui/web-ui';

/** Начало записи вошедшего: `@uuid`, перевод строки, запись. Гостевая — без него. */
const OWNER = '@';

/**
 * История вкладки, которая может проститься со своим человеком: запись хранит
 * состояние его экрана (выбор, шаг) и переживает перезагрузку. Прежние записи
 * из браузера не стереть, поэтому каждая помечена человеком: чужую вкладка
 * читает как пустую. Гостевую читает любой: вошедший гость своё сохраняет.
 * @see ./tab-history.test.ts
 */
export class TabHistory implements PageHistoryPort {
  private readonly port: PageBrowserHistory;
  private forgotten = false;

  constructor(
    private readonly browser: PageBrowserWindow,
    private readonly person?: string,
  ) {
    this.port = new PageBrowserHistory(browser);
  }

  /** Текущая запись — без состояния, адрес прежний; дальше клиент не пишет. */
  forget(): void {
    this.forgotten = true;
    const { pathname, search } = this.browser.location;
    this.browser.history.replaceState(null, '', `${pathname}${search}`);
  }

  current(): PageHistoryEntry {
    return this.own(this.port.current());
  }

  push(url: string, record: string): void {
    if (!this.forgotten) this.port.push(url, this.marked(record));
  }

  replace(url: string, record: string): void {
    if (!this.forgotten) this.port.replace(url, this.marked(record));
  }

  back(): void {
    if (!this.forgotten) this.port.back();
  }

  onTraverse(handler: (entry: PageHistoryEntry) => Promise<void> | void): void {
    this.port.onTraverse((entry) => handler(this.own(entry)));
  }

  private marked(record: string): string {
    if (this.person === undefined) return record;
    return `${OWNER}${this.person}\n${record}`;
  }

  private own({ url, record }: PageHistoryEntry): PageHistoryEntry {
    if (typeof record !== 'string' || !record.startsWith(OWNER)) {
      return { url, record };
    }
    const end = record.indexOf('\n');
    const mine = record.slice(OWNER.length, end) === this.person;
    return { url, record: mine ? record.slice(end + 1) : null };
  }
}

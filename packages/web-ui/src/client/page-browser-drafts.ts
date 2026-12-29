import type { DraftStore } from '../view/page-drafts.types';
import { PageMemoryDrafts } from '../view/page-memory-drafts';
import type { PageBrowserStorageWindow } from './page-browser-drafts.types';

type Storage = PageBrowserStorageWindow['sessionStorage'];

/**
 * Черновики в `sessionStorage` вкладки. Любой бросок хранилища — запрет в
 * рамке, переполнение, само обращение к нему — переводит в память до конца
 * жизни страницы: `lasting` становится `false`, ввод работает дальше.
 * @see ./page-browser-drafts.test.ts
 */
export class PageBrowserDrafts implements DraftStore {
  /** Копия записей этой страницы: из неё читают после отказа хранилища. */
  private readonly memory = new PageMemoryDrafts();
  private failed = false;

  constructor(private readonly browser: PageBrowserStorageWindow) {}

  get lasting(): boolean {
    // Обращение к хранилищу само говорит, доступно ли оно.
    this.stored(() => {});
    return !this.failed;
  }

  read(key: string): string | undefined {
    const found = this.stored((storage) => storage.getItem(key));
    return this.failed ? this.memory.read(key) : (found ?? undefined);
  }

  write(key: string, text: string): void {
    this.memory.write(key, text);
    this.stored((storage) => storage.setItem(key, text));
  }

  remove(key: string): void {
    this.memory.remove(key);
    this.stored((storage) => storage.removeItem(key));
  }

  private stored<T>(run: (storage: Storage) => T): T | undefined {
    if (this.failed) return undefined;
    try {
      return run(this.browser.sessionStorage);
    } catch {
      this.failed = true;
      return undefined;
    }
  }
}

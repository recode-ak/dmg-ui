import type { DraftStore } from '../view/page-drafts.types';
import { PageMemoryDrafts } from '../view/page-memory-drafts';
import type { PageBrowserStorageWindow } from './page-browser-drafts.types';

type Storage = PageBrowserStorageWindow['sessionStorage'];

/**
 * Черновики в `sessionStorage` вкладки. Любой бросок хранилища — запрет в
 * рамке, переполнение, само обращение к нему — переводит в память до конца
 * жизни страницы: `lasting` становится `false`, ввод работает дальше. Стирание
 * пробуется и после отказа; не записанный ключ в хранилище не остаётся.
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

  keys(): readonly string[] {
    const found = this.stored((storage) =>
      Array.from({ length: storage.length }, (_, i) => storage.key(i) ?? ''),
    );
    if (found === undefined) return this.memory.keys();
    return found.filter((key) => key.startsWith('dmg:'));
  }

  read(key: string): string | undefined {
    const found = this.stored((storage) => storage.getItem(key));
    if (this.failed) return this.memory.read(key);
    // Копия прочитанного: запись не пропадёт, если хранилище откажет позже.
    if (found === null || found === undefined) {
      this.memory.remove(key);
      return undefined;
    }
    this.memory.write(key, found);
    return found;
  }

  write(key: string, text: string): void {
    this.memory.write(key, text);
    this.stored((storage) => storage.setItem(key, text));
    // Не записалось — прежнему тексту после перезагрузки не место.
    if (this.failed) this.erase(key);
  }

  remove(key: string): void {
    this.memory.remove(key);
    this.erase(key);
  }

  /** Стирание пробуется и после отказа: переполнение ломает только запись. */
  private erase(key: string): void {
    try {
      this.browser.sessionStorage.removeItem(key);
    } catch {
      this.failed = true;
    }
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

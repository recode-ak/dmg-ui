import type { DraftStore } from './page-drafts.types';

/** Черновики в памяти вкладки: уход с экрана переживают, перезагрузку — нет. */
export class PageMemoryDrafts implements DraftStore {
  readonly lasting = false;
  private readonly records = new Map<string, string>();

  keys(): readonly string[] {
    return [...this.records.keys()].filter((key) => key.startsWith('dmg:'));
  }

  read(key: string): string | undefined {
    return this.records.get(key);
  }

  write(key: string, text: string): void {
    this.records.set(key, text);
  }

  remove(key: string): void {
    this.records.delete(key);
  }
}

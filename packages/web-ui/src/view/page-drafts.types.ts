/**
 * Где лежат черновики: строки по ключу. Своё приложение даёт своё хранилище —
 * методы не бросают. `lasting: false` — запись не переживёт перезагрузку.
 */
export type DraftStore = {
  readonly lasting: boolean;
  read(key: string): string | undefined;
  write(key: string, text: string): void;
  remove(key: string): void;
  /** Ключи записей пакета — с приставкой `dmg:`; чужие не отдаются. */
  keys(): readonly string[];
};

/** Черновики набранного: хранилище и то, чьи они. */
export type PageDrafts = {
  readonly store: DraftStore;
  /** Чей черновик (человек, не имя) — решает приложение. */
  owner(): string;
};

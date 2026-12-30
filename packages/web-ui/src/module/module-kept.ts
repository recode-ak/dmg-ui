import type { DraftStore } from '../view/page-drafts.types';

/**
 * Набранное модуля без форм dmg-ui (`ModuleHost.keep`): значение — по ключу
 * `dmg:kept:<owner>|<модуль>|<имя>`, перечень имён — по ключу без имени
 * (хранилище ключей не перечисляет). Чужих записей модуль не видит.
 * @see ./module-kept.test.ts
 */
export class ModuleKept {
  private readonly index: string;

  constructor(
    private readonly store: DraftStore,
    owner: string,
    module: string,
  ) {
    this.index = `dmg:kept:${encodeURIComponent(owner)}|${module}`;
  }

  /** Всё сохранённое; неразборчивая запись стирается. */
  all(): Readonly<Record<string, unknown>> {
    const found: [string, unknown][] = [];
    for (const name of this.names()) {
      const text = this.store.read(this.key(name));
      if (text === undefined) continue;
      try {
        found.push([name, JSON.parse(text)]);
      } catch {
        this.forget(name);
      }
    }
    return Object.fromEntries(found);
  }

  /** `undefined` — забыть. Не JSON — бросок с фиксированным текстом. */
  keep(name: string, draft: unknown): void {
    if (draft === undefined) {
      this.forget(name);
      return;
    }
    const text = ModuleKept.text(draft);
    this.store.write(this.key(name), text);
    const names = this.names();
    if (names.includes(name)) return;
    this.store.write(this.index, JSON.stringify([...names, name]));
  }

  private forget(name: string): void {
    this.store.remove(this.key(name));
    const names = this.names().filter((known) => known !== name);
    if (names.length === 0) this.store.remove(this.index);
    else this.store.write(this.index, JSON.stringify(names));
  }

  private key(name: string): string {
    return `${this.index}|${name}`;
  }

  private names(): readonly string[] {
    const text = this.store.read(this.index);
    if (text === undefined) return [];
    try {
      const names: unknown = JSON.parse(text);
      if (Array.isArray(names)) {
        return names.filter((name) => typeof name === 'string');
      }
    } catch {
      // Мусор вместо перечня: начинаем заново.
    }
    return [];
  }

  /** Причина ошибки сериализации может нести данные — наружу свой текст. */
  private static text(draft: unknown): string {
    let text: string | undefined;
    try {
      text = JSON.stringify(draft);
    } catch {
      text = undefined;
    }
    if (text === undefined) {
      throw new Error('ModuleHost.keep: значение не сериализуется в JSON');
    }
    return text;
  }
}

import type { FormSnapshot, FormSnapshotParts } from './form-snapshot.types';

/**
 * Наблюдение за формой: номер изменения, снимок и слушатели. Снимок считается
 * лениво — по `snapshot()` или при изменении, когда есть слушатели: форма без
 * слушателей за вывод не платит. Здесь же раскрытые имена полей — замечания
 * раскрытого поля идут к показу.
 * @see docs/decisions.md D-UI-138
 */
export class FormObserver {
  private readonly parts: () => FormSnapshotParts;
  private readonly listeners = new Set<(snapshot: FormSnapshot) => void>();
  private readonly shown = new Set<string>();
  private version = 0;
  private cached: FormSnapshot | undefined;

  constructor(parts: () => FormSnapshotParts) {
    this.parts = parts;
  }

  /** Номер изменения формы: растёт с каждой заменой состояния и раскрытием. */
  get revision(): number {
    return this.version;
  }

  /** Снимок формы: та же ссылка, пока номер изменения тот же. */
  snapshot(): FormSnapshot {
    const known = this.cached;
    if (known !== undefined) return known;
    const parts = this.parts();
    const visible = new Set(
      parts.fields.filter((field) => field.visible).map((field) => field.name),
    );
    const snapshot: FormSnapshot = {
      ...parts,
      revision: this.version,
      shown: [...this.shown].filter((name) => visible.has(name)),
    };
    this.cached = snapshot;
    return snapshot;
  }

  /**
   * Подписка: слушатель зовётся сразу текущим снимком; ответ — отписка,
   * повтор — тишина. Бросок при немедленном вызове поднимается, слушатель не
   * подписан.
   */
  subscribe(listener: (snapshot: FormSnapshot) => void): () => void {
    listener(this.snapshot());
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /**
   * Форма изменилась: новый номер, сброс снимка и рассылка одной ссылкой.
   * Бросок слушателя не снимает остальных: первый бросок поднимается после
   * обхода, состояние формы уже заменено.
   */
  changed(): void {
    this.version += 1;
    this.cached = undefined;
    if (this.listeners.size === 0) return;
    const snapshot = this.snapshot();
    const thrown: unknown[] = [];
    for (const listener of [...this.listeners]) {
      try {
        listener(snapshot);
      } catch (error) {
        thrown.push(error);
      }
    }
    if (thrown.length > 0) throw thrown[0];
  }

  /** Раскрыто ли имя: замечания этого поля идут к показу. */
  isShown(name: string): boolean {
    return this.shown.has(name);
  }

  /**
   * Добавить имена в раскрытые без рассылки: её даст замена состояния в том
   * же действии, когда замечания уже на месте.
   */
  add(names: Iterable<string>): void {
    for (const name of names) this.shown.add(name);
  }

  /** Раскрыть имена: новое — рассылка, повтор и пусто — тишина. */
  reveal(names: Iterable<string>): void {
    let added = false;
    for (const name of names) {
      if (this.shown.has(name)) continue;
      this.shown.add(name);
      added = true;
    }
    if (added) this.changed();
  }

  /** Забыть раскрытое без рассылки: её даст замена состояния в том же действии. */
  forgetShown(): void {
    this.shown.clear();
  }
}

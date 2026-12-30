/** Сколько ждать ответ о выпуске. */
export const RELEASE_WAIT_MS = 10_000;

export type PageReleaseSpec = {
  /** Статус ответа на входной файл своего выпуска. */
  ask(): Promise<number>;
  outdated(): void;
};

/**
 * Вышел ли новый выпуск: имя входного файла несёт хеш, и нет его на сервере —
 * выпуск другой. Страница сама не перезагружается: решает человек.
 * @see ./page-release.test.ts
 */
export class PageRelease {
  private asking = false;
  private told = false;
  /** Повод пришёл, пока шла проверка: её ответ мог быть ещё от прежнего. */
  private again = false;

  constructor(private readonly spec: PageReleaseSpec) {}

  /** Не отклоняется: без ответа или с другим — спросит в следующий раз. */
  async check(): Promise<void> {
    if (this.told) return;
    if (this.asking) {
      this.again = true;
      return;
    }
    this.asking = true;
    do {
      this.again = false;
      await this.probe();
    } while (this.again && !this.told);
    this.asking = false;
  }

  private async probe(): Promise<void> {
    try {
      if ((await this.spec.ask()) !== 404) return;
      this.told = true;
      this.spec.outdated();
    } catch {
      // Связи нет — о выпуске ничего не известно.
    }
  }

  /** Кусок кода не приехал — повод проверить; отказ уходит дальше. */
  readonly chunk = <T>(loading: Promise<T>): Promise<T> => {
    loading.catch(() => void this.check());
    return loading;
  };
}

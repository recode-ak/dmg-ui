import { hashOf } from './person-passes';

/**
 * Столько ещё живут соединения прежнего входа после нового. Сразу закрывать
 * нельзя: `303` с новой cookie ещё в пути, и вкладка того же человека, потеряв
 * сокет раньше, услышала бы от `/_me` «никто» и встала бы на «Вход закончился».
 */
export const REPLACED_CLOSE_MS = 2000;

/** Что выходу нужно от сокета. */
type Closable = { close(): void };

/**
 * Открытые соединения по пропуску: выход и `recheck()` закрывают их сами.
 * Записывай сокет первой строкой `open`, до соединения с хостом, — иначе тот,
 * чьё соединение ещё идёт, выход пропустит. Один процесс — свои сокеты.
 * @see ./open-sockets.test.ts
 */
export class OpenSockets {
  private readonly byPass = new Map<string, Set<Closable>>();
  private readonly waiting = new Set<ReturnType<typeof setTimeout>>();
  private stopped = false;

  add(pass: string, socket: Closable): void {
    const own = this.byPass.get(pass) ?? new Set();
    this.byPass.set(pass, own.add(socket));
  }

  delete(pass: string, socket: Closable): void {
    const own = this.byPass.get(pass);
    own?.delete(socket);
    if (own?.size === 0) this.byPass.delete(pass);
  }

  close(pass: string): void {
    // Копия: `close` сокета зовёт `delete` прямо внутри себя.
    for (const socket of [...(this.byPass.get(pass) ?? [])]) socket.close();
  }

  /** Закрыть через `REPLACED_CLOSE_MS` соединения пропуска с этим отпечатком. */
  closeReplaced(hash: string): void {
    if (this.stopped) return;
    const timer = setTimeout(() => {
      this.waiting.delete(timer);
      for (const pass of this.passes()) {
        if (hashOf(pass) === hash) this.close(pass);
      }
    }, REPLACED_CLOSE_MS);
    this.waiting.add(timer);
  }

  /** Остановка сервера: ждущие сроки сняты, новые не заводятся. */
  stop(): void {
    this.stopped = true;
    for (const timer of this.waiting) clearTimeout(timer);
    this.waiting.clear();
  }

  /** Пропуска с открытыми соединениями. */
  passes(): string[] {
    return [...this.byPass.keys()];
  }
}

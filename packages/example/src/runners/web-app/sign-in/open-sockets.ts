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

  /** Пропуска с открытыми соединениями. */
  passes(): string[] {
    return [...this.byPass.keys()];
  }
}

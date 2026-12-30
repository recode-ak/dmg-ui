import type { AddressJson } from '../address/address-codec.types';
import type { RefreshPort, RefreshSignal } from './ports.types';

/** Подписать вклад, показ которого спросила загрузка. */
export type AskPlugWatch = (plug: string, given: unknown) => void;

/**
 * Подписки одного экземпляра экрана: своя — по адресу, и по одной на каждый
 * спрошенный вклад — ключ `id` вклада и JSON `given`. Подписка вклада встаёт,
 * когда загрузка его спросила, — до его чтения; снимается, когда удачное
 * чтение его не спросило (`settle`). Чтение не ответило — `settle` не зовут:
 * живут и прежние подписки, и новые.
 */
export class ScreenWatches {
  private readonly plugs = new Map<string, () => void>();
  private readonly own: () => void;
  /** Спрошенное идущей загрузкой; загрузка принята — `undefined`. */
  private asked: Set<string> | undefined;
  private live = true;

  constructor(
    private readonly port: RefreshPort,
    private readonly host: AddressJson,
    private readonly listener: (signal: RefreshSignal) => void,
  ) {
    this.own = port.watch(host, listener);
  }

  /** Нужны ли экрану чтения: до отказа и закрытия. */
  get open(): boolean {
    return this.live;
  }

  /**
   * Начало загрузки. Функция — для показов этой загрузки: спрошенное после
   * её приёма, следующего начала или закрытия подписки не ставит.
   */
  begin(): AskPlugWatch {
    if (!this.live) return () => {};
    const asked = new Set<string>();
    this.asked = asked;
    return (plug, given) => {
      if (this.asked !== asked) return;
      const key = `${plug} ${JSON.stringify(given)}`;
      asked.add(key);
      if (this.plugs.has(key)) return;
      const target = { host: this.host, plug, given };
      this.plugs.set(key, this.port.watchPlug(target, this.listener));
    };
  }

  /** Загрузка удалась: неспрошенные ею подписки сняты. */
  settle(): void {
    const asked = this.asked;
    this.asked = undefined;
    if (asked === undefined) return;
    for (const [key, off] of [...this.plugs]) {
      if (asked.has(key)) continue;
      this.plugs.delete(key);
      off();
    }
  }

  /** Снять все; повтор — без действия. */
  close(): void {
    if (!this.live) return;
    this.live = false;
    this.asked = undefined;
    this.own();
    for (const off of this.plugs.values()) off();
    this.plugs.clear();
  }
}

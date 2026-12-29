/**
 * Когда учебный вид падает: по разу на каждый повод, чтобы «Повторить»
 * показывал раздел.
 */
export class Fault {
  private readonly fired = new Set<string>();

  /** Пустая строка — вызывается прямо из разметки; бросок — сбой вида. */
  check(when: string, pressed: boolean): '' {
    const due = when === 'show' || pressed;
    if (due && !this.fired.has(when)) {
      this.fired.add(when);
      throw new Error(`учебный сбой: ${when}`);
    }
    return '';
  }
}

/** Повод сбоя из параметров адреса раздела. */
export const faultWhen = (params: unknown): 'show' | 'later' =>
  (params as { when?: unknown } | undefined)?.when === 'show'
    ? 'show'
    : 'later';

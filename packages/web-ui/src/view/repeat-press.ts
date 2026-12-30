/** Что браузер сообщил о нажатии; типов DOM пакет не берёт. */
export type PressFacts =
  | { readonly kind: 'click'; readonly detail: number }
  | { readonly kind: 'key'; readonly key: string; readonly repeat: boolean };

/**
 * Лишнее нажатие отличает браузер: `detail` — счёт щелчков подряд в срок,
 * который задаёт среда (Pointer Events, событие `click`), `repeat` — повтор
 * зажатой клавиши. Своего срока по часам нет.
 * @see ./repeat-press.test.ts
 */
export const RepeatPress = {
  /** Второй щелчок двойного щелчка или повтор зажатого Enter. */
  extra(press: PressFacts): boolean {
    return press.kind === 'click'
      ? press.detail > 1
      : press.key === 'Enter' && press.repeat;
  },
};

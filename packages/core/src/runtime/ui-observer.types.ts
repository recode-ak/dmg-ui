import type { TraceJson } from 'dmg-core';
import type { ActionOutcome } from './outcome.types';

/**
 * Запись наблюдателя UI: узел графа, след и экземпляр. Входа, данных,
 * payload и текстов замечаний в записи нет.
 */
export type UiRecord = {
  readonly node: string;
  readonly trace: TraceJson;
  readonly instance?: string;
} & (
  | { readonly kind: 'opened' | 'refreshed'; readonly revision: number }
  | { readonly kind: 'acted'; readonly revision: number }
  | {
      readonly kind: 'outcome';
      readonly outcome: ActionOutcome['kind'];
      readonly to?: string;
      readonly exit?: string;
      readonly fields?: readonly string[];
    }
  | {
      readonly kind: 'refused';
      readonly code: string;
      readonly caught: boolean;
      /** Имя вклада, когда отказало его чтение (D-UI-247). */
      readonly plug?: string;
    }
  | {
      readonly kind: 'notified';
      readonly recipient: string;
      readonly eventId: string;
    }
  /**
   * Доставка месту (D-UI-143): адреса — сообщества и темы — в записи нет
   * (ERR-07), поэтому вместо `recipient` вид адресата.
   */
  | {
      readonly kind: 'notified';
      readonly to: 'place';
      readonly eventId: string;
    }
  /**
   * Код уведомления решил, что писать не о чем (D-UI-235): `load` отдал
   * `ok(undefined)`, канал не звали.
   */
  | {
      readonly kind: 'skipped';
      readonly recipient: string;
      readonly eventId: string;
    }
  /** «Не нужно» месту (D-UI-235): одна запись на событие, адреса нет (ERR-07). */
  | {
      readonly kind: 'skipped';
      readonly to: 'place';
      readonly eventId: string;
    }
  /**
   * Уведомление человеку не дошло (D-UI-211): канал отказал, получателя нет
   * в канале, бросок — `repeat: false`; повтор по событию, уже
   * доставленному, — `repeat: true`.
   */
  | {
      readonly kind: 'undelivered';
      readonly recipient: string;
      readonly eventId: string;
      readonly repeat: boolean;
    }
  /** Уведомление месту не дошло (D-UI-211): вид адресата вместо адреса (ERR-07). */
  | {
      readonly kind: 'undelivered';
      readonly to: 'place';
      readonly eventId: string;
      readonly repeat: boolean;
    }
  | { readonly kind: 'defect'; readonly text: string }
);

/**
 * Сырой бросок кода экрана или слушателя `onChange` — для диагностики
 * разработчика. Может содержать данные: не для лога UI.
 */
export type UiFault = {
  readonly node: string;
  readonly trace: TraceJson;
  readonly error: unknown;
};

/** Наблюдатель UI: синхронный и не бросает, как `logger`. */
export type UiObserver = {
  record(entry: UiRecord): void;
};

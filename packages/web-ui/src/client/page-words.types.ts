import type { FieldIssue } from 'dmg-ui';
import type { PageStaleReason } from '../view/page-view-state.types';
import type { PendingConfirm } from './page-client.types';

/**
 * Сомнение: действие могло записаться, и это не проверено (D-UI-248).
 * `key` — действие и вход: удачный повтор того же закрывает вопрос.
 */
export type PageDoubt = {
  readonly key: string | undefined;
  /** Слова, которые остаются, если проверить не удалось. */
  readonly check: string;
  /** Слова говорят и о самой отправке: «эта не записана, а прошлая…». */
  readonly unsaved?: true;
  /** Человек проверил: дальше это обычное сообщение, его снимет жест. */
  readonly checked?: true;
};

/**
 * Одно сказанное области. Четыре текста — по тому, что стало с экраном: нет
 * текста на этот случай — слово уходит. Правила — `PageWords`.
 */
export type PageWord = {
  /** Когда сказано — по счёту жетонов области. */
  readonly at: number;
  /** Мимолётное: снимает любой исход и «Проверить», когда бы ни было сказано. */
  readonly passing?: true;
  /** Что видно сейчас; нет — слово ждёт чтения. */
  readonly note?: string;
  /** Что видно без связи, пока экран не прочитан. */
  readonly offline?: string;
  /** Экран прочитан заново. */
  readonly next?: string;
  /** Экран прочитать не вышло. */
  readonly lost?: string;
  /** Повтор после `lost`; нет — тот же `lost`. */
  readonly after?: string;
  readonly doubt?: PageDoubt;
  /** Действие или выбор не исполнены: очередь дошла, когда экран уже другой. */
  readonly skipped?: true;
  readonly issues?: readonly FieldIssue[];
  readonly confirm?: PendingConfirm;
  readonly stale?: PageStaleReason;
};

/**
 * Сказанное до того, как область поставила время. Какие слова бывают и что они
 * говорят (`—` — слова нет, «молчит» — ждёт чтения):
 *
 * | Слово | сразу | без связи | прочитан | не прочитан | «Повторить» |
 * |---|---|---|---|---|---|
 * | отказ, заметка экрана или перехода | текст | текст | текст | текст | текст |
 * | мимолётное («Экран недоступен», «виден позже») | текст | текст | — | — | — |
 * | конфликт версий | молчит | `conflictOffline` | `FORM_TEXTS.conflict` | `unsaved` | `unsaved` |
 * | выполнено, своей заметки нет | молчит | `done` | — | `unread` | `done` |
 * | выполнено, показан экран без него | `done` | `done` | `done` | `unread` | `done` |
 * | могло записаться | отказ и «Проверь…» | то же | то же; после обрыва — `unconfirmed` | `unconfirmed` | `unconfirmed` |
 * | ключ занят другим входом | `superseded` | `unconfirmedOffline` | `superseded` | `superseded` | `superseded` |
 * | прервано обрывом, операция есть | — | `interrupted` | `unconfirmed` | `unconfirmed` | `unconfirmed` |
 */
export type PageSaid = Omit<PageWord, 'at'>;

/** Жест человека: когда начат и какое действие (с входом) исполнял. */
export type PageGesture = {
  readonly at: number;
  readonly key?: string | undefined;
  /** Действие исполнено — вопрос о нём закрыт. */
  readonly done?: boolean;
};

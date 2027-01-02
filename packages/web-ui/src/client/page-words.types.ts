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
  /** Слова говорят и о самой отправке: «это не отправлено, а прошлое…». */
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
  /** Имя дела «кнопка — строка»: заметка ставит его перед текстом. */
  readonly deed?: string;
  /** Действие или выбор не исполнены: очередь дошла, когда экран уже другой. */
  readonly skipped?: true;
  /**
   * Отказ `again` (D-UI-294): дело не сделано и повтор безвреден — «Показаны
   * прежние данные» перед ним не приписывают.
   */
  readonly again?: true;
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
 * | мимолётное («Экран не открылся», «покажу, что вышло») | текст | текст | — | — | — |
 * | конфликт версий формы | молчит | `conflictOffline` | `FORM_TEXTS.conflict` | `unsaved` | `unsaved` |
 * | конфликт версий у действия без полей | молчит | `conflictOffline` | `unsavedFresh` | `unsaved` | `unsaved` |
 * | выполнено, своей заметки нет | молчит | `done` | — | `unread` | `done` |
 * | выполнено, показан экран без него | `done` | `done` | `done` | `unread` | `done` |
 * | могло записаться | отказ и «Проверь…» | то же | то же; после обрыва — `unconfirmed` | `unconfirmed` | `unconfirmed` |
 * | ключ занят другим входом | `superseded` | `unconfirmedOffline` | `superseded` | `superseded` | `superseded` |
 * | прервано обрывом, операция есть | — | `interruptedAct` | `unconfirmed` | `unconfirmed` | `unconfirmed` |
 * | то же дело потом с известным исходом | `earlierPress` | то же | то же | то же | то же |
 * | `stale`, операция есть, экран показан | `unsavedFresh` | `conflictOffline` | `unsavedFresh` | `unsaved` | `unsaved` |
 *
 * Имя дела (`deed`) несут: сомнение всех видов, «выполнено» без своей заметки,
 * конфликт версий у действия без полей, несделанное из-за `stale` и «Не
 * выполнено».
 */
export type PageSaid = Omit<PageWord, 'at'>;

/** Жест человека: когда начат и какое действие (с входом) исполнял. */
export type PageGesture = {
  readonly at: number;
  readonly key?: string | undefined;
  /** Имя дела нажатия — для «Не выполнено» об очереди. */
  readonly deed?: string | undefined;
  /** Действие исполнено — вопрос о нём закрыт. */
  readonly done?: boolean;
};

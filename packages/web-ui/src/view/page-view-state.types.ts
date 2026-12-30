import type { AddressJson, FieldIssue, InstanceView } from 'dmg-ui';

/** Статус области: пуста, грузится, вид готов, вид отказа. */
export type PageViewStatus = 'empty' | 'loading' | 'ready' | 'refused';

/**
 * Почему вид помечен устаревшим: исход `stale`, нет соединения или чтение по
 * сигналу не ответило. `revision` снимают следующий жест человека,
 * перечитывание и открытие; `offline` — перечитывание по новому соединению;
 * `behind` — удачное чтение (D-UI-250). Действия при `behind` живы: нажатие
 * сначала догоняет.
 */
export type PageStaleReason = 'revision' | 'offline' | 'behind';

/** Ожидающее подтверждение области — то, что видит пользователь. */
export type PageConfirm = {
  readonly action: string;
  readonly label: string;
  readonly description: string;
  /** Только у вопроса кнопки или жеста: у формы ввод бывает секретом и не JSON. */
  readonly input?: unknown;
};

/**
 * Состояние области — только данные JSON (D-UI-70). `address` нет только у
 * `empty`; `view` есть ровно у `ready` и `refused`, и `view.status` равен
 * `status`. `refreshing` — идёт перечитывание по сигналу, вид прежний.
 * `check` — действие могло записаться: рядом с `note` нужна кнопка, её нажатие —
 * `PageClient.check` (D-UI-248); `note` при этом может начинаться словами о
 * другом, более новом действии. `catchUp` — повторы чтения по сигналу
 * кончились: нужна кнопка обновления с тем же `PageClient.check`; вместе с
 * `check` не ставится — кнопка одна. `failed` — у `empty` и `refused`: экран не
 * прочитан, `PageClient.retry` откроет тот же адрес (D-UI-249).
 * `expected` — данные вида — ожидаемый итог действия, ответа ещё нет (D-UI-84).
 */
export type PageViewState = {
  readonly status: PageViewStatus;
  readonly address?: AddressJson;
  readonly view?: InstanceView;
  readonly refreshing: boolean;
  readonly stale?: PageStaleReason;
  readonly note?: string;
  readonly issues: readonly FieldIssue[];
  readonly confirm?: PageConfirm;
  /** Есть непроверенное действие: `check` читает экран заново (D-UI-248). */
  readonly check?: true;
  /** Прежние данные, и сам экран их уже не догонит (D-UI-250). */
  readonly catchUp?: true;
  readonly expected?: true;
  /**
   * Экран не прочитан, и `retry` откроет тот же адрес: у `empty` — экран не
   * открылся, у `refused` — чтение не ответило (D-UI-249).
   */
  readonly failed?: true;
};

/**
 * Ожидаемый итог действия: данные вида, какими их покажет ответ; проверяется
 * схемой данных экрана (D-UI-84). Получает вид с итогами прежних наложений —
 * живые данные экземпляра, менять их нельзя. Зовётся на каждый пересчёт
 * области (перечитывание, заметка, локальное действие) — должна быть чистой.
 */
export type PageExpected = (view: InstanceView) => unknown;

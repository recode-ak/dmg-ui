import { CreateTaskUcDef } from 'dmg-core/testing/example';
import { RefusalText } from 'dmg-ui';
import type { PageClient } from 'dmg-ui/web-ui';

/** Отправка, про которую неизвестно, записана ли: повтор идёт с тем же ключом. */
export type Pending = { readonly text: string; readonly requestId: string };

export const UNKNOWN_NOTE = 'Не знаем, записано ли';
export const UNSENT_NOTE = 'Нет связи, не отправлено';

export type TaskRecord =
  | { readonly done: true }
  | {
      readonly done: false;
      /** Что сказать у поля; набранное остаётся. */
      readonly note: string;
      /** Что помнить вместо отправляемого; нет — забыть. */
      readonly pending?: Pending;
    };

/**
 * Что отправить: тот же текст — прежний ключ, другой — новый. Ключ известен до
 * вызова, и модуль сохраняет его раньше: ответа он может не дождаться.
 */
export const taskSending = (
  text: string,
  before: Pending | undefined,
  requestId: () => string,
): Pending =>
  before?.text === text ? before : { text, requestId: requestId() };

/** `before` — что помнили до нажатия: не отправленное его не заменяет. */
export const recordTask = async (
  client: Pick<PageClient, 'call'>,
  sending: Pending,
  before: Pending | undefined,
): Promise<TaskRecord> => {
  const outcome = await client.call(
    CreateTaskUcDef,
    { title: sending.text },
    { requestId: sending.requestId },
  );
  switch (outcome.kind) {
    case 'done':
      return { done: true };
    case 'refused':
      if (RefusalText.spent(outcome.refusal)) {
        // `executed` — та же отправка уже исполнена: запись есть.
        if (outcome.refusal.reason === 'executed') return { done: true };
        // Ключ занят другим входом — с ним откажет и повтор. `createTask`
        // внешних сервисов не зовёт, поэтому «записано ли» здесь перед
        // повтором не проверяется; операции, которая зовёт, проверка нужна.
        return { done: false, note: outcome.refusal.text };
      }
      // Отказ мог заменить ответ уже после записи: повтор — с тем же ключом.
      return { done: false, note: outcome.refusal.text, pending: sending };
    case 'unsent':
      return {
        done: false,
        note: UNSENT_NOTE,
        ...(before === undefined ? {} : { pending: before }),
      };
    case 'unknown':
      return { done: false, note: UNKNOWN_NOTE, pending: sending };
  }
};

import { CreateTaskUcDef } from 'dmg-core/testing/example';
import { RefusalText } from 'dmg-ui';
import type { PageClient } from 'dmg-ui/web-ui';

/** Отправка, про которую неизвестно, записана ли: повтор идёт с тем же ключом. */
export type Pending = { readonly text: string; readonly requestId: string };

export type TaskRecord =
  | { readonly done: true }
  | {
      readonly done: false;
      /** Что сказать у поля; набранное остаётся. */
      readonly note: string;
      readonly pending?: Pending;
    };

export const recordTask = async (
  client: Pick<PageClient, 'call'>,
  text: string,
  pending: Pending | undefined,
): Promise<TaskRecord> => {
  const same = pending?.text === text ? pending : undefined;
  const outcome = await client.call(
    CreateTaskUcDef,
    { title: text },
    same && { requestId: same.requestId },
  );
  const kept = same === undefined ? {} : { pending: same };
  switch (outcome.kind) {
    case 'done':
      return { done: true };
    case 'refused':
      // Ключ занят другим входом — с ним откажет и повтор. `createTask`
      // внешних сервисов не зовёт, поэтому «записано ли» здесь перед повтором
      // не проверяется; операции, которая зовёт, такая проверка нужна.
      if (
        RefusalText.spent(outcome.refusal) &&
        outcome.refusal.reason === 'input'
      ) {
        return { done: false, note: outcome.refusal.text };
      }
      // Отказ мог заменить ответ уже после записи: повтор — с тем же ключом.
      return {
        done: false,
        note: outcome.refusal.text,
        pending: { text, requestId: outcome.requestId },
      };
    case 'unsent':
      return { done: false, note: 'Нет связи, не отправлено', ...kept };
    case 'unknown':
      return {
        done: false,
        note: 'Не знаем, записано ли',
        pending: { text, requestId: outcome.requestId },
      };
  }
};

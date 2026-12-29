import { CreateTaskUcDef } from 'dmg-core/testing/example';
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
      return {
        done: false,
        note: outcome.refusal.text,
        // Первая отправка ещё идёт: новый ключ записал бы вторую задачу.
        ...(outcome.refusal.reason === 'in_progress' ? kept : {}),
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

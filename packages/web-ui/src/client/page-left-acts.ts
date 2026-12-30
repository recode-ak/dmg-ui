import { CoreErrors } from 'dmg-core';
import {
  type ActionOutcome,
  type AddressJson,
  type Refusal,
  RefusalText,
} from 'dmg-ui';
import { ViewCell } from '../view/view-cell';
import type { ViewSource } from '../view/view-source.types';
import { LEFT_NOTES } from './page-client.const';
import type { PageRegionName } from './page-client.types';
import { doubted, interrupted } from './page-doubt';
import type {
  PageLeftAct,
  PageLeftRow,
  PageLeftWords,
  PageUnmade,
} from './page-left-acts.types';
import type { PageSaid } from './page-words.types';

/**
 * Несделанное на экранах, с которых человек ушёл, — источник вида. Только в
 * памяти вкладки и без предела: строка — то, что человек нажал и не видел
 * исхода. Одинаковые действия — одна строка, слова — от каждого.
 * @see ./page-client-left.test.ts
 */
export class PageLeftActs {
  private readonly rows = new Map<string, PageLeftRow>();
  private readonly cell: ViewCell<readonly PageLeftAct[]>;

  constructor(onFault: (error: unknown) => void) {
    this.cell = new ViewCell<readonly PageLeftAct[]>([], onFault);
  }

  get source(): ViewSource<readonly PageLeftAct[]> {
    return this.cell;
  }

  add(act: PageLeftAct, said: PageLeftWords): void {
    const key = JSON.stringify(act);
    const row = this.rows.get(key);
    if (row !== undefined) {
      row.said.push(said);
      return;
    }
    this.rows.set(key, { act, said: [said] });
    this.publish();
  }

  /** Слова о действиях экрана, вставшего в область: строк о нём больше нет. */
  take(region: PageRegionName, address: AddressJson): readonly PageLeftWords[] {
    const place = JSON.stringify([region, address]);
    const said: PageLeftWords[] = [];
    for (const [key, row] of this.rows) {
      if (JSON.stringify([row.act.region, row.act.address]) !== place) continue;
      said.push(...row.said);
      this.rows.delete(key);
    }
    if (said.length > 0) this.publish();
    return said;
  }

  forget(act: PageLeftAct): void {
    if (this.rows.delete(JSON.stringify(act))) this.publish();
  }

  clear(): void {
    if (this.rows.size === 0) return;
    this.rows.clear();
    this.publish();
  }

  private publish(): void {
    this.cell.set([...this.rows.values()].map(({ act }) => act));
  }
}

/**
 * Исход действия словами «не выполнено» или «неизвестно»; выполненное —
 * `undefined`. `key` — ключ нажатия для сомнения, `lost` — связь, по которой
 * действие начато, пропала.
 */
export const unmade = (
  outcome: ActionOutcome,
  key: string | undefined,
  lost: boolean,
): PageUnmade | undefined => {
  switch (outcome.kind) {
    case 'moved':
    case 'stayed':
    case 'exited':
      return undefined;
    case 'unavailable':
      return { note: LEFT_NOTES.undone };
    case 'stale':
      return { note: LEFT_NOTES.stale };
    case 'confirm':
      return { note: LEFT_NOTES.confirm };
    case 'rejected':
      return { note: LEFT_NOTES.rejected };
    case 'refused':
      return refused(outcome.refusal, key, lost);
    default:
      return unknown(outcome);
  }
};

const refused = (
  refusal: Refusal,
  key: string | undefined,
  lost: boolean,
): PageUnmade | undefined => {
  if (RefusalText.spent(refusal) && refusal.reason === 'executed') {
    return undefined;
  }
  if (refusal.code === CoreErrors.VERSION_CONFLICT.code) {
    return { note: LEFT_NOTES.stale };
  }
  // Прерванный обрывом вызов ядро отдаёт как `SERVER_INTERNAL` (D-UI-244).
  const doubt =
    lost && refusal.code === CoreErrors.SERVER_INTERNAL.code
      ? interrupted(key)
      : doubted(refusal, false, key);
  return doubt === undefined
    ? { note: `${LEFT_NOTES.undone}. ${refusal.text}` }
    : { ...doubt, note: doubt.note ?? LEFT_NOTES.undone };
};

/** Исход, которого не знает `switch` (новый в ядре), — дефект канала, бросок (ERR-06). */
const unknown = (outcome: never): never => {
  throw new Error(`PageLeftActs: неизвестный исход ${JSON.stringify(outcome)}`);
};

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
  PageLeftPlace,
  PageUnmade,
} from './page-left-acts.types';
import { PageWords } from './page-words';
import type { PageGesture, PageSaid } from './page-words.types';

/** Сказанное об одном месте: те же слова, что держала бы область. */
type Row = { readonly place: PageLeftPlace; readonly words: PageWords };

/**
 * Несделанное и непроверенное на экранах, с которых человек ушёл, — источник
 * вида. Только в памяти вкладки и без предела: строка — то, что человек нажал
 * и на что не получил ответа или не видел его. У места «область + адрес» —
 * один список слов, поэтому повтор, отказ, «более раннее нажатие» и слова без
 * связи считает `PageWords`, как в области. Строка списка — одно дело места.
 * @see ./page-client-left.test.ts
 */
export class PageLeftActs {
  private readonly rows = new Map<string, Row>();
  private readonly cell: ViewCell<readonly PageLeftAct[]>;
  /** Есть ли связь: сказанное без неё сразу говорит словами без связи. */
  private online = true;

  constructor(onFault: (error: unknown) => void) {
    this.cell = new ViewCell<readonly PageLeftAct[]>([], onFault);
  }

  get source(): ViewSource<readonly PageLeftAct[]> {
    return this.cell;
  }

  /**
   * Исход действия, начатого в `gesture`. Без `said` — дело сделано: снимает
   * сказанное о нём раньше, а о месте без слов не заводит строки.
   */
  settled(
    place: PageLeftPlace,
    gesture: PageGesture,
    said: PageSaid | undefined,
    now: number,
  ): void {
    const key = PageLeftActs.key(place);
    const was = this.rows.get(key);
    if (was === undefined && said === undefined) return;
    this.put(
      place,
      (was?.words ?? PageWords.NONE).settled(gesture, said, now),
      now,
    );
  }

  /** Экран ушёл из области: его слова — сюда, следом за уже сказанным. */
  carry(place: PageLeftPlace, words: PageWords, now: number): void {
    if (words.empty) return;
    const was = this.rows.get(PageLeftActs.key(place))?.words ?? PageWords.NONE;
    this.put(place, was.join(words), now);
  }

  /** Экран встал в область: всё сказанное о нём — ей, строк больше нет. */
  take(region: PageRegionName, address: AddressJson): PageWords {
    const key = PageLeftActs.key({ region, address });
    const words = this.rows.get(key)?.words ?? PageWords.NONE;
    if (this.rows.delete(key)) this.publish();
    return words;
  }

  /** «Скрыть». Строку находят без `text`: он мог уже смениться со связью. */
  forget(act: PageLeftAct): void {
    const key = PageLeftActs.key(act);
    const row = this.rows.get(key);
    if (row === undefined) return;
    const deeds = [...row.words.byDeed.keys()].filter(
      (deed) => row.place.nameOf(deed) === act.action,
    );
    const words = row.words.without(new Set(deeds));
    if (words.empty) this.rows.delete(key);
    else this.rows.set(key, { ...row, words });
    this.publish();
  }

  /** Связь пропала или вернулась. */
  link(online: boolean, now: number): void {
    this.online = online;
    for (const [key, row] of this.rows) {
      const words = online ? row.words.read(now) : row.words.broken(now);
      this.rows.set(key, { ...row, words });
    }
    if (this.rows.size > 0) this.publish();
  }

  clear(): void {
    if (this.rows.size === 0) return;
    this.rows.clear();
    this.publish();
  }

  private put(place: PageLeftPlace, words: PageWords, now: number): void {
    const key = PageLeftActs.key(place);
    if (words.empty) this.rows.delete(key);
    else
      this.rows.set(key, {
        place,
        // Связь могла вернуться раньше, чем слова пришли из области.
        words: this.online ? words.read(now) : words.broken(now),
      });
    this.publish();
  }

  private static key({
    region,
    address,
  }: Pick<PageLeftPlace, 'region' | 'address'>): string {
    return JSON.stringify([region, address]);
  }

  /**
   * Дела с одним именем — одна строка: по имени каркас отличает строки. Тот
   * же список не публикуется.
   */
  private publish(): void {
    const next = [...this.rows.values()].flatMap(({ place, words }) => {
      const { region, address, screen, nameOf } = place;
      const acts = new Map<string, string>();
      for (const [deed, text] of words.byDeed) {
        const action = nameOf(deed);
        const was = acts.get(action);
        acts.set(action, was === undefined ? text : `${was} ${text}`);
      }
      return [...acts].map(([action, text]) => ({
        region,
        address,
        screen,
        action,
        text,
      }));
    });
    if (JSON.stringify(next) !== JSON.stringify(this.cell.get()))
      this.cell.set(next);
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
  // «Не выполнено» об `again` не говорят: слова отказа уже всё сказали.
  if (refusal.again) return { note: refusal.text, again: true };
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

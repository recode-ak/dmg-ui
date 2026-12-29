import { type FieldIssue, FORM_TEXTS } from 'dmg-ui';
import type { PageStaleReason } from '../view/page-view-state.types';
import { PAGE_NOTES } from './page-client.const';
import type { PendingConfirm } from './page-client.types';
import type { PageGesture, PageSaid, PageWord } from './page-words.types';

/** Сообщение, которое чтение не трогает: отказ, заметка экрана или перехода. */
export const lasting = (note: string): PageSaid => ({
  note,
  next: note,
  lost: note,
});

/** Что говорит об исполненном действии непрочитанный экран. */
const EXECUTED: PageSaid = {
  lost: PAGE_NOTES.unread,
  after: PAGE_NOTES.done,
};

/** Действие исполнено; видно без связи или если экран после не прочитан. */
export const DONE_UNREAD: PageSaid = {
  ...EXECUTED,
  offline: PAGE_NOTES.done,
};

/** Действие исполнено, а показан экран, прочитанный без него. */
export const DONE: PageSaid = {
  ...EXECUTED,
  note: PAGE_NOTES.done,
  next: PAGE_NOTES.done,
};

/** Действие исполнено, а экран после него — отказ. */
export const UNREAD: PageSaid = { ...DONE, note: PAGE_NOTES.unread };

/** Конфликт версий: не записано, область перечитывается. */
export const CONFLICT: PageSaid = {
  offline: PAGE_NOTES.conflictOffline,
  next: FORM_TEXTS.conflict,
  lost: PAGE_NOTES.unsaved,
};

/**
 * Всё, что область говорит о прошедшем, и единственное место, где решено, что
 * чем снимается. Правило одно: событие снимает только сказанное до его начала.
 * Сообщение снимает жест человека; сомнение — ответ: удачный повтор того же
 * действия, «Проверить», отказ приложения вместо экрана. Чтение слов не
 * снимает, а меняет: прочитанное и непрочитанное говорят разное.
 * @see ./page-words.test.ts
 */
export class PageWords {
  static readonly NONE = new PageWords([]);

  private constructor(private readonly list: readonly PageWord[]) {}

  static of(said: PageSaid | undefined, at: number): PageWords {
    return said === undefined
      ? PageWords.NONE
      : PageWords.NONE.say({ ...said, at });
  }

  /** Сказать ещё: прежнее остаётся; одинаковый текст заметка покажет раз. */
  say(word: PageWord): PageWords {
    return new PageWords([...this.list, word]);
  }

  /** Исход действия: сообщения, стоявшие до нажатия, сняты. */
  settled(gesture: PageGesture, said?: PageSaid, now = 0): PageWords {
    const { key, done } = gesture;
    const again = done === true || said?.doubt !== undefined;
    const same = (w: PageWord) => key !== undefined && w.doubt?.key === key;
    // Отправленное после нажатия исход этого нажатия не закрывает.
    const newer = (w: PageWord) => w.at > gesture.at;
    const rest = this.after(gesture)
      .filter((w) => !(again && same(w) && !newer(w)))
      .map((w) =>
        newer(w) && (w.doubt?.unsaved || same(w)) ? w : PageWords.earlier(w),
      );
    const next = new PageWords(rest);
    if (said === undefined) return next;
    if (said.skipped && rest.some((w) => w.at > gesture.at)) {
      const { skipped } = PAGE_NOTES;
      return next.say({ ...said, ...lasting(skipped), at: now });
    }
    const word = { ...said, at: now };
    const latest = word.doubt?.unsaved || !next.doubted;
    return next.say(latest ? word : PageWords.earlier(word));
  }

  /** Исход выбора: сомнения не касается; о несбывшемся поверх нового молчит. */
  chosen(gesture: PageGesture, said?: PageSaid, now = 0): PageWords {
    const rest = this.after(gesture);
    const next = new PageWords(rest);
    const hidden = said?.skipped && rest.some((w) => w.at > gesture.at);
    return said === undefined || hidden ? next : next.say({ ...said, at: now });
  }

  /** Экран прочитан заново: вопрос и устаревание сняты, замечания остаются. */
  read(now: number): PageWords {
    return this.turn(now, ({ offline: _, confirm: _c, stale: _s, ...w }) => {
      const { note: _n, ...rest } = w;
      return w.next === undefined
        ? w.issues && { at: w.at, issues: w.issues }
        : { ...rest, note: w.next };
    });
  }

  /** Экран прочитать не вышло. */
  unread(now: number): PageWords {
    return this.turn(now, (w) =>
      w.lost === undefined
        ? undefined
        : PageWords.plain(w, w.lost, w.after ?? w.lost),
    );
  }

  /** Приложение ответило отказом на чтение, начатое в `since`: сомнение закрыто. */
  refused(now: number, since = now): PageWords {
    return new PageWords(
      this.list.filter((w) => w.doubt === undefined || w.at > since),
    ).unread(now);
  }

  /** Экран открывают повтором. */
  reopened(now: number): PageWords {
    return this.turn(now, (w) => {
      const said = w.after ?? w.lost;
      if (said === undefined) return undefined;
      const { after: _, ...rest } = PageWords.plain(w, said, said);
      return { ...rest, lost: said };
    });
  }

  /** Связь пропала. */
  broken(now: number): PageWords {
    return this.turn(now, PageWords.offline);
  }

  /** «Проверить», нажатое в `since`, прочитало экран. */
  checked(since: number, now: number): PageWords {
    const { checked } = PAGE_NOTES;
    return this.pressed(since).turn(now, (w) =>
      w.doubt === undefined || w.at > since
        ? w
        : {
            ...w,
            at: now,
            note: checked,
            next: checked,
            doubt: { ...w.doubt, checked: true },
          },
    );
  }

  /** Проверить начатое до `since` не удалось; `why` — отказ чтения, если он был. */
  unchecked(since: number, now: number, why?: string): PageWords {
    const reason = why === undefined ? '' : `: ${why.replace(/[.!?…]$/, '')}`;
    // Слова о самой отправке одни на всех: вторая причина была бы повтором.
    const own = this.list.find((w) => w.doubt?.unsaved)?.doubt?.check;
    return this.turn(now, (w) => {
      if (w.doubt === undefined || w.at > since) return w;
      const { checked: _, ...doubt } = w.doubt;
      const note = `${PAGE_NOTES.unchecked}${reason}. ${own ?? doubt.check}`;
      // Свой текст «без связи» повторил бы то, что уже сказано здесь.
      const { offline: _o, ...rest } = w;
      return { ...rest, note, next: note, doubt };
    });
  }

  /** Прочитанное не показано: ждавшее чтения говорит сейчас. */
  kept(now: number): PageWords {
    return this.turn(now, (w) =>
      PageWords.waits(w) && w.lost !== undefined
        ? PageWords.plain(w, w.lost, w.next ?? w.lost)
        : w,
    );
  }

  /** Нажато «Проверить»: сообщения и вопрос до нажатия сняты, сомнение — нет. */
  pressed(since: number): PageWords {
    return new PageWords(
      this.list.filter(
        (w) => !w.passing && (w.at > since || w.doubt !== undefined),
      ),
    );
  }

  /** Есть непроверенное действие. */
  get doubted(): boolean {
    return this.list.some((w) => w.doubt !== undefined);
  }

  /** Заметка: сообщения по порядку, сомнение — последним, у кнопки. */
  get note(): string | undefined {
    const said = [
      ...this.list.filter((w) => w.doubt === undefined),
      ...this.list.filter((w) => w.doubt !== undefined),
    ].flatMap((w) => (w.note === undefined ? [] : [w.note]));
    // Другой текст сомнения уже говорит об отправленном раньше.
    const covered = this.list.some(
      (w) => w.doubt && w.note !== PAGE_NOTES.earlier,
    );
    const notes = [...new Set(said)].filter(
      (text) => !(covered && text === PAGE_NOTES.earlier),
    );
    return notes.length === 0
      ? undefined
      : notes
          .map((text, index) =>
            index === notes.length - 1 || /[.!?…]$/.test(text)
              ? text
              : `${text}.`,
          )
          .join(' ');
  }

  get issues(): readonly FieldIssue[] {
    return this.list.flatMap((w) => w.issues ?? []);
  }

  get confirm(): PendingConfirm | undefined {
    return this.list.findLast((w) => w.confirm !== undefined)?.confirm;
  }

  /** «Отмена»: вопрос снят, остальное сказанное остаётся. */
  declined(): PageWords {
    return new PageWords(this.list.filter((w) => w.confirm === undefined));
  }

  /** Вопрос задан после `since`. */
  asked(since: number): boolean {
    return this.list.some((w) => w.confirm !== undefined && w.at > since);
  }

  get stale(): PageStaleReason | undefined {
    return this.list.findLast((w) => w.stale !== undefined)?.stale;
  }

  /** Сказанное без слов об устаревании. */
  get unstale(): PageWords {
    return new PageWords(this.list.filter((w) => w.stale === undefined));
  }

  /** Что остаётся после жеста: сказанное позже, ещё не показанное, сомнение. */
  private after({ at }: PageGesture): PageWord[] {
    return this.list.filter(
      (w) =>
        !w.passing &&
        (w.at > at ||
          PageWords.waits(w) ||
          (w.doubt !== undefined && !w.doubt.checked)),
    );
  }

  /** Каждому слову — его новый вид; показанное впервые сказано сейчас. */
  private turn(
    now: number,
    step: (word: PageWord) => PageWord | undefined,
  ): PageWords {
    return new PageWords(
      this.list.flatMap((w) => {
        const next = step(w);
        if (next === undefined) return [];
        const shown = PageWords.waits(w) && next.note !== undefined;
        return [shown ? { ...next, at: now } : next];
      }),
    );
  }

  /** Слово ждёт чтения: человеку ещё ничего не показано. */
  private static waits(w: PageWord): boolean {
    return (
      w.note === undefined && w.issues === undefined && w.confirm === undefined
    );
  }

  /** Слово без связи: свой текст, а сомнение после чтения — уже о прошлом. */
  static offline(this: void, w: PageWord): PageWord {
    const note = w.offline ?? w.note;
    const next = w.doubt === undefined ? w.next : w.lost;
    return {
      ...w,
      ...(note === undefined ? {} : { note }),
      ...(next === undefined ? {} : { next }),
    };
  }

  private static plain(w: PageWord, note: string, next: string): PageWord {
    const { offline: _, issues: _i, confirm: _c, stale: _s, ...rest } = w;
    return { ...rest, note, next };
  }

  /** После сомнения было другое действие: слова — что речь не о нём. */
  private static earlier(w: PageWord): PageWord {
    const { earlier } = PAGE_NOTES;
    return w.doubt === undefined
      ? w
      : {
          ...w,
          note: earlier,
          next: earlier,
          lost: earlier,
          doubt: { key: w.doubt.key, check: earlier },
        };
  }
}

import {
  AddressCodec,
  type AddressJson,
  type AnyUiAppDef,
  UiIds,
} from 'dmg-ui';
import type { PageClient } from '../client/page-client';
import type { PageInboxEntry, PageSession } from '../client/page-client.types';
import type { PageLink } from '../view/page-form.types';
import type { PageNotes } from '../view/page-notes';
import { shellTime } from './shell-time';

export type ShellNoteLink = {
  readonly label: string;
  readonly address: AddressJson;
};

/** Уведомление в полосе каркаса: всё, что рисуют, — готовыми словами. */
export type ShellNote = {
  /** Порядковый номер во вкладке. */
  readonly key: string;
  /** Когда пришло — «19:05». */
  readonly at: string;
  readonly label: string;
  readonly text?: string;
  readonly links: readonly ShellNoteLink[];
  readonly outlinks: readonly PageLink[];
};

type ShellNotesSpec = {
  readonly app: AnyUiAppDef;
  readonly client: Pick<PageClient, 'inbox' | 'forgetNote' | 'session'>;
  /** Часы страницы, мс. */
  readonly now: () => number;
  load(): Promise<PageNotes>;
  fault(): void;
};

type Row = { readonly entry: PageInboxEntry; readonly note: ShellNote };

/**
 * Уведомления каркаса: подпись — из Def сразу, слова — когда приехал их кусок;
 * не приехал — остаётся подпись.
 * @see ./shell-notes.test.ts
 */
export class ShellNotes {
  private readonly ids: UiIds;
  private readonly codec: AddressCodec;
  private words: PageNotes | undefined;
  private asked = false;
  private count = 0;
  private rows: readonly Row[] = [];
  private shown: readonly ShellNote[] = [];
  private readonly heard = new Set<() => void>();

  constructor(private readonly spec: ShellNotesSpec) {
    this.ids = new UiIds(spec.app.set);
    this.codec = new AddressCodec(spec.app.set);
    spec.client.inbox().subscribe((entries) => {
      if (entries.length > 0) this.prepare();
      this.take(entries);
    });
  }

  /** Старые впереди. */
  get list(): readonly ShellNote[] {
    return this.shown;
  }

  /** Перемены списка; текущий не отдаётся. */
  watch(listener: () => void): () => void {
    this.heard.add(listener);
    return () => this.heard.delete(listener);
  }

  /** Взять слова: раз на вкладку. */
  prepare(): void {
    if (this.asked) return;
    this.asked = true;
    this.spec.load().then(
      (words) => {
        this.words = words;
        if (this.rows.length === 0) return;
        this.publish(
          this.rows.map(({ entry, note }) => ({
            entry,
            note: { ...note, ...this.text(entry) },
          })),
        );
      },
      () => this.spec.fault(),
    );
  }

  /** «Скрыть»: убрать из входящих; незнакомый ключ — ничего. */
  forget(key: string): void {
    const row = this.rows.find(({ note }) => note.key === key);
    if (row !== undefined) this.spec.client.forgetNote(row.entry);
  }

  /** Прежние записи — как были: время и ключ у них свои. */
  private take(entries: readonly PageInboxEntry[]): void {
    if (entries.length === 0 && this.rows.length === 0) return;
    this.publish(
      entries.flatMap(
        (entry) =>
          this.rows.find((row) => row.entry === entry) ?? this.row(entry),
      ),
    );
  }

  private publish(rows: readonly Row[]): void {
    this.rows = rows;
    this.shown = rows.map(({ note }) => note);
    for (const listener of [...this.heard]) listener();
  }

  private row(entry: PageInboxEntry): Row[] {
    const def = this.ids.findNotification(entry.notification);
    if (def === undefined) return [];
    this.count += 1;
    const { context }: PageSession = this.spec.client.session().get();
    const note: ShellNote = {
      key: String(this.count),
      at: shellTime(context, this.spec.now()),
      label: def.label,
      ...this.text(entry),
      links: entry.links.flatMap((address): ShellNoteLink[] => {
        const to = this.codec.decode(address);
        if (!to.ok) return [];
        const { screen } = to.value;
        return [{ label: def.linkLabel(screen) ?? screen.label, address }];
      }),
      outlinks: entry.outlinks ?? [],
    };
    return [{ entry, note }];
  }

  /** Бросок представления — без слов, только подпись. */
  private text(entry: PageInboxEntry): { readonly text?: string } {
    try {
      const text = this.words?.text(entry.notification, entry.data);
      return text === undefined ? {} : { text };
    } catch {
      this.spec.fault();
      return {};
    }
  }
}

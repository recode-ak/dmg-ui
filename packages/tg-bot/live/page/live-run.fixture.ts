import type { ChatCase } from '../../testing/case/chat-case.types';
import type {
  LiveButton,
  LiveChat,
  LiveConfig,
  LiveMessage,
  LiveStore,
  LiveTexts,
  LiveTime,
} from './live-run.types';
import { LiveText } from './live-text';

/** Тексты dev-режима в форме D-UI-213 — как их собирает `liveWalk`. */
export const LIVE_TEXTS: LiveTexts = {
  persona: '/persona',
  list: 'Персоны: /persona <ключ>',
  line: ' — ',
  switched: 'Дальше ты — {name} ({key}).',
  mark: '→ {name}\n',
  clock: '/clock',
  clockStatus: 'Часы: ',
  clockFailed: 'Колбэк сдвига не удался',
};

/** Персоны dev-бота заглушки. */
export const LIVE_PERSONS: Readonly<Record<string, string>> = {
  anna: 'Анна',
  boris: 'Борис',
};

type Rows = readonly (readonly (string | LiveButton)[])[];

/**
 * Заданные часы: `sleep` двигает время и исполняет запланированное к этому
 * моменту — ожидание панели без таймеров (TST-04).
 */
export class LiveClock implements LiveTime {
  private at = 0;
  private readonly plan: { at: number; run: () => void }[] = [];

  now(): number {
    return this.at;
  }

  async sleep(ms: number): Promise<void> {
    this.at += ms;
    for (const item of this.plan.filter((p) => p.at <= this.at)) {
      this.plan.splice(this.plan.indexOf(item), 1);
      item.run();
    }
  }

  /** Через `ms` от текущего момента. */
  later(ms: number, run: () => void): void {
    this.plan.push({ at: this.at + ms, run });
  }
}

/**
 * Чат dev-бота без DOM: `/persona` и `/persona <ключ>` отвечает сам, прочее —
 * реакция теста `onSend`, `onPress`; сообщения персонам — с пометкой адресата.
 */
export class LiveFakeChat implements LiveChat {
  readonly sent: string[] = [];
  readonly pressed: { id: string; label: string }[] = [];
  onSend: (text: string) => void = () => {};
  onPress: (id: string, label: string) => void = () => {};
  /** Бот молчит на `/persona`. */
  silent = false;
  persons: Readonly<Record<string, string>> = LIVE_PERSONS;
  shownToast = '';
  /** Заголовок открытого чата. */
  room = 'Учебный бот';
  readonly markup = 'сообщение заглушки';
  readonly feed = 'лента заглушки';
  private readonly list: LiveMessage[] = [];
  private next = 1;

  constructor(readonly clock: LiveClock) {}

  messages(): readonly LiveMessage[] {
    return this.list.map((m) => ({ ...m, rows: m.rows.map((r) => [...r]) }));
  }

  async send(text: string): Promise<void> {
    this.sent.push(text);
    this.add(text, [], true);
    const [command, key] = text.split(' ');
    if (command === LIVE_TEXTS.persona && !this.silent) {
      this.add(
        key === undefined
          ? [
              LIVE_TEXTS.list,
              ...Object.entries(this.persons).map(
                ([k, n]) => `${k}${LIVE_TEXTS.line}${n}`,
              ),
            ].join('\n')
          : LiveText.fill(LIVE_TEXTS.switched, {
              name: this.persons[key] ?? key,
              key,
            }),
      );
      return;
    }
    this.onSend(text);
  }

  press(id: string, label: string): boolean {
    const message = this.list.find((m) => m.id === id);
    const button = message?.rows
      .flat()
      .find((b) => !b.link && LiveText.same(b.label, label));
    if (button === undefined) return false;
    this.pressed.push({ id, label: button.label });
    this.onPress(id, button.label);
    return true;
  }

  toast(): string {
    return this.shownToast;
  }

  title(): string {
    return this.room;
  }

  /** Сообщение бота персоне `key` (с пометкой) или dev-аккаунту (`key` нет); id ленты. */
  to(key: string | undefined, text: string, rows: Rows = []): string {
    const mark =
      key === undefined
        ? ''
        : LiveText.fill(LIVE_TEXTS.mark, { name: this.persons[key] ?? key });
    return this.add(`${mark}${text}`, rows, false);
  }

  /** Правка сообщения на месте: текст и/или кнопки. */
  edit(id: string, change: { text?: string; rows?: Rows }): void {
    const index = this.list.findIndex((m) => m.id === id);
    const old = this.list[index] as LiveMessage;
    const { to } = LiveText.addressed(old.text, LIVE_TEXTS.mark);
    const mark =
      to === undefined ? '' : LiveText.fill(LIVE_TEXTS.mark, { name: to });
    this.list[index] = {
      ...old,
      text: change.text === undefined ? old.text : `${mark}${change.text}`,
      rows:
        change.rows === undefined ? old.rows : LiveFakeChat.rows(change.rows),
    };
  }

  private add(text: string, rows: Rows = [], out = false): string {
    const id = String(this.next++);
    this.list.push({ id, text, rows: LiveFakeChat.rows(rows), out });
    return id;
  }

  private static rows(rows: Rows): LiveButton[][] {
    return rows.map((row) =>
      row.map((b) => (typeof b === 'string' ? { label: b, link: false } : b)),
    );
  }
}

/** Хранилище вкладки в памяти. */
export class LiveMemoryStore implements LiveStore {
  readonly data = new Map<string, string>();

  read(key: string): string | null {
    return this.data.get(key) ?? null;
  }

  write(key: string, value: string): void {
    this.data.set(key, value);
  }
}

/** Конфиг панели с кейсом. */
export const liveConfig = (chatCase: ChatCase): LiveConfig => ({
  case: chatCase,
  texts: LIVE_TEXTS,
});

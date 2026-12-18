import type { Clock } from 'dmg-core/app';
import type { BotApi } from 'dmg-ui/tg-bot';

// Бот продукта из рецепта «Бот продукта: кейс, dev-режим, панель»
// (docs/guides/bot-recipe.md): сборка с напоминаниями на своих часах и узел
// над портом Bot API. Порт — параметр: мир тестов даёт подставной, dev-режим —
// с перенаправлением персонам, бой — адаптер транспорта продукта. Узел здесь
// написан руками; у продукта на dmg-ui это сборка бесед (как `RunnerBot`).

/** Люди бота по ключу — они же персоны мира тестов и dev-режима. */
export const CALL_PERSONS = {
  anna: { telegram: 7350001234, name: 'Анна' },
  boris: { telegram: 7350005678, name: 'Борис' },
};

/** Человек бота: id его личного чата и имя. */
type CallPerson = { readonly telegram: number; readonly name: string };

/** Части апдейта Telegram, которые читает узел. */
type CallUpdate = {
  readonly message?: { readonly text?: string; readonly chat: { id: number } };
  readonly callback_query?: {
    readonly id: string;
    readonly data?: string;
    readonly from: { readonly id: number };
  };
};

const DAY_MS = 86_400_000;

/** Сборка продукта: напоминание через сутки по её часам. */
export class CallApp {
  private readonly listeners = new Set<(chat: number) => Promise<void>>();
  private reminders: { readonly chat: number; readonly at: number }[] = [];

  constructor(private readonly clock: Clock) {}

  remind(chat: number): void {
    this.reminders.push({ chat, at: this.clock() + DAY_MS });
  }

  /** Подписка на наступившие напоминания; итог — отписка. */
  onDue(listener: (chat: number) => Promise<void>): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Колбэк часов продукта: наступившие напоминания — подписчикам. */
  async runDue(): Promise<void> {
    const now = this.clock();
    const due = this.reminders.filter((reminder) => reminder.at <= now);
    this.reminders = this.reminders.filter((reminder) => reminder.at > now);
    for (const { chat } of due) {
      for (const listener of this.listeners) await listener(chat);
    }
  }
}

/** Узел бота: `/start` — кого позвать; позвать, «Иду», напомнить завтра. */
export class CallBot {
  private unsubscribe = () => {};

  constructor(
    private readonly app: CallApp,
    private readonly api: BotApi,
  ) {}

  start(): void {
    this.unsubscribe = this.app.onDue(async (chat) => {
      await this.api.sendMessage({
        chat_id: chat,
        text: 'Напоминание: позови кого-нибудь',
      });
    });
  }

  async receive(update: unknown): Promise<void> {
    const { message, callback_query: press } = update as CallUpdate;
    if (message?.text === '/start') await this.greet(message.chat.id);
    if (press !== undefined) await this.press(press);
  }

  /** Приём ждёт свои отправки сам: ждать нечего. */
  async settled(): Promise<void> {}

  close(): void {
    this.unsubscribe();
  }

  private async greet(chat: number): Promise<void> {
    const me = CallBot.entry(chat);
    if (me === undefined) {
      await this.api.sendMessage({ chat_id: chat, text: 'Не знаю тебя' });
      return;
    }
    const others = Object.entries(CALL_PERSONS).filter(
      ([key]) => key !== me[0],
    );
    await this.api.sendMessage({
      chat_id: chat,
      text: `Привет, ${me[1].name}! Кого позвать?`,
      reply_markup: {
        inline_keyboard: [
          ...others.map(([key, p]) => [
            { text: p.name, callback_data: `call:${key}` },
          ]),
          [{ text: '⏰ Напомнить завтра', callback_data: 'remind' }],
        ],
      },
    });
  }

  private async press(
    press: NonNullable<CallUpdate['callback_query']>,
  ): Promise<void> {
    const [key, me] = CallBot.entry(press.from.id) ?? [];
    const [action, other] = (press.data ?? '').split(':');
    const to = Object.entries(CALL_PERSONS).find(([k]) => k === other)?.[1];
    let toast = 'Не понял';
    if (me !== undefined && action === 'call' && to !== undefined) {
      await this.api.sendMessage({
        chat_id: to.telegram,
        text: `${me.name} зовёт`,
        reply_markup: {
          inline_keyboard: [[{ text: 'Иду', callback_data: `go:${key}` }]],
        },
      });
      toast = `Зову: ${to.name}`;
    } else if (me !== undefined && action === 'go' && to !== undefined) {
      await this.api.sendMessage({
        chat_id: to.telegram,
        text: `${me.name} идёт`,
      });
      toast = `${to.name} узнает`;
    } else if (me !== undefined && action === 'remind') {
      this.app.remind(me.telegram);
      toast = 'Напомню через сутки';
    }
    await this.api.answerCallbackQuery({
      callback_query_id: press.id,
      text: toast,
    });
  }

  /** Ключ и человек по id его чата; чужой — `undefined`. */
  private static entry(telegram: number): [string, CallPerson] | undefined {
    return Object.entries(CALL_PERSONS).find(
      ([, p]) => p.telegram === telegram,
    );
  }
}

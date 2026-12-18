import type { BotApi } from 'dmg-ui/tg-bot';
import { checkTelegramPersons } from '../testing/world/check-telegram-persons';
import type { TelegramPersonData } from '../testing/world/telegram-world.types';
import { DevBotApi } from './dev-bot-api';
import { DEV_PERSONAS_TEXTS } from './dev-personas.const';
import type {
  DevInbound,
  DevPersonasSpec,
  DevUpdate,
  DevUpdateChat,
  DevUpdateUser,
} from './dev-personas.types';

/**
 * Подмена личности dev-режима (D-UI-213): dev-аккаунт играет персон — людей
 * мира тестов. Команды и подмена — только у личных апдейтов dev-аккаунта.
 *
 * @see dev-personas.test.ts
 */
export class DevPersonas {
  private current: string | undefined;
  /** Адресат сообщения dev-чата по его `message_id`: нажатие идёт от него. */
  private readonly addressees = new Map<number, string>();
  private readonly keys = new Map<number, string>();

  /** Неверное объявление — исключение до приёма. */
  constructor(private readonly spec: DevPersonasSpec) {
    if (!Number.isSafeInteger(spec.dev) || spec.dev <= 0) {
      throw new Error('DevPersonas: dev — id Telegram, целое больше 0');
    }
    const entries = Object.entries(spec.persons);
    if (entries.length === 0) {
      throw new Error('DevPersonas: персон нет — некого играть');
    }
    checkTelegramPersons('DevPersonas', spec.persons);
    for (const [key, { telegram }] of entries) {
      if (telegram === spec.dev) {
        throw new Error(`DevPersonas: у «${key}» telegram dev-аккаунта`);
      }
      this.keys.set(telegram, key);
    }
  }

  /** Пометка адресата — первая строка перенаправленного текста. */
  static mark(name: string): string {
    return `→ ${name}\n`;
  }

  /** Порт Bot API с перенаправлением исходящих персонам в dev-чат. */
  wrap(api: BotApi): BotApi {
    return new DevBotApi({
      api,
      dev: this.spec.dev,
      keyOf: (chat) => this.keys.get(chat),
      mark: (key) => DevPersonas.mark(this.person(key)?.name ?? key),
      sent: (messageId, key) => this.addressees.set(messageId, key),
    });
  }

  /** Апдейт Telegram → ответ команды или апдейт узлу; не бросает. */
  async receive(update: unknown): Promise<DevInbound> {
    const raw = (
      typeof update === 'object' && update !== null ? update : {}
    ) as DevUpdate;
    const { message, callback_query: press } = raw;
    if (this.fromDev(message?.from, message?.chat)) {
      return this.message(update, message ?? {});
    }
    if (this.fromDev(press?.from, press?.message?.chat)) {
      const key = this.addressees.get(Number(press?.message?.message_id));
      return { kind: 'update', update: this.substituted(raw, key) };
    }
    return { kind: 'update', update };
  }

  /** Апдейт dev-аккаунта в его личном чате с ботом; группа — не его. */
  private fromDev(
    from: DevUpdateUser | undefined,
    chat: DevUpdateChat | undefined,
  ): boolean {
    return from?.id === this.spec.dev && chat?.type === 'private';
  }

  /** Личный текст dev-аккаунта: команда — ответ; иначе — от текущей персоны. */
  private async message(
    update: unknown,
    message: NonNullable<DevUpdate['message']>,
  ): Promise<DevInbound> {
    const text = typeof message.text === 'string' ? message.text : '';
    const [command, key] = text.trim().split(/\s+/);
    if (command === DEV_PERSONAS_TEXTS.command) {
      return this.reply(this.switch(key ?? ''));
    }
    const clock = await this.spec.clock?.command(text);
    if (clock !== undefined) return this.reply(clock);
    return { kind: 'update', update: this.substituted(update, this.current) };
  }

  /**
   * Копия апдейта от персоны `key`: автор и чат — её `telegram`, ника нет
   * (ник dev-аккаунта не попадает в её запись). Нет персоны — апдейт как есть.
   */
  private substituted(update: unknown, key: string | undefined): unknown {
    const person = this.person(key);
    if (person === undefined) return update;
    const copy = structuredClone(update as DevUpdate);
    const part = copy.message ?? copy.callback_query;
    const chat = copy.message?.chat ?? copy.callback_query?.message?.chat;
    if (part?.from !== undefined) {
      part.from.id = person.telegram;
      delete part.from.username;
    }
    if (chat !== undefined) chat.id = person.telegram;
    return copy;
  }

  /** Ключ персоны — смена и `info` с ключом; иначе список (чужой ключ — первой строкой). */
  private switch(key: string): string {
    const person = this.person(key);
    if (person === undefined) {
      const head = key === '' ? [] : [DEV_PERSONAS_TEXTS.unknown(key)];
      return [...head, ...this.list()].join('\n');
    }
    this.current = key;
    this.spec.logger.info('DevPersonas', 'персона', { key });
    return DEV_PERSONAS_TEXTS.switched(person.name, key);
  }

  private list(): string[] {
    return [
      DEV_PERSONAS_TEXTS.list,
      ...Object.entries(this.spec.persons).map(([key, { name }]) =>
        DEV_PERSONAS_TEXTS.line(key, name),
      ),
    ];
  }

  private person(key: string | undefined): TelegramPersonData | undefined {
    if (key === undefined || !Object.hasOwn(this.spec.persons, key)) {
      return undefined;
    }
    return this.spec.persons[key];
  }

  private reply(text: string): DevInbound {
    return { kind: 'reply', reply: { chat_id: this.spec.dev, text } };
  }
}

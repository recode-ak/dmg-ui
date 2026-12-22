import type { BotApi } from 'dmg-ui/tg-bot';
import { checkTelegramPersons } from '../testing/world/check-telegram-persons';
import { DevBotApi } from './dev-bot-api';
import { devClockCommand } from './dev-clock';
import { DEV_PERSONAS_TEXTS } from './dev-personas.const';
import type {
  DevInbound,
  DevPersona,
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
    for (const [key, { telegram, role }] of entries) {
      DevPersonas.checkRole(key, role);
      if (telegram === spec.dev) {
        throw new Error(`DevPersonas: у «${key}» telegram dev-аккаунта`);
      }
      this.keys.set(telegram, key);
    }
  }

  /** Роль дописывается в скобках: непарные скобки сломали бы разбор списка. */
  private static checkRole(key: string, role: unknown): void {
    if (role === undefined) return;
    const fail = (what: string): never => {
      throw new Error(`DevPersonas: у «${key}» ${what}`);
    };
    if (typeof role !== 'string' || role.trim() === '') fail('пустое role');
    const text = role as string;
    if (text.includes('\n')) fail('в role перевод строки');
    let depth = 0;
    for (const sign of text) {
      if (sign === '(') depth += 1;
      if (sign === ')') depth -= 1;
      if (depth < 0) break;
    }
    if (depth !== 0) fail('в role непарные скобки');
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

  /**
   * Апдейт Telegram → ответ команды, апдейт узлу или отказ: апдейт любого
   * вида, где действует (`from`) id персоны не от dev-аккаунта, узлу не идёт —
   * персону играет только dev-аккаунт. Не бросает.
   */
  async receive(update: unknown): Promise<DevInbound> {
    const raw = (
      typeof update === 'object' && update !== null ? update : {}
    ) as DevUpdate;
    const { message, callback_query: press } = raw;
    const from = DevPersonas.actor(raw);
    const chat = message?.chat ?? press?.message?.chat;
    if (from?.id === this.spec.dev) {
      if (!this.private(chat)) return { kind: 'update', update };
      if (message !== undefined) return this.message(update, message);
      const key = this.addressees.get(Number(press?.message?.message_id));
      return { kind: 'update', update: this.substituted(raw, key) };
    }
    const key = this.keys.get(Number(from?.id));
    if (key === undefined) return { kind: 'update', update };
    this.spec.logger.info(
      'DevPersonas',
      'апдейт с id персоны не от dev-аккаунта отклонён',
      { key },
    );
    return { kind: 'ignored' };
  }

  /**
   * Действующий апдейта — `from` его части: у апдейта Telegram она одна
   * (`message`, `chat_join_request`…), рядом только `update_id`.
   */
  private static actor(raw: DevUpdate): DevUpdateUser | undefined {
    const part = Object.values(raw).find(
      (value) => typeof value === 'object',
    ) as { from?: DevUpdateUser } | null | undefined;
    return part?.from;
  }

  /** Личный чат с ботом; в группе dev-аккаунт — сам собой. */
  private private(chat: DevUpdateChat | undefined): boolean {
    return chat?.type === 'private';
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
    const clock =
      this.spec.clock === undefined
        ? undefined
        : await devClockCommand(this.spec.clock, text);
    if (clock !== undefined) return this.reply(clock);
    return { kind: 'update', update: this.substituted(update, this.current) };
  }

  /**
   * Копия апдейта от персоны `key`: автор — заново из её `telegram` и `name`
   * (данные dev-аккаунта не попадают в её запись), чат — её `telegram`. Нет
   * персоны — апдейт как есть.
   */
  private substituted(update: unknown, key: string | undefined): unknown {
    const person = this.person(key);
    if (person === undefined) return update;
    const copy = structuredClone(update as DevUpdate);
    const part = copy.message ?? copy.callback_query;
    const chat = copy.message?.chat ?? copy.callback_query?.message?.chat;
    if (part?.from !== undefined) {
      part.from = {
        id: person.telegram,
        is_bot: false,
        first_name: person.name,
      };
    }
    if (chat !== undefined) chat.id = person.telegram;
    return copy;
  }

  /**
   * Ключ или номер персоны — смена и `info` с ключом; иначе список (чужой
   * ключ — первой строкой).
   */
  private switch(wanted: string): string {
    const key = this.person(wanted) === undefined ? this.keyAt(wanted) : wanted;
    const person = this.person(key);
    if (key === undefined || person === undefined) {
      return this.list(
        wanted === '' ? [] : [DEV_PERSONAS_TEXTS.unknown(wanted)],
      );
    }
    this.current = key;
    this.spec.logger.info('DevPersonas', 'персона', { key });
    return DEV_PERSONAS_TEXTS.switched(person.name, key);
  }

  /** Ключ по номеру в списке: с единицы, без ведущих нулей. */
  private keyAt(number: string): string | undefined {
    if (!/^[1-9]\d*$/.test(number)) return undefined;
    return Object.keys(this.spec.persons)[Number(number) - 1];
  }

  /** Ответ списком после `head`; не влезает с ролями — весь список без них. */
  private list(head: string[]): string {
    const text = (roles: boolean): string =>
      [
        ...head,
        DEV_PERSONAS_TEXTS.list,
        '',
        ...Object.entries(this.spec.persons).map(
          ([key, person], at) =>
            `${at + 1}. ${DevPersonas.row(key, person, roles)}`,
        ),
      ].join('\n');
    const full = text(true);
    return full.length <= DEV_PERSONAS_TEXTS.limit ? full : text(false);
  }

  /** Имя на «)» без роли — с «(без роли)»: иначе его хвост прочтётся ролью. */
  private static row(
    key: string,
    { name, role }: DevPersona,
    roles: boolean,
  ): string {
    const shown =
      (roles ? role : undefined) ??
      (name.endsWith(')') ? DEV_PERSONAS_TEXTS.noRole : undefined);
    const tail = shown === undefined ? '' : DEV_PERSONAS_TEXTS.role(shown);
    return `${DEV_PERSONAS_TEXTS.line(key, name)}${tail}`;
  }

  private person(key: string | undefined): DevPersona | undefined {
    if (key === undefined || !Object.hasOwn(this.spec.persons, key)) {
      return undefined;
    }
    return this.spec.persons[key];
  }

  private reply(text: string): DevInbound {
    return { kind: 'reply', reply: { chat_id: this.spec.dev, text } };
  }
}

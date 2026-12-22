import type { BotApi } from 'dmg-ui/tg-bot';

/** Порт продукта, dev-чат и персоны глазами перенаправления (D-UI-213). */
export type DevBotApiSpec = {
  readonly api: BotApi;
  readonly dev: number;
  /** Ключ персоны по id её чата; не персона — `undefined`. */
  readonly keyOf: (chat: number) => string | undefined;
  /** Пометка адресата: первая строка текста с переводом строки. */
  readonly mark: (key: string) => string;
  /** Сообщение dev-чата `message_id` адресовано персоне `key`. */
  readonly sent: (messageId: number, key: string) => void;
};

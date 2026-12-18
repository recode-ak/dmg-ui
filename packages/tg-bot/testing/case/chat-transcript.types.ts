import type { BotApiCall } from '../bot-api/memory-bot-api.types';
import type { TelegramWorldStep } from '../world/telegram-world.types';

/** Что стенограмма берёт у мира: журнал порта, шаги, люди и кто нажимал. */
export type ChatTranscriptSpec = {
  readonly journal: readonly BotApiCall[];
  /** Начало стенограммы в журнале: раньше — только счёт отправок. */
  readonly since: number;
  readonly steps: readonly TelegramWorldStep[];
  /** Люди мира: id чата, имя, uuid. */
  readonly people: readonly {
    readonly telegram: number;
    readonly name: string;
    readonly uuid: string;
  }[];
  /** id нажатия → id нажавшего: нажатия, прошедшие через мир. */
  readonly pressers: ReadonlyMap<string, number>;
};

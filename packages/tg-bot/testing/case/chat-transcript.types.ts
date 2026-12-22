import type {
  BotApiCall,
  BotApiCallOutcome,
} from '../bot-api/memory-bot-api.types';
import type { TelegramWorldStep } from '../world/telegram-world.types';

/** Что стенограмма берёт у мира: журнал порта и исход вызова, шаги, люди и кто нажимал. */
export type ChatTranscriptSpec = {
  readonly journal: readonly BotApiCall[];
  /** Исход вызова журнала (`MemoryBotApi.outcome`). */
  readonly outcome: (call: BotApiCall) => BotApiCallOutcome | undefined;
  /** Начало стенограммы в журнале. */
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

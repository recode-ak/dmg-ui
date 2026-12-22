import type { MemoryBotApi } from '../bot-api/memory-bot-api';
import type { BotChatLine } from '../bot-api/memory-bot-api.types';
import type { ChatClockShift } from './chat-case.types';

/** Человек мира глазами исполнителя кейса. */
export type ChatWalkPerson = {
  readonly data: { readonly telegram: number; readonly name: string };
  say(text: string): Promise<void>;
  press(label: string): Promise<void>;
  pressIn(text: string, label: string): Promise<void>;
  lines(): readonly BotChatLine[];
  answer(): string | undefined;
};

/** Что исполнитель кейса берёт у мира. */
export type ChatWalkHost = {
  readonly telegram: MemoryBotApi;
  /** Ключ есть в `persons` мира. */
  has(key: string): boolean;
  person(key: string): ChatWalkPerson;
  clock(shift: ChatClockShift): Promise<void>;
  /** Составной шаг: одна запись `label` на все действия `run`. */
  group(label: string, run: () => Promise<void>): Promise<void>;
  /** Дописать к подписи последнего шага. */
  annotate(suffix: string): void;
  /** Подпись последнего шага. */
  label(): string;
  /** Сколько шагов записал мир. */
  steps(): number;
  /** Стенограмма с шага `from` (с нуля), номера — с единицы. */
  transcript(from: number): string;
};

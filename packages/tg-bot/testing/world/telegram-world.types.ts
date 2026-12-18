import type { Identified, Timestamp } from 'dmg-core';
import type { TestWorld, WorldSpec } from 'dmg-core/testing';
import type { MemoryUiObserver } from 'dmg-ui/testing';
import type { MemoryBotApi } from '../bot-api/memory-bot-api';
import type { TestUpdates } from '../updates/test-updates';

/** Данные человека мира Telegram: id его личного чата (он же id человека) и имя. */
export type TelegramPersonData = {
  readonly telegram: number;
  readonly name: string;
};

/**
 * Счётчики мира вместо случайных значений беседы: id запросов следа и эпохи
 * ссылок. Общие для всех узлов мира: перезапуск счёт не сбрасывает.
 */
export type TelegramWorldIds = {
  readonly requestIds: () => string;
  readonly epochs: () => string;
};

/** Порты слоя, которые мир отдаёт узлу бота продукта. */
export type TelegramWorldPorts = {
  readonly telegram: MemoryBotApi;
  readonly observer: MemoryUiObserver;
  readonly ids: TelegramWorldIds;
};

/**
 * Узел бота продукта: запуск (уведомления, меню), приём апдейта, ожидание
 * принятого и закрытие. Продукт с библиотекой Telegram подаёт свой приём
 * узлом поверх порта `telegram`.
 */
export type TelegramWorldNode = {
  start(): void | Promise<void>;
  receive(update: unknown): Promise<void>;
  settled(): Promise<void>;
  close(): void | Promise<void>;
};

/**
 * Что мир Telegram получает от теста: поля мира ядра (`app` — первым полем,
 * `seed` получает мир ядра) и свои — узел бота, уборка продукта, колбэк
 * сдвига часов.
 */
export type TelegramWorldSpec<
  A,
  P extends TelegramPersonData,
  U extends Identified,
> = WorldSpec<A, P, U, TestWorld<A, P>> & {
  /** Узел бота над сборкой и портами мира; перезапуск строит его заново. */
  readonly bot: (app: A, ports: TelegramWorldPorts) => TelegramWorldNode;
  /** Уборка продукта (каталог данных) — после всех доставок и закрытия узла. */
  readonly cleanup?: () => void | Promise<void>;
  /**
   * Колбэк сдвига часов продукта — тот же, что у dev-часов: шаг часов мира
   * (`world.clock`, шаг `clock` кейса) зовёт его после `setNow` с прежним
   * моментом, затем ждёт оседания.
   */
  readonly onClock?: (app: A, before: Timestamp) => void | Promise<void>;
};

/** Что человеку мира нужно от мира: порт, построитель апдейтов и шаг с оседанием. */
export type TelegramPersonHost = {
  readonly telegram: MemoryBotApi;
  readonly updates: TestUpdates;
  /** Запись шага с подписью, сборка апдейта (бросок — шаг уже записан), апдейт узлу, оседание. */
  act(label: string, update: () => unknown): Promise<void>;
};

/** Шаг мира для стенограммы: подпись и начало его вызовов в журнале порта. */
export type TelegramWorldStep = {
  readonly label: string;
  readonly from: number;
};

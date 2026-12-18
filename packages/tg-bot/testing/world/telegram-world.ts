import type { Identified } from 'dmg-core';
import { TestWorld } from 'dmg-core/testing';
import { MemoryUiObserver } from 'dmg-ui/testing';
import { MemoryBotApi } from '../bot-api/memory-bot-api';
import { TestUpdates } from '../updates/test-updates';
import { TelegramPerson } from './telegram-person';
import type {
  TelegramPersonData,
  TelegramWorldIds,
  TelegramWorldNode,
  TelegramWorldPorts,
  TelegramWorldSpec,
} from './telegram-world.types';

/**
 * Мир сквозного теста бота (D-UI-209) над миром ядра (D-136 ядра): сборка
 * продукта на портах мира ядра, узел бота продукта над подставным Telegram,
 * наблюдателем и счётчиками мира, люди — собеседники со своим чатом. Шаг
 * человека и `receive` ждут оседания: шина, беседы узла, уведомления — без
 * пауз. Узел перезапускается над той же сборкой; уборка — после всех доставок.
 */
export class TelegramWorld<
  A,
  P extends TelegramPersonData = TelegramPersonData,
  U extends Identified = Identified,
> {
  readonly telegram: MemoryBotApi;
  readonly observer: MemoryUiObserver;
  readonly updates = new TestUpdates();
  private readonly people = new Map<string, TelegramPerson<P>>();
  /** Нет — перезапуск не дал нового узла. */
  private node: TelegramWorldNode | undefined;
  private unwait: () => void;
  private cleaning: Promise<void> | undefined;

  private constructor(
    /** Мир ядра: сборка, сев, `time`, `setNow`, `as`, `rows`, `stop`. */
    readonly core: TestWorld<A, P, U>,
    private readonly spec: TelegramWorldSpec<A, P, U>,
    private readonly ports: TelegramWorldPorts,
    node: TelegramWorldNode,
  ) {
    this.telegram = ports.telegram;
    this.observer = ports.observer;
    this.node = node;
    this.unwait = this.wait(node);
  }

  /**
   * Проверка людей → мир ядра (сборка, сев, запуск) → узел и его `start`.
   * Неверные люди — исключение до сборки; сбой сборки или узла — уборка
   * сделанного и та же ошибка.
   */
  static async create<
    A,
    P extends TelegramPersonData = TelegramPersonData,
    U extends Identified = Identified,
  >(spec: TelegramWorldSpec<A, P, U>): Promise<TelegramWorld<A, P, U>> {
    TelegramWorld.check(spec.persons ?? {});
    const ports: TelegramWorldPorts = {
      telegram: new MemoryBotApi(),
      observer: new MemoryUiObserver(),
      ids: TelegramWorld.counters(),
    };
    let core: TestWorld<A, P, U> | undefined;
    let node: TelegramWorldNode | undefined;
    try {
      core = await TestWorld.create<A, P, U>(spec);
      node = spec.bot(core.app, ports);
      await node.start();
      return new TelegramWorld(core, spec, ports, node);
    } catch (error) {
      // Первичная ошибка важнее: сбои уборки сделанного её не заменяют.
      await Promise.resolve(node?.close()).catch(() => {});
      await core?.stop().catch(() => {});
      // События заданий, кончившихся в остановке, — до уборки продукта.
      await core?.settled().catch(() => {});
      await Promise.resolve(spec.cleanup?.()).catch(() => {});
      throw error;
    }
  }

  /** Человек по ключу — один объект на ключ; ключ вне `persons` — исключение ядра. */
  person(key: string): TelegramPerson<P> {
    const known = this.people.get(key);
    if (known !== undefined) return known;
    const { uuid, data } = this.core.person(key);
    const person = new TelegramPerson(this, key, uuid, data);
    this.people.set(key, person);
    return person;
  }

  /** Апдейт, которого нет у человека (заявка, повтор `update_id`), — узлу, затем оседание. */
  async receive(update: unknown): Promise<void> {
    await this.live().receive(update);
    await this.settled();
  }

  /** Мир осел: шина доставлена, узел обработал принятое (D-136 ядра). */
  settled(): Promise<void> {
    return this.core.settled();
  }

  /**
   * Новый узел над той же сборкой и тем же Telegram; старый закрыт и не
   * ожидается. Сбой `bot` или `start` нового — та же ошибка, узла в мире нет
   * (шаг — исключение), уборка не закрывает закрытое повторно.
   */
  async restart(): Promise<void> {
    await this.settled();
    const old = this.live();
    this.unwait();
    this.unwait = () => {};
    this.node = undefined;
    await old.close();
    const node = this.spec.bot(this.core.app, this.ports);
    try {
      await node.start();
    } catch (error) {
      await Promise.resolve(node.close()).catch(() => {});
      throw error;
    }
    this.node = node;
    this.unwait = this.wait(node);
  }

  /**
   * Оседание → остановка запуска → оседание (события заданий, кончившихся в
   * остановке) → закрытие узла → уборка продукта. Сбой шага не отменяет
   * следующих, первая ошибка — в конце; повтор — тот же итог.
   */
  cleanup(): Promise<void> {
    this.cleaning ??= this.clean();
    return this.cleaning;
  }

  private async clean(): Promise<void> {
    const errors: unknown[] = [];
    const step = async (run: () => unknown): Promise<void> => {
      try {
        await run();
      } catch (error) {
        errors.push(error);
      }
    };
    await step(() => this.settled());
    await step(() => this.core.stop());
    await step(() => this.settled());
    await step(() => {
      this.unwait();
      return this.node?.close();
    });
    await step(() => this.spec.cleanup?.());
    if (errors.length > 0) throw errors[0];
  }

  /** Узел мира; перезапуск не дал нового — исключение. */
  private live(): TelegramWorldNode {
    if (this.node === undefined) {
      throw new Error('TelegramWorld: узла нет — перезапуск не удался');
    }
    return this.node;
  }

  /** Ожидающий мира ядра — этот узел, а не тот, что будет после перезапуска. */
  private wait(node: TelegramWorldNode): () => void {
    return this.core.awaiting(() => node.settled());
  }

  /** `telegram` — целое больше 0 и у каждого свой, `name` не пуст. */
  private static check(persons: Readonly<Record<string, TelegramPersonData>>) {
    const owners = new Map<number, string>();
    for (const [key, { telegram, name }] of Object.entries(persons)) {
      if (!Number.isSafeInteger(telegram) || telegram <= 0) {
        throw new Error(`TelegramWorld: у «${key}» telegram — целое больше 0`);
      }
      if (typeof name !== 'string' || name.trim() === '') {
        throw new Error(`TelegramWorld: у «${key}» пустое name`);
      }
      const owner = owners.get(telegram);
      if (owner !== undefined) {
        throw new Error(`TelegramWorld: «${owner}» и «${key}» — один telegram`);
      }
      owners.set(telegram, key);
    }
  }

  /** `r-<n>` и `e` + 4 знака base36 (эпоха — 5 знаков `[0-9a-z]`). */
  private static counters(): TelegramWorldIds {
    let requests = 0;
    let epochs = 0;
    return {
      requestIds: () => {
        requests += 1;
        return `r-${requests}`;
      },
      epochs: () => {
        epochs += 1;
        return `e${epochs.toString(36).padStart(4, '0')}`;
      },
    };
  }
}

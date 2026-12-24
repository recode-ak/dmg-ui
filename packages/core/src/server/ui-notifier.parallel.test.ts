import { describe, expect, test } from 'bun:test';
import { ok } from 'dmg-core';
import { ModuleApi } from 'dmg-core/app';
import { AwaitingBus, MemoryLogger, testUuid } from 'dmg-core/testing';
import { TaskEvents, TodoModuleDef } from 'dmg-core/testing/example';
import { MemoryUiObserver } from '../../testing/memory-ui-observer';
import { UiScene } from '../../testing/ui-arch';
import {
  envelopeOf,
  STUB_PEOPLE,
  StubRecipientCallers,
  StubTransport,
} from '../../testing/ui-server.fixture';
import type { AnyNotificationDef } from '../manifest/notification-def.types';
import { AppCodeLoaders } from '../runtime/app-code-loaders';
import { CodeLoader, CodeLoaders } from '../runtime/code-loaders';
import { NotificationCode } from '../runtime/notification-code';
import type { UiRecord } from '../runtime/ui-observer.types';
import type { Place } from '../screen/action-context.types';
import { ModuleApiDispatch } from './module-api-dispatch';
import type { DeliveredNotification, PersonPlaces } from './server.types';
import { UiNotifier } from './ui-notifier';

// Получатели одного события идут не по одному: до четырёх сразу, начинают в
// порядке списка, сбой или зависание одного остальных не держат.

/** Поля события с получателями; порядок полей — порядок списка. */
const FIELDS = ['r1', 'r2', 'r3', 'r4', 'r5', 'r6'] as const;
const RECIPIENTS = FIELDS.map((_, at) => testUuid(at + 1));
const [FIRST, SECOND, THIRD] = RECIPIENTS as [string, string, string];

const manyNotification = UiScene.notification('many', {
  recipients: { from: 'payload', fields: [...FIELDS] },
});

const scene = new UiScene({
  screens: [],
  notifications: [manyNotification],
});

/** Зона получателя, на которой код уведомления бросает. */
const BROKEN_ZONE = 'Asia/Oral';

class ManyCode extends NotificationCode<AnyNotificationDef> {
  override async load({ place }: { readonly place?: Place }) {
    if (place?.timeZone === BROKEN_ZONE) throw new Error('код сломан');
    return ok({});
  }
}

const codes = AppCodeLoaders.of(scene.app, [
  CodeLoaders.of(scene.module, [
    CodeLoader.notification(manyNotification, async () => new ManyCode()),
  ]),
]);

/** Доставка, которую держит тест: начатые по порядку и завершение каждой. */
class HeldDelivery {
  readonly started: string[] = [];
  private readonly gates = new Map<string, () => void>();
  private waiters: { count: number; resolve: () => void }[] = [];

  constructor(private readonly held: (recipient: string) => boolean) {}

  async deliver(notification: DeliveredNotification): Promise<void> {
    const { recipient } = notification;
    this.started.push(recipient);
    for (const waiter of this.waiters) {
      if (this.started.length >= waiter.count) waiter.resolve();
    }
    if (!this.held(recipient)) return;
    await new Promise<void>((resolve) => this.gates.set(recipient, resolve));
  }

  release(recipient: string): void {
    this.gates.get(recipient)?.();
  }

  reached(count: number): Promise<void> {
    if (this.started.length >= count) return Promise.resolve();
    return new Promise<void>((resolve) => {
      this.waiters.push({ count, resolve });
    });
  }
}

type Setup = {
  /** Сколько получателей из списка у события. */
  readonly count: number;
  readonly delivery: { deliver(n: DeliveredNotification): Promise<void> };
  readonly people?: PersonPlaces;
  readonly observer?: MemoryUiObserver;
};

/** Уведомитель на заглушках; событие опубликовано, доставка ещё может идти. */
const publish = ({
  count,
  delivery,
  people,
  observer = new MemoryUiObserver(),
}: Setup) => {
  const bus = new AwaitingBus();
  const logger = new MemoryLogger();
  new UiNotifier({
    app: scene.app,
    codes,
    dispatch: new ModuleApiDispatch([
      new ModuleApi(TodoModuleDef, new StubTransport(), logger),
    ]),
    people: people ?? STUB_PEOPLE,
    callers: new StubRecipientCallers(),
    delivery,
    observer,
    context: { bus, logger },
  }).start();
  const payload = Object.fromEntries(
    FIELDS.slice(0, count).map((field, at) => [field, RECIPIENTS[at]]),
  );
  bus.publish(envelopeOf(TaskEvents.assigned, payload, 'e-1', 'r-many'));
  return { done: () => bus.delivered(), observer, logger };
};

describe('UiNotifier — получатели одного события не по одному', () => {
  test('доставка первому зависла — второй получил', async () => {
    const delivery = new HeldDelivery((recipient) => recipient === FIRST);
    const { done, observer } = publish({ count: 2, delivery });

    await delivery.reached(2);
    await Bun.sleep(0);

    expect(observer.records).toContainEqual(
      expect.objectContaining({ kind: 'notified', recipient: SECOND }),
    );
    delivery.release(FIRST);
    await done();
  });

  test('шесть получателей — сразу ровно четыре; завершение одного начинает пятого; начало — по списку', async () => {
    const delivery = new HeldDelivery(() => true);
    const { done } = publish({ count: 6, delivery });

    await delivery.reached(4);
    await Bun.sleep(0);
    expect(delivery.started).toEqual(RECIPIENTS.slice(0, 4));

    delivery.release(THIRD);
    await delivery.reached(5);
    await Bun.sleep(0);
    expect(delivery.started).toEqual(RECIPIENTS.slice(0, 5));

    delivery.release(FIRST);
    await delivery.reached(6);
    expect(delivery.started).toEqual(RECIPIENTS);
    for (const recipient of RECIPIENTS) delivery.release(recipient);
    await done();
  });

  test('сбой места, кода и доставки у одного — остальные получили', async () => {
    const delivered: string[] = [];
    const { done, observer } = publish({
      count: 6,
      people: {
        place: async (uuid, trace) => {
          if (uuid === FIRST) throw new Error('база мест недоступна');
          const place = await STUB_PEOPLE.place(uuid, trace);
          return uuid === SECOND ? { ...place, timeZone: BROKEN_ZONE } : place;
        },
      },
      delivery: {
        deliver: async ({ recipient }) => {
          if (recipient === THIRD) throw new Error('канал недоступен');
          delivered.push(recipient);
        },
      },
    });

    await done();

    expect(delivered.toSorted()).toEqual(RECIPIENTS.slice(3).toSorted());
    const kinds = Object.fromEntries(
      RECIPIENTS.map((recipient) => [
        recipient,
        observer.records.flatMap((record) =>
          'recipient' in record && record.recipient === recipient
            ? [record.kind]
            : [],
        ),
      ]),
    );
    expect(kinds).toEqual({
      [FIRST]: [],
      [SECOND]: [],
      [THIRD]: ['undelivered'],
      ...Object.fromEntries(
        RECIPIENTS.slice(3).map((recipient) => [recipient, ['notified']]),
      ),
    });
    expect(observer.kinds().filter((kind) => kind === 'refused')).toHaveLength(
      1,
    );
    expect(observer.kinds().filter((kind) => kind === 'defect')).toHaveLength(
      1,
    );
  });

  test('бросок наблюдателя у первого — остальные пять получили, сбой в логе', async () => {
    /** Наблюдатель, ломающийся на записи первого получателя. */
    class BrokenObserver extends MemoryUiObserver {
      override record(entry: UiRecord): void {
        if ('recipient' in entry && entry.recipient === FIRST) {
          throw new Error('наблюдатель сломан');
        }
        super.record(entry);
      }
    }
    const delivered: string[] = [];
    const { done, observer, logger } = publish({
      count: 6,
      observer: new BrokenObserver(),
      delivery: {
        deliver: async ({ recipient }) => {
          if (recipient !== FIRST) await Bun.sleep(1);
          delivered.push(recipient);
        },
      },
    });

    await done();

    // Обработка события не кончается раньше доставок остальным.
    expect(delivered.toSorted()).toEqual(RECIPIENTS.toSorted());
    expect(observer.kinds()).toEqual(Array(5).fill('notified'));
    expect(logger.records).toMatchObject([
      {
        level: 'error',
        message: 'сбой уведомления получателя',
        meta: { error: 'наблюдатель сломан' },
      },
    ]);
  });
});

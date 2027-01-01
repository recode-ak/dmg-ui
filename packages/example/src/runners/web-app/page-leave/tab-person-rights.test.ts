import { describe, expect, it } from 'bun:test';
import { ok, UserCaller } from 'dmg-core';
import {
  AwaitingBus,
  MemoryLogger,
  testUuid,
  useTempDir,
} from 'dmg-core/testing';
import { ExampleApp, type ExampleUser } from 'dmg-core/testing/example';
import { ApiAppDispatch, UiServer } from 'dmg-ui/server';
import { MemoryUiObserver } from 'dmg-ui/testing';
import { T0 } from 'dmg-ui/testing/fixtures';
import {
  type ClientEnd,
  PageClient,
  PageHost,
  PageReconnector,
  type PageSocket,
  type ServerLink,
} from 'dmg-ui/web-ui';
import { ManualPageClock } from 'dmg-ui/web-ui/testing';
import { ExampleUiSetDef } from '../../../platform/ui';
import { exampleCodes } from '../../example-codes';
import { examplePagesRoutes } from '../../web/example-pages.routes';
import { ExamplePagesUiAppDef } from '../../web/example-pages.ui-app';
import { exampleSubjectWire } from '../../web/example-subject.wire';
import { TabPerson } from './tab-person';

// Права после сбоя их пересчёта (D-UI-239) — вся цепочка: настоящие
// `PageHost`, `PageReconnector`, `PageClient` и `TabPerson`; сокет в памяти.

const A = testUuid(1);
const tmp = useTempDir('example-web-app-tab-rights-');

/**
 * Сколько ждём файловых операций домена: срок, а не число оборотов — под
 * нагрузкой они идут дольше любого счёта.
 */
const UNTIL_MS = 5_000;

/** Прокрутить провод и файловые операции, пока не выполнится условие. */
const until = async (done: () => boolean): Promise<void> => {
  const deadline = performance.now() + UNTIL_MS;
  while (!done()) {
    if (performance.now() > deadline) throw new Error('условие не наступило');
    await new Promise((resolve) => setImmediate(resolve));
  }
};

/** Сокет вкладки прямо в хост: строки и закрытие — следующей задачей. */
const socketTo = (host: PageHost<ExampleUser>): PageSocket => {
  let link: ServerLink | undefined;
  let closed: (code: number) => void = () => {};
  return {
    listen: (events) => {
      closed = events.closed;
      void host
        .connect('tA', (text) => setImmediate(() => events.message(text)))
        .then((connected) => {
          if (connected.ok) link = connected.value;
          else events.closed(4403);
        });
    },
    send: (text) => void link?.receive(text),
    close: () => {
      link?.close();
      setImmediate(() => closed(1000));
    },
  };
};

const uuidOf = ({ context }: ClientEnd): string | undefined =>
  context.subject === undefined
    ? undefined
    : exampleSubjectWire.revive(context.subject).uuid;

describe('вкладка человека: права не пересчитались и вернулись', () => {
  it('context без субъекта → конец закрыт → новое соединение → права и экран', async () => {
    const context = { bus: new AwaitingBus(), logger: new MemoryLogger() };
    const example = new ExampleApp(
      { mode: 'test', dataDir: tmp().path, users: [A] },
      { ...context, clock: () => T0 },
    );
    const api = new ApiAppDispatch(example.api);
    const rights = { broken: false };
    let reads = 0;
    const host = new PageHost<ExampleUser>({
      app: ExamplePagesUiAppDef,
      server: new UiServer({
        app: ExamplePagesUiAppDef,
        set: ExampleUiSetDef,
        dispatch: {
          dispatch: (request) => {
            if (request.uc.name === 'listTasks') reads += 1;
            return api.dispatch(request);
          },
        },
        context,
      }),
      tokens: async () => A,
      callers: {
        resolve: async (uuid) =>
          ok(new UserCaller<ExampleUser>({ uuid, hasRole: () => false })),
      },
      places: {
        place: async () => ({ locale: 'ru-RU', timeZone: 'Asia/Oral' }),
      },
      subjectToWire: (subject) => {
        if (rights.broken) throw new Error('перевод сломан');
        return exampleSubjectWire.toWire(subject);
      },
      logger: context.logger,
    });
    const clock = new ManualPageClock();
    let sockets = 0;
    const reconnector = new PageReconnector({
      sockets: () => {
        sockets += 1;
        return socketTo(host);
      },
      clock,
      random: () => 0,
    });
    const end = await reconnector.connect();
    const client = new PageClient({
      app: ExamplePagesUiAppDef,
      codes: exampleCodes({}, ExamplePagesUiAppDef),
      routes: examplePagesRoutes,
      end,
      observer: new MemoryUiObserver(),
      clock,
      reviveSubject: exampleSubjectWire.revive,
      faults: () => {},
    });
    const left: unknown[] = [];
    const tab = new TabPerson({
      person: A,
      uuidOf,
      who: () => Promise.reject(new Error('спрашивать незачем')),
      attach: (next) => client.attach(next),
      guest: async () => {},
      signOut: () => {},
      leave: () => left.push('leave'),
      marked: () => false,
    });
    reconnector.follow(end, (next) => tab.next(next));
    tab.first(end);
    await client.route('/');
    const before = reads;

    rights.broken = true;
    await host.renew(A);
    await until(() => client.session().get().link === 'offline');

    rights.broken = false;
    clock.advance(30_000);
    await until(
      () => sockets === 2 && client.session().get().link === 'online',
    );
    await until(() => client.region('main').stale === undefined);

    expect(sockets).toBe(2);
    expect(client.session().get()).toMatchObject({
      link: 'online',
      context: { subject: { uuid: A } },
    });
    expect(reads).toBeGreaterThan(before);
    expect(client.region('main')).toMatchObject({
      status: 'ready',
      refreshing: false,
    });
    expect(client.region('main').stale).toBeUndefined();
    expect(left).toEqual([]);
    reconnector.close();
  });
});

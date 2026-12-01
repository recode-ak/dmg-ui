import { describe, expect, test } from 'bun:test';
import { err, ok, type Result } from 'dmg-core';
import {
  AwaitingBus,
  MemoryLogger,
  testUuid,
  useTempDir,
} from 'dmg-core/testing';
import { ExampleApp } from 'dmg-core/testing/example';
import {
  CARD_ID,
  ExamplePagesUiAppDef,
  ExampleUiSetDef,
  exampleCodes,
  examplePagesRoutes,
  LIST_ID,
} from 'dmg-ui/example';
import { ApiAppDispatch, type PersonPlaces, UiServer } from 'dmg-ui/server';
import { MemoryUiObserver } from 'dmg-ui/testing';
import { T0 } from 'dmg-ui/testing/fixtures';
import * as v from 'valibot';
import { PageClient } from '../src/client/page-client';
import { PageText } from '../src/client/page-text';
import { PageHost } from '../src/server/page-host';
import { PageWire } from '../src/wire/page-wire';
import type { PageServerPort, ServerLink } from '../src/wire/page-wire.types';
import { examplePagesViews } from './text-views/example-pages.views';

// Пути отказа вкладки через провод: снимок одной личности под токеном другой
// упирается в сервер (вызывающий — по токену, чужая задача не отдаётся); сообщение сервера не по схеме отказывает
// ожидающую загрузку, а не вешает вкладку.

const A = testUuid(1);
const B = testUuid(2);
const tmp = useTempDir('dmg-ui-page-refusals-');
const places: PersonPlaces = {
  place: async () => ({ locale: 'ru-RU', timeZone: 'Asia/Oral' }),
};

const Listed = v.object({
  tasks: v.array(v.object({ uuid: v.string(), title: v.string() })),
});

/** Идентификатор задачи по названию из данных вида `main`: в форму уходит значение варианта, не подпись. */
const taskIdOf = (client: PageClient, title: string): string => {
  const { tasks } = v.parse(Listed, client.region('main').view?.data);
  const task = tasks.find((candidate) => candidate.title === title);
  if (task === undefined) throw new Error(`нет задачи ${title}`);
  return task.uuid;
};

/** Вкладка на проводе к `host` по токену. */
const tab = async (host: PageServerPort, token: string) => {
  const wire = new PageWire(host);
  const connected = await wire.connect(token);
  if (!connected.ok) throw new Error(`connect(${token}): отказ`);
  let requests = 0;
  const client = new PageClient({
    app: ExamplePagesUiAppDef,
    codes: exampleCodes({}, ExamplePagesUiAppDef),
    routes: examplePagesRoutes,
    end: connected.value,
    observer: new MemoryUiObserver(),
    requestIds: () => {
      requests += 1;
      return `${token}-${requests}`;
    },
  });
  return { wire, client, text: new PageText(client, examplePagesViews()) };
};

/** Учебное приложение, сервер UI и хост канала на личностях A и B. */
const world = () => {
  const bus = new AwaitingBus();
  const context = { bus, logger: new MemoryLogger() };
  const example = new ExampleApp(
    { mode: 'test', dataDir: tmp().path, users: [A, B] },
    { ...context, clock: () => T0 },
  );
  const server = new UiServer({
    set: ExampleUiSetDef,
    dispatch: new ApiAppDispatch(example.api),
    context,
  });
  const tokens = new Map([
    ['tA', A],
    ['tB', B],
  ]);
  const host = new PageHost({
    app: ExamplePagesUiAppDef,
    server,
    tokens: async (token) => tokens.get(token),
    callers: example.callers,
    places,
    logger: context.logger,
  });
  return { bus, host };
};

/** Сервер, который на `call` отвечает сообщением не по схеме провода. */
class BrokenServer implements PageServerPort {
  async connect(
    token: string,
    push: (text: string) => void,
  ): Promise<Result<ServerLink, 'refused'>> {
    if (token !== 't') return err('refused');
    push(
      JSON.stringify({
        kind: 'hello',
        context: {
          locale: 'ru-RU',
          timeZone: 'Asia/Oral',
          delegate: false,
          readOnly: false,
        },
      }),
    );
    return ok({
      receive: async (raw) => {
        if (raw.includes('"kind":"call"')) {
          push(
            JSON.stringify({
              kind: 'result',
              id: 'x'.repeat(257),
              result: ok([]),
            }),
          );
        }
      },
      close: () => {},
    });
  }
}

describe('PageClient — пути отказа через провод', () => {
  test('снимок вкладки A под токеном B: карточка задачи A — отказ сервера, данных A на странице нет', async () => {
    const w = world();
    const a = await tab(w.host, 'tA');
    await a.client.route('/');
    await a.client.submit('main', 'create', { title: 'Секрет' });
    await w.bus.delivered();
    await a.wire.settled();
    await a.client.submit('main', 'open', {
      taskId: taskIdOf(a.client, 'Секрет'),
    });
    expect(a.client.region('side').view?.screen).toBe(CARD_ID);
    const snapshot = JSON.parse(JSON.stringify(a.client.snapshot()));
    const b = await tab(w.host, 'tB');

    await b.client.resume(snapshot);

    expect(b.client.region('main').view?.screen).toBe(LIST_ID);
    const side = b.client.region('side').view;
    expect(side).toMatchObject({ screen: CARD_ID, status: 'refused' });
    expect(side?.data).toBeUndefined();
    expect(b.text.page()).not.toContain('Секрет');
  });

  test('ответ сервера не по схеме — загрузка отказана, а не висит; settled бросает', async () => {
    const wire = new PageWire(new BrokenServer());
    const connected = await wire.connect('t');
    if (!connected.ok) throw new Error('connect: отказ');
    const client = new PageClient({
      app: ExamplePagesUiAppDef,
      codes: exampleCodes({}, ExamplePagesUiAppDef),
      routes: examplePagesRoutes,
      end: connected.value,
      observer: new MemoryUiObserver(),
    });

    await client.route('/');

    expect(client.region('main').view).toMatchObject({
      screen: LIST_ID,
      status: 'refused',
      refusal: { code: 'SERVER_INTERNAL' },
    });
    expect(
      await wire.settled().then(
        () => 'тихо',
        () => 'бросил',
      ),
    ).toBe('бросил');
  });
});

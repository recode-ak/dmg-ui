import { describe, expect, test } from 'bun:test';
import { CoreErrors } from 'dmg-core';
import {
  AwaitingBus,
  MemoryLogger,
  testUuid,
  useTempDir,
} from 'dmg-core/testing';
import {
  CreateTaskUcDef,
  ExampleApp,
  type ExampleUser,
  ListTasksUcDef,
} from 'dmg-core/testing/example';
import {
  ExamplePagesUiAppDef,
  ExampleUiSetDef,
  exampleCodes,
  examplePagesRoutes,
  exampleSubjectWire,
} from 'dmg-ui/example';
import { ApiAppDispatch, type UcDispatch, UiServer } from 'dmg-ui/server';
import { MemoryUiObserver } from 'dmg-ui/testing';
import { T0 } from 'dmg-ui/testing/fixtures';
import { PageClient } from '../src/client/page-client';
import { PageHost } from '../src/server/page-host';
import { PageWire } from '../src/wire/page-wire';
import { MAX_SERVER_TEXT } from '../src/wire/page-wire.const';

// `PageClient.call` на настоящем сервере: повтор с ключом из исхода не пишет
// второй раз — ни после обрыва, ни после ответа длиннее предела (D-UI-238).

const A = testUuid(1);
const tmp = useTempDir('dmg-ui-page-call-');

const world = () => {
  const context = { bus: new AwaitingBus(), logger: new MemoryLogger() };
  const example = new ExampleApp(
    { mode: 'test', dataDir: tmp().path, users: [A] },
    { ...context, clock: () => T0 },
  );
  const api = new ApiAppDispatch(example.api);
  /** Ответ команды после исполнения раздут: длиннее предела строки сервера. */
  const inflate = { on: false };
  const padded: UcDispatch<ExampleUser> = {
    dispatch: async (request) => {
      const result = await api.dispatch(request);
      return inflate.on
        ? { ok: true, value: 'x'.repeat(MAX_SERVER_TEXT) }
        : result;
    },
  };
  const server = new UiServer({
    app: ExamplePagesUiAppDef,
    set: ExampleUiSetDef,
    dispatch: padded,
    context,
  });
  const host = new PageHost({
    app: ExamplePagesUiAppDef,
    server,
    tokens: async () => A,
    callers: example.callers,
    places: {
      place: async () => ({ locale: 'ru-RU', timeZone: 'Asia/Oral' }),
    },
    logger: context.logger,
  });

  const tab = async () => {
    const wire = new PageWire(host);
    const end = await wire.connect('tA');
    if (!end.ok) throw new Error('ожидалось соединение');
    const client = new PageClient({
      app: ExamplePagesUiAppDef,
      codes: exampleCodes({}, ExamplePagesUiAppDef),
      routes: examplePagesRoutes,
      end: end.value,
      observer: new MemoryUiObserver(),
      reviveSubject: exampleSubjectWire.revive,
    });
    return { wire, end: end.value, client };
  };

  const titles = async () => {
    const { client } = await tab();
    const list = await client.call(ListTasksUcDef, {});
    if (list.kind !== 'done') throw new Error(`список: ${list.kind}`);
    return list.value.map((task) => task.title);
  };

  return { inflate, tab, titles };
};

describe('PageClient.call на сервере', () => {
  test('обрыв после отправки — unknown; повтор с его ключом не пишет второй раз', async () => {
    const w = world();
    const first = await w.tab();

    const pending = first.client.call(CreateTaskUcDef, { title: 'Хлеб' });
    first.end.close();
    const lost = await pending;
    await first.wire.settled();
    if (lost.kind !== 'unknown') throw new Error(`исход: ${lost.kind}`);
    const second = await w.tab();
    const again = await second.client.call(
      CreateTaskUcDef,
      { title: 'Хлеб' },
      { requestId: lost.requestId },
    );

    expect(again.kind).toBe('done');
    expect(await w.titles()).toEqual(['Хлеб']);
  });

  test('ответ длиннее предела — refused, хотя записано; повтор с тем же ключом не пишет', async () => {
    const w = world();
    const { client } = await w.tab();

    w.inflate.on = true;
    const over = await client.call(CreateTaskUcDef, { title: 'Хлеб' });
    w.inflate.on = false;
    if (over.kind !== 'refused') throw new Error(`исход: ${over.kind}`);
    const again = await client.call(
      CreateTaskUcDef,
      { title: 'Хлеб' },
      { requestId: over.requestId },
    );

    expect(again.kind).toBe('done');
    expect(await w.titles()).toEqual(['Хлеб']);
  });

  test('тот же ключ с другим входом — refused «input» и второй раз тоже; новый ключ исполняет', async () => {
    const w = world();
    const { client } = await w.tab();
    const first = await client.call(
      CreateTaskUcDef,
      { title: 'Хлеб' },
      { requestId: 'key-1' },
    );
    expect(first.kind).toBe('done');
    const other = () =>
      client.call(CreateTaskUcDef, { title: 'Молоко' }, { requestId: 'key-1' });

    for (const outcome of [await other(), await other()]) {
      expect(outcome).toMatchObject({
        kind: 'refused',
        requestId: 'key-1',
        refusal: { code: CoreErrors.REQUEST_CONFLICT.code, reason: 'input' },
      });
    }
    const fresh = await client.call(CreateTaskUcDef, { title: 'Молоко' });

    expect(fresh.kind).toBe('done');
    expect(await w.titles()).toEqual(['Хлеб', 'Молоко']);
  });
});

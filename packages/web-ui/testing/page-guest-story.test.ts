import { describe, expect, test } from 'bun:test';
import {
  AppDef,
  allowAll,
  CoreErrors,
  type DomainError,
  GuestCaller,
  ModuleDef,
  ok,
  type Result,
  UseCaseDef,
} from 'dmg-core';
import {
  ApiApp,
  InProcInbox,
  InProcOutbox,
  InProcReplayStore,
  JsonlOperationLog,
  type ModuleDeps,
  ModuleFromDef,
  type ModuleMap,
  systemClock,
  UseCaseFromDef,
} from 'dmg-core/app';
import {
  AwaitingBus,
  MemoryLogger,
  testUuid,
  useTempDir,
} from 'dmg-core/testing';
import { type ExampleUser, ListTasksUcDef } from 'dmg-core/testing/example';
import {
  AppCodeLoaders,
  CodeLoader,
  CodeLoaders,
  ScreenCode,
  ScreenDef,
  UiAppDef,
  UiModuleDef,
  UiSetDef,
} from 'dmg-ui';
import { ApiAppDispatch, UiServer } from 'dmg-ui/server';
import { MemoryUiObserver } from 'dmg-ui/testing';
import * as v from 'valibot';
import { PageClient } from '../src/client/page-client';
import { PAGE_CHANNEL } from '../src/page-channel.const';
import { PageHost } from '../src/server/page-host';
import { PageWire } from '../src/wire/page-wire';

// Гость на настоящем сервере: что открыто гостю, решают `callers` операции
// (D-UI-237).

const tmp = useTempDir('dmg-ui-page-guest-');
const READ = 'readBoard';
const WRITE = 'pinNote';

const ReadBoardUcDef = UseCaseDef.define({
  name: READ,
  label: 'Доска',
  description: 'Записи доски.',
  type: 'query',
  aggregate: ListTasksUcDef.aggregate,
  callers: ['guest', 'user'],
  visible: true,
  policy: allowAll,
  input: v.object({}),
  output: v.array(v.string()),
  errors: [],
});

const PinNoteUcDef = UseCaseDef.define({
  name: WRITE,
  label: 'Приколоть',
  description: 'Добавляет запись на доску.',
  type: 'command',
  aggregate: ListTasksUcDef.aggregate,
  callers: ['user'],
  visible: true,
  policy: allowAll,
  input: v.object({}),
  output: v.object({}),
  errors: [],
});

const BoardModuleDef = ModuleDef.define({
  name: 'board',
  label: 'Доска',
  description: 'Доска объявлений.',
  dependsOn: [],
  aggregates: [ListTasksUcDef.aggregate],
  useCases: [ReadBoardUcDef, PinNoteUcDef],
  reactions: [],
  jobs: [],
});

class ReadBoardUc extends UseCaseFromDef<
  typeof ReadBoardUcDef,
  ModuleDeps,
  undefined,
  ExampleUser
> {
  constructor(deps: ModuleDeps, module: typeof BoardModuleDef) {
    super(ReadBoardUcDef, deps, module);
  }

  protected async load() {
    return ok(undefined);
  }

  protected async execute() {
    return ok(['Сбор в пятницу']);
  }
}

class PinNoteUc extends UseCaseFromDef<
  typeof PinNoteUcDef,
  ModuleDeps,
  undefined,
  ExampleUser
> {
  constructor(deps: ModuleDeps, module: typeof BoardModuleDef) {
    super(PinNoteUcDef, deps, module);
  }

  protected async load() {
    return ok(undefined);
  }

  protected async execute() {
    return ok({});
  }
}

const boardMap = {
  useCases: { [READ]: ReadBoardUc, [WRITE]: PinNoteUc },
  reactions: {},
  jobs: {},
} satisfies ModuleMap<typeof BoardModuleDef, ModuleDeps, ExampleUser>;

const BoardScreenDef = ScreenDef.define({
  name: 'board',
  label: 'Доска',
  description: 'Записи и кнопка добавления.',
  params: v.strictObject({}),
  reads: [ReadBoardUcDef],
  data: v.object({}),
  actions: {
    pin: {
      label: 'Приколоть',
      description: 'Добавить запись.',
      input: v.object({}),
      uc: PinNoteUcDef,
    },
  },
  exits: {},
  examples: {},
});

class BoardCode extends ScreenCode<typeof BoardScreenDef> {
  override async load(): Promise<Result<Record<string, never>, DomainError>> {
    return ok({});
  }
}

const BoardUiModuleDef = UiModuleDef.define({
  name: 'board',
  label: 'Доска',
  description: 'Доска объявлений.',
  screens: [BoardScreenDef],
  stories: [],
});

const BoardAppDef = AppDef.define({
  name: 'boardApp',
  label: 'Доска',
  description: 'Приложение доски.',
  modules: [BoardModuleDef],
  processes: [],
});

const BoardSetDef = UiSetDef.define({
  name: 'boardUi',
  label: 'Набор доски',
  description: 'Доска.',
  app: BoardAppDef,
  modules: [BoardUiModuleDef],
});

const BoardPagesDef = UiAppDef.define({
  name: 'boardPages',
  label: 'Доска на страницах',
  description: 'Приложение страниц доски.',
  set: BoardSetDef,
  channel: PAGE_CHANNEL,
  stories: [],
  entries: {
    start: {
      label: 'Доска',
      description: 'Вход приложения.',
      address: BoardScreenDef.at({}),
    },
  },
});

const guestTab = async () => {
  const context = { bus: new AwaitingBus(), logger: new MemoryLogger() };
  const api = new ApiApp<ExampleUser>(
    {
      ...context,
      clock: systemClock,
      mode: 'test',
      outbox: new InProcOutbox(context.bus),
      inbox: new InProcInbox(),
      replay: new InProcReplayStore({ clock: systemClock }),
      oplog: new JsonlOperationLog(tmp().path),
    },
    [
      {
        def: BoardModuleDef,
        create: (deps) =>
          new ModuleFromDef<typeof BoardModuleDef, ModuleDeps, ExampleUser>(
            BoardModuleDef,
            boardMap,
            deps,
          ),
      },
    ],
  );
  const host = new PageHost({
    app: BoardPagesDef,
    server: new UiServer({
      app: BoardPagesDef,
      set: BoardSetDef,
      dispatch: new ApiAppDispatch(api),
      context,
    }),
    tokens: async () => testUuid(100),
    callers: { resolve: async () => ok(new GuestCaller<ExampleUser>()) },
    places: {
      place: async () => ({ locale: 'ru-RU', timeZone: 'Asia/Oral' }),
    },
    logger: context.logger,
  });
  const end = await new PageWire(host).connect('g');
  if (!end.ok) throw new Error('ожидалось соединение');
  return new PageClient({
    app: BoardPagesDef,
    codes: AppCodeLoaders.of(BoardPagesDef, [
      CodeLoaders.of(BoardUiModuleDef, [
        CodeLoader.screen(BoardScreenDef, async () => new BoardCode()),
      ]),
    ]),
    routes: [],
    end: end.value,
    observer: new MemoryUiObserver(),
  });
};

describe('Гость на настоящем сервере', () => {
  test('query с callers guest — отвечает', async () => {
    const client = await guestTab();

    expect(await client.call(ReadBoardUcDef, {})).toEqual({
      kind: 'done',
      value: ['Сбор в пятницу'],
    });
  });

  test('command с callers user — UNAUTHORIZED', async () => {
    const client = await guestTab();

    expect(await client.call(PinNoteUcDef, {})).toMatchObject({
      kind: 'refused',
      refusal: { code: CoreErrors.UNAUTHORIZED.code },
    });
  });
});

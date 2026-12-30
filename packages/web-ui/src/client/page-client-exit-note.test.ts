import { describe, expect, test } from 'bun:test';
import { type DomainError, ok, type Result } from 'dmg-core';
import { testUuid } from 'dmg-core/testing';
import { ExampleAppDef } from 'dmg-core/testing/example';
import {
  type ActionSteps,
  type AnyScreenDef,
  AppCodeLoaders,
  CodeLoader,
  CodeLoaders,
  ScreenCode,
  ScreenDef,
  UiAppDef,
  UiModuleDef,
  UiSetDef,
} from 'dmg-ui';
import { MemoryUiObserver } from 'dmg-ui/testing';
import * as v from 'valibot';
import { ManualPageClock, MemoryPageHistory } from '../../testing';
import { PAGE_CHANNEL } from '../page-channel.const';
import type { ClientEnd } from '../wire/page-wire.types';
import { PageClient } from './page-client';

// Заметка выхода (D-UI-162): выход с `note: false` уходит к цели без
// подписи выхода в области; обычный выход подпись ставит, как прежде;
// подстановки `{путь}` подписи — из `data` исхода (D-UI-175). Заметка
// экрана (D-UI-175): готовый текст исхода `stayed`/`moved` — заметкой
// области, где остался экран или открылась цель.

/** Конец провода без вызовов UC: экран сцены их не делает. */
class SilentEnd implements ClientEnd {
  private readonly breaks: ((error: Error) => void)[] = [];
  readonly context;

  constructor(person = 1) {
    this.context = {
      locale: 'ru-RU',
      timeZone: 'Asia/Oral',
      delegate: false,
      readOnly: false,
      subject: { uuid: testUuid(person), roles: [] },
    };
  }

  onMessage(): void {}
  onBreak(handler: (error: Error) => void): void {
    this.breaks.push(handler);
  }
  drop(): void {
    for (const handler of this.breaks) handler(new Error('обрыв'));
  }
  close(): void {}
  send(): void {}
}

const LobbyScreenDef = ScreenDef.define({
  name: 'lobby',
  label: 'Лобби',
  description: 'Вход приложения: отсюда — к столу.',
  reads: [],
  data: v.object({}),
  actions: {
    go: {
      label: 'К столу',
      description: 'Переход к столу.',
      to: (): readonly AnyScreenDef[] => [DeskScreenDef],
    },
  },
});

const DeskScreenDef = ScreenDef.define({
  name: 'desk',
  label: 'Стол',
  description: 'Выход с заметкой и выход-навигация.',
  reads: [],
  data: v.object({}),
  actions: {
    finish: { label: 'Завершить', description: 'Работа окончена.' },
    leave: { label: 'В меню', description: 'Во вход приложения.' },
    hand: { label: 'Сдать', description: 'Выход с данными.' },
    drop: { label: 'Бросить', description: 'Выход с пустой подстановкой.' },
    mark: { label: 'Отметить', description: 'На месте с заметкой.' },
    away: {
      label: 'В лобби',
      description: 'Переход в лобби с заметкой.',
      to: (): readonly AnyScreenDef[] => [LobbyScreenDef],
    },
  },
  notes: {
    marked: {
      label: 'Отмечено: {who}.',
      description: 'Отметка сделана.',
      data: v.object({ who: v.pipe(v.string(), v.description('Кто')) }),
    },
    away: { label: 'Стол оставлен.', description: 'Переход в лобби.' },
  },
  exits: {
    done: { label: 'Работа завершена', description: 'Стол закрыт.' },
    menu: { label: 'В меню', description: 'Открываю меню.', note: false },
    handed: {
      label: 'Стол сдан: {who}',
      description: 'Передано дел: {count}.',
      data: v.object({
        who: v.pipe(v.string(), v.description('Кому')),
        count: v.pipe(v.number(), v.description('Сколько')),
      }),
    },
    dropped: {
      label: '{who}',
      description: 'Подпись — одна подстановка.',
      data: v.object({
        who: v.pipe(v.nullable(v.string()), v.description('Кому')),
      }),
    },
  },
});

class LobbyCode extends ScreenCode<typeof LobbyScreenDef> {
  override readonly actions: Partial<ActionSteps<typeof LobbyScreenDef>> = {
    go: { done: () => DeskScreenDef.at({}) },
  };

  override async load(): Promise<Result<Record<string, never>, DomainError>> {
    return ok({});
  }
}

class DeskCode extends ScreenCode<typeof DeskScreenDef> {
  override readonly actions: Partial<ActionSteps<typeof DeskScreenDef>> = {
    finish: { done: () => DeskScreenDef.exits.done.with() },
    leave: { done: () => DeskScreenDef.exits.menu.with() },
    hand: {
      done: () => DeskScreenDef.exits.handed.with({ who: 'Айгерим', count: 2 }),
    },
    drop: { done: () => DeskScreenDef.exits.dropped.with({ who: null }) },
    mark: {
      done: () => ({
        to: DeskScreenDef.at({}),
        note: DeskScreenDef.notes.marked.with({ who: 'Айгерим' }),
      }),
    },
    away: {
      done: () => ({
        to: LobbyScreenDef.at({}),
        note: DeskScreenDef.notes.away.with(),
      }),
    },
  };

  override async load(): Promise<Result<Record<string, never>, DomainError>> {
    return ok({});
  }
}

/** `id` экранов в наборе: набор/модуль/экран. */
const LOBBY_ID = 'deskUi/desks/lobby';
const DESK_ID = 'deskUi/desks/desk';

/** Загрузка экрана — микрозадачи: дать им пройти. */
const flush = async () => {
  for (let turn = 0; turn < 200; turn += 1) await Promise.resolve();
};

const DeskUiModuleDef = UiModuleDef.define({
  name: 'desks',
  label: 'Столы',
  description: 'Лобби и стол.',
  screens: [LobbyScreenDef, DeskScreenDef],
  stories: [],
});

const DeskSetDef = UiSetDef.define({
  name: 'deskUi',
  label: 'Набор стола',
  description: 'Лобби и стол с двумя выходами.',
  app: ExampleAppDef,
  modules: [DeskUiModuleDef],
});

const DeskAppDef = UiAppDef.define({
  name: 'deskPages',
  label: 'Стол на страницах',
  description: 'Приложение страниц лобби и стола.',
  set: DeskSetDef,
  channel: PAGE_CHANNEL,
  stories: [],
  entries: {
    start: {
      label: 'Лобби',
      description: 'Вход приложения.',
      address: LobbyScreenDef.at({}),
    },
  },
});

/** Сцена: где стоит стол и есть ли у вкладки история. */
type Scene = {
  readonly region: 'main' | 'side';
  readonly history?: MemoryPageHistory;
};

/**
 * Вкладка у стола: лобби, затем переход к столу. Стол в `main` — явным
 * размещением, иначе переход из `main` открывает его в `side`. Сторис нет —
 * цель выхода `back`: с историей — назад по ней, без неё — вход `start`
 * заново; из `side` — слой закрывается.
 */
const atDesk = async (scene: Scene) => {
  const client = new PageClient({
    app: DeskAppDef,
    codes: AppCodeLoaders.of(DeskAppDef, [
      CodeLoaders.of(DeskUiModuleDef, [
        CodeLoader.screen(LobbyScreenDef, async () => new LobbyCode()),
        CodeLoader.screen(DeskScreenDef, async () => new DeskCode()),
      ]),
    ]),
    routes: [],
    end: new SilentEnd(),
    observer: new MemoryUiObserver(),
    clock: new ManualPageClock(),
    ...(scene.region === 'main'
      ? { placements: [{ screen: DeskScreenDef, region: 'main' as const }] }
      : {}),
    ...(scene.history === undefined ? {} : { history: scene.history }),
  });
  if (scene.history === undefined) await client.route('/');
  else await client.boot();
  await client.submit('main', 'go', {});
  await flush();
  if (client.region(scene.region).view?.screen !== DESK_ID) {
    throw new Error(`сцена: стол не открылся в ${scene.region}`);
  }
  return client;
};

describe('PageClient — заметка выхода', () => {
  for (const [name, scene] of [
    ['main без истории — вход start', (): Scene => ({ region: 'main' })],
    [
      'main с историей — назад по истории',
      (): Scene => ({ region: 'main', history: new MemoryPageHistory('/') }),
    ],
  ] as const) {
    describe(name, () => {
      test('обычный выход — подпись выхода в области, лобби', async () => {
        const client = await atDesk(scene());

        const outcome = await client.submit('main', 'finish', {});
        await flush();

        expect(outcome).toMatchObject({ kind: 'exited', exit: 'done' });
        expect(client.region('main').note).toBe('Работа завершена');
        expect(client.region('main').view?.screen).toBe(LOBBY_ID);
      });

      test('выход с данными — подпись с подстановками, лобби', async () => {
        const client = await atDesk(scene());

        await client.submit('main', 'hand', {});
        await flush();

        expect(client.region('main').note).toBe('Стол сдан: Айгерим');
        expect(client.region('main').view?.screen).toBe(LOBBY_ID);
      });

      test('выход с note: false — лобби без подписи выхода', async () => {
        const client = await atDesk(scene());

        const outcome = await client.submit('main', 'leave', {});
        await flush();

        expect(outcome).toMatchObject({ kind: 'exited', exit: 'menu' });
        expect(client.region('main').note).toBeUndefined();
        expect(client.region('main').view?.screen).toBe(LOBBY_ID);
      });
    });
  }

  describe('side — слой закрывается', () => {
    test('обычный выход — подпись выхода у закрытого слоя', async () => {
      const client = await atDesk({ region: 'side' });

      await client.submit('side', 'finish', {});
      await flush();

      expect(client.region('side').view).toBeUndefined();
      expect(client.region('side').note).toBe('Работа завершена');
    });

    test('выход с данными — подпись с подстановками из data исхода', async () => {
      const client = await atDesk({ region: 'side' });

      await client.submit('side', 'hand', {});
      await flush();

      expect(client.region('side').note).toBe('Стол сдан: Айгерим');
    });

    test('подпись пуста после подстановки — слой закрыт без заметки', async () => {
      const client = await atDesk({ region: 'side' });

      await client.submit('side', 'drop', {});
      await flush();

      expect(client.region('side').view).toBeUndefined();
      expect(client.region('side').note).toBeUndefined();
    });

    test('выход с note: false — слой закрыт без подписи', async () => {
      const client = await atDesk({ region: 'side' });

      await client.submit('side', 'leave', {});
      await flush();

      expect(client.region('side').view).toBeUndefined();
      expect(client.region('side').note).toBeUndefined();
    });
  });
});

describe('PageClient — заметка выхода, пока менялся человек (D-UI-272)', () => {
  /** «Сдать»: назад по истории, лобби ещё грузится, связь пропала. */
  const leaving = async () => {
    let gate: Promise<void> | undefined;
    class SlowLobby extends LobbyCode {
      override async load() {
        await gate;
        return super.load();
      }
    }
    const end = new SilentEnd();
    const client = new PageClient({
      app: DeskAppDef,
      codes: AppCodeLoaders.of(DeskAppDef, [
        CodeLoaders.of(DeskUiModuleDef, [
          CodeLoader.screen(LobbyScreenDef, async () => new SlowLobby()),
          CodeLoader.screen(DeskScreenDef, async () => new DeskCode()),
        ]),
      ]),
      routes: [],
      end,
      observer: new MemoryUiObserver(),
      clock: new ManualPageClock(),
      placements: [{ screen: DeskScreenDef, region: 'main' as const }],
      history: new MemoryPageHistory('/'),
    });
    await client.boot();
    await client.submit('main', 'go', {});
    await flush();
    const open = Promise.withResolvers<void>();
    gate = open.promise;
    const work = client.submit('main', 'hand', {});
    await flush();
    end.drop();
    await flush();
    const back = async (person: number) => {
      const attaching = client.attach(new SilentEnd(person));
      await flush();
      open.resolve();
      await Promise.all([attaching, work]);
      await flush();
      expect(client.region('main').view?.screen).toBe(LOBBY_ID);
      return client.region('main').note;
    };
    return back;
  };

  test('пришёл другой — подписи выхода прежнего ему нет', async () => {
    expect(await (await leaving())(9)).toBeUndefined();
  });

  test('вернулся тот же — подпись на месте', async () => {
    expect(await (await leaving())(1)).toBe('Стол сдан: Айгерим');
  });
});

describe('PageClient — заметка экрана (D-UI-175)', () => {
  for (const region of ['main', 'side'] as const) {
    test(`${region}: stayed с заметкой — текст ядра заметкой области, экран на месте`, async () => {
      const client = await atDesk({ region });

      const outcome = await client.submit(region, 'mark', {});
      await flush();

      expect(outcome).toMatchObject({
        kind: 'stayed',
        note: 'Отмечено: Айгерим.',
      });
      expect(client.region(region).note).toBe('Отмечено: Айгерим.');
      expect(client.region(region).view?.screen).toBe(DESK_ID);
    });
  }

  test('moved с заметкой — текст ядра заметкой области цели', async () => {
    const client = await atDesk({ region: 'main' });

    await client.submit('main', 'away', {});
    await flush();

    // Лобби без размещения: переход из `main` открывает его в `side`.
    expect(client.region('side').view?.screen).toBe(LOBBY_ID);
    expect(client.region('side').note).toBe('Стол оставлен.');
    expect(client.region('main').note).toBeUndefined();
  });

  test('moved с заметкой из side — лобби в main, заметка там же', async () => {
    const client = await atDesk({ region: 'side' });

    await client.submit('side', 'away', {});
    await flush();

    expect(client.region('main').view?.screen).toBe(LOBBY_ID);
    expect(client.region('main').note).toBe('Стол оставлен.');
    expect(client.region('side').note).toBeUndefined();
  });
});

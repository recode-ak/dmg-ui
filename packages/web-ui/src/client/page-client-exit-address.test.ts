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
  type DataOf,
  type LoadContext,
  ScreenCode,
  ScreenDef,
  StoryDef,
  UiAppDef,
  UiModuleDef,
  UiSetDef,
} from 'dmg-ui';
import { MemoryUiObserver } from 'dmg-ui/testing';
import * as v from 'valibot';
import { ManualPageClock } from '../../testing';
import { PAGE_CHANNEL } from '../page-channel.const';
import type { ClientEnd } from '../wire/page-wire.types';
import { PageClient } from './page-client';
import { PAGE_DEFECTS } from './page-client.const';

// Цель исхода по данным выхода (`ScreenDef.atExit`): «Отправить» на сборе
// заявки — выход с номером, после него карточка новой заявки по адресу из
// данных выхода в корне, подпись выхода — заметкой корня; слой сбора
// закрывается. Адрес не собрался (нет поля, не по схеме) — цель `back` и
// запись `defect` наблюдателя без данных.

/** Конец провода без вызовов UC: экраны сцены их не делают. */
class SilentEnd implements ClientEnd {
  readonly context = {
    locale: 'ru-RU',
    timeZone: 'Asia/Oral',
    delegate: false,
    readOnly: false,
    subject: { uuid: testUuid(1), roles: [] },
  };
  onMessage(): void {}
  onBreak(): void {}
  close(): void {}
  send(): void {}
}

/** Данные выхода «Отправить»: задаёт сцена. */
type ExitData = { request: { id?: string }; number: number };

const HomeScreenDef = ScreenDef.define({
  name: 'home',
  label: 'Склад',
  description: 'Склад с переходом к сбору заявки.',
  reads: [],
  data: v.object({}),
  actions: {
    collect: {
      label: 'Собрать',
      description: 'Открывает сбор заявки.',
      to: (): readonly AnyScreenDef[] => [DraftScreenDef],
    },
  },
});

const DraftScreenDef = ScreenDef.define({
  name: 'draft',
  label: 'Сбор заявки',
  description: 'Заявка до отправки.',
  reads: [],
  data: v.object({}),
  actions: {
    submit: { label: 'Отправить', description: 'Подаёт заявку.' },
  },
  exits: {
    submitted: {
      label: 'Заявка №{number} подана.',
      description: 'Заявка подана, сбор закрыт.',
      data: v.object({
        request: v.object({
          id: v.optional(v.pipe(v.string(), v.description('Заявка'))),
        }),
        number: v.pipe(v.number(), v.description('Номер заявки')),
      }),
    },
  },
});

const CardScreenDef = ScreenDef.define({
  name: 'card',
  label: 'Карточка заявки',
  description: 'Заявка по номеру.',
  params: v.strictObject({
    requestId: v.pipe(v.string(), v.startsWith('r-'), v.description('Заявка')),
  }),
  reads: [],
  data: v.object({
    requestId: v.pipe(v.string(), v.description('Заявка')),
  }),
});

class HomeCode extends ScreenCode<typeof HomeScreenDef> {
  override readonly actions: Partial<ActionSteps<typeof HomeScreenDef>> = {
    collect: { done: () => DraftScreenDef.at({}) },
  };

  override async load(): Promise<Result<Record<string, never>, DomainError>> {
    return ok({});
  }
}

class DraftCode extends ScreenCode<typeof DraftScreenDef> {
  override readonly actions: Partial<ActionSteps<typeof DraftScreenDef>> = {
    submit: { done: () => DraftScreenDef.exits.submitted.with(this.exit) },
  };

  constructor(private readonly exit: ExitData) {
    super();
  }

  override async load(): Promise<Result<Record<string, never>, DomainError>> {
    return ok({});
  }
}

class CardCode extends ScreenCode<typeof CardScreenDef> {
  override async load(
    ctx: LoadContext<typeof CardScreenDef>,
  ): Promise<Result<DataOf<typeof CardScreenDef>, DomainError>> {
    return ok({ requestId: ctx.params.requestId });
  }
}

const SubmitStoryDef = StoryDef.define({
  name: 'submit',
  label: 'Подача заявки',
  description: 'Кладовщик собирает и подаёт заявку.',
  callers: ['user'],
  goal: 'чтобы заявка ушла на склад',
  start: HomeScreenDef,
  screens: [HomeScreenDef, DraftScreenDef, CardScreenDef],
  outcomes: {
    submitted: {
      label: 'Заявка подана',
      description: 'Заявка подана, видна её карточка.',
      exits: [DraftScreenDef.exits.submitted],
      after: CardScreenDef.atExit({ requestId: 'request.id' }),
    },
  },
});

const StoreUiModuleDef = UiModuleDef.define({
  name: 'store',
  label: 'Склад',
  description: 'Склад, сбор заявки и её карточка.',
  screens: [HomeScreenDef, DraftScreenDef, CardScreenDef],
  stories: [SubmitStoryDef],
});

const StoreSetDef = UiSetDef.define({
  name: 'storeUi',
  label: 'Набор склада',
  description: 'Заявки склада.',
  app: ExampleAppDef,
  modules: [StoreUiModuleDef],
});

const StoreAppDef = UiAppDef.define({
  name: 'storePages',
  label: 'Склад на страницах',
  description: 'Приложение страниц заявок склада.',
  set: StoreSetDef,
  channel: PAGE_CHANNEL,
  stories: [SubmitStoryDef],
  entries: {
    start: {
      label: 'Склад',
      description: 'Вход приложения.',
      address: HomeScreenDef.at({}),
    },
  },
});

const HOME = 'storeUi/store/home';
const DRAFT = 'storeUi/store/draft';
const CARD = 'storeUi/store/card';

/** Загрузка экрана — микрозадачи: дать им пройти. */
const flush = async () => {
  for (let turn = 0; turn < 200; turn += 1) await Promise.resolve();
};

/**
 * Вкладка у сбора заявки: склад, затем «Собрать». Сбор в `main` — явным
 * размещением, иначе переход из `main` открывает его в `side`.
 */
const atDraft = async (region: 'main' | 'side', exit: ExitData) => {
  const observer = new MemoryUiObserver();
  const client = new PageClient({
    app: StoreAppDef,
    codes: AppCodeLoaders.of(StoreAppDef, [
      CodeLoaders.of(StoreUiModuleDef, [
        CodeLoader.screen(HomeScreenDef, async () => new HomeCode()),
        CodeLoader.screen(DraftScreenDef, async () => new DraftCode(exit)),
        CodeLoader.screen(CardScreenDef, async () => new CardCode()),
      ]),
    ]),
    routes: [],
    end: new SilentEnd(),
    observer,
    clock: new ManualPageClock(),
    ...(region === 'main'
      ? { placements: [{ screen: DraftScreenDef, region: 'main' as const }] }
      : {}),
  });
  await client.route('/');
  await client.submit('main', 'collect', {});
  await flush();
  if (client.region(region).view?.screen !== DRAFT) {
    throw new Error(`сцена: сбор не открылся в ${region}`);
  }
  return { client, observer };
};

const defects = (observer: MemoryUiObserver) =>
  observer.records.filter((record) => record.kind === 'defect');

describe('PageClient — цель исхода по данным выхода', () => {
  test('корень: карточка по адресу из данных выхода, подпись выхода заметкой', async () => {
    const { client, observer } = await atDraft('main', {
      request: { id: 'r-15' },
      number: 15,
    });

    const outcome = await client.submit('main', 'submit', {});
    await flush();

    expect(outcome).toMatchObject({ kind: 'exited', exit: 'submitted' });
    expect(client.region('main').view?.address).toEqual({
      screen: CARD,
      params: { requestId: 'r-15' },
    });
    expect(client.region('main').note).toBe('Заявка №15 подана.');
    expect(defects(observer)).toEqual([]);
  });

  test('слой: сбор закрыт, карточка открыта в корне с подписью выхода', async () => {
    const { client } = await atDraft('side', {
      request: { id: 'r-15' },
      number: 15,
    });

    await client.submit('side', 'submit', {});
    await flush();

    expect(client.region('side').view).toBeUndefined();
    expect(client.region('main').view?.address).toEqual({
      screen: CARD,
      params: { requestId: 'r-15' },
    });
    expect(client.region('main').note).toBe('Заявка №15 подана.');
  });

  test.each([
    ['нет поля', { request: {}, number: 15 }],
    ['не по схеме параметров', { request: { id: 'x-15' }, number: 15 }],
  ])(
    'адрес не собран (%s) — назад: вход start с подписью выхода, запись defect без данных',
    async (_, exit) => {
      const { client, observer } = await atDraft('main', exit);

      await client.submit('main', 'submit', {});
      await flush();

      expect(client.region('main').view?.screen).toBe(HOME);
      expect(client.region('main').note).toBe('Заявка №15 подана.');
      expect(defects(observer)).toEqual([
        {
          kind: 'defect',
          node: DRAFT,
          trace: expect.anything(),
          text: PAGE_DEFECTS.exitUnresolved,
        },
      ]);
      // След несёт случайный id — данные выхода ищутся вне него.
      const shown = defects(observer).map(({ trace: _, ...rest }) => rest);
      expect(JSON.stringify(shown)).not.toContain('15');
    },
  );
});

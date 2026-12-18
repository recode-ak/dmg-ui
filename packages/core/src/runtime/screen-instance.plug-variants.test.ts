import { describe, expect, test } from 'bun:test';
import { ok } from 'dmg-core';
import { CreateTaskUcDef, ExampleAppDef } from 'dmg-core/testing/example';
import { TASK_A } from 'dmg-ui/example';
import * as v from 'valibot';
import { UiScene } from '../../testing/ui-arch';
import {
  DetailScreenCode,
  DetailScreenDef,
  MOVES_DATA,
  MovesPlugCode,
  MovesPlugDef,
  movesSceneCodes,
  SECTION_OWNER,
  SectionSocketDef,
  SummaryScreenCode,
  SummaryScreenDef,
} from '../../testing/ui-plug.fixture';
import { RuntimeKit, requestTrace } from '../../testing/ui-runtime.fixture';
import type { Address } from '../address/address';
import { ScreenDef } from '../manifest/screen-def';
import { UiAppDef } from '../manifest/ui-app-def';
import { UiModuleDef } from '../manifest/ui-module-def';
import { UiSetDef } from '../manifest/ui-set-def';
import { Availability } from '../screen/availability';
import type { PlugGoes } from '../screen/plug-code';
import { AppCodeLoaders } from './app-code-loaders';
import { CodeLoader, CodeLoaders } from './code-loaders';
import type { RenderContext } from './context.types';
import { ScreenUnit } from './screen-unit';

// Варианты вклада, кроме решения без ввода: переход (`moved` на экран
// потребителя), ссылка (адрес из данных вклада), решение с вводом
// (варианты и начальные значения из кода вклада) и доступность в виде и в
// показе.

type Moves = typeof MovesPlugDef;

const trace = requestTrace('r-variants');

/** Экран вне `to` перехода. */
const OutsideScreenDef = ScreenDef.define({
  name: 'outside',
  label: 'Вне',
  description: 'Экран вне to.',
  reads: [],
  data: v.object({}),
});
const DETAIL_ID = 'movesUi/movesConsumer/detail';

const open = (kit: RuntimeKit, context: Partial<RenderContext> = {}) =>
  kit.runtime.open(SummaryScreenDef.at({}), RuntimeKit.options(context));

/** Показ вклада «переходы» в данных сводки. */
const showOf = (view: { readonly data?: unknown }) =>
  (view.data as { readonly sections: readonly unknown[] }).sections[0];

/** Текст записи `defect` наблюдателя. */
const defectOf = (kit: RuntimeKit) =>
  kit.observer.records.find((entry) => entry.kind === 'defect');

/** Код вклада с подменой: данные и своя карта адресов. */
class MovesWith extends MovesPlugCode {
  override readonly go: Partial<PlugGoes<Moves>>;

  constructor(go: Partial<PlugGoes<Moves>>, data = MOVES_DATA) {
    super(data);
    this.go = go;
  }
}

describe('Варианты вклада — показ', () => {
  test('показ: переход и решение — подпись и «что будет», ссылка — с адресом из данных вклада', async () => {
    const kit = new RuntimeKit(movesSceneCodes());

    const view = (await open(kit)).view();

    expect(showOf(view)).toEqual({
      plug: 'moves',
      key: 'moves',
      texts: { title: 'Переходы m-1' },
      variants: [
        { action: 'moves.open', label: 'Открыть', effect: 'откроет m-1' },
        {
          action: 'moves.site',
          label: 'Сайт',
          effect: 'откроет сайт',
          link: MOVES_DATA.invite,
        },
        { action: 'moves.rename', label: 'Новая', effect: 'создаст задачу' },
      ],
      given: { owner: SECTION_OWNER },
      take: { count: 1 },
      data: MOVES_DATA,
    });
    expect(view.actions.map((action) => action.name)).toEqual([
      'close',
      'moves.open',
      'moves.site',
      'moves.rename',
    ]);
    expect(view.actions[2]).toMatchObject({
      availability: { kind: 'available' },
      fields: [],
      link: MOVES_DATA.invite,
    });
  });

  test('ссылка без адреса в данных вклада — ни в виде, ни в показе', async () => {
    const { invite: _invite, ...noInvite } = MOVES_DATA;
    const kit = new RuntimeKit(movesSceneCodes(new MovesPlugCode(noInvite)));

    const view = (await open(kit)).view();

    expect(view.actions.map((action) => action.name)).not.toContain(
      'moves.site',
    );
    expect(showOf(view)).toMatchObject({
      variants: [{ action: 'moves.open' }, { action: 'moves.rename' }],
    });
  });

  test('решение с вводом: варианты и начальные значения поля — из кода вклада по показу', async () => {
    const kit = new RuntimeKit(movesSceneCodes());

    const view = (await open(kit)).view();
    const rename = view.actions.find((a) => a.name === 'moves.rename');

    expect(rename?.fields).toMatchObject([
      {
        name: 'title',
        kind: 'choice',
        choices: [{ value: 'm-1', label: 'Как m-1' }],
        initial: 'm-1',
      },
    ]);
  });

  test('отключённый кодом вклада — в виде и в показе с причиной; нажатие — недоступно', async () => {
    const kit = new RuntimeKit(
      movesSceneCodes(new MovesPlugCode({ ...MOVES_DATA, locked: true })),
    );
    const summary = await open(kit);
    const view = summary.view();

    expect(
      view.actions.find((a) => a.name === 'moves.rename')?.availability,
    ).toEqual({ kind: 'disabled', text: 'Закрыто' });
    expect(showOf(view)).toMatchObject({
      variants: [
        { action: 'moves.open' },
        { action: 'moves.site' },
        { action: 'moves.rename', disabled: 'Закрыто' },
      ],
    });
    expect(
      await summary.act({
        action: 'moves.rename',
        input: { title: 'm-1' },
        revision: 1,
        trace,
      }),
    ).toEqual({ kind: 'unavailable', reason: 'disabled' });
  });

  test('скрытый кодом вклада — ни в виде, ни в показе', async () => {
    class Hidden extends MovesPlugCode {
      override readonly availability = { open: () => Availability.hidden() };
    }
    const kit = new RuntimeKit(movesSceneCodes(new Hidden()));

    const view = (await open(kit)).view();

    expect(view.actions.map((a) => a.name)).not.toContain('moves.open');
    expect(showOf(view)).toMatchObject({
      variants: [{ action: 'moves.site' }, { action: 'moves.rename' }],
    });
  });

  test('«только чтение»: решение отключено текстом ядра в виде и в показе; переход и ссылка — нет', async () => {
    const kit = new RuntimeKit(movesSceneCodes());

    const view = (await open(kit, { readOnly: true })).view();

    expect(
      view.actions.find((a) => a.name === 'moves.rename')?.availability,
    ).toEqual({ kind: 'disabled', text: ScreenUnit.READ_ONLY_TEXT });
    expect(
      view.actions.find((a) => a.name === 'moves.open')?.availability,
    ).toEqual({ kind: 'available' });
    expect(showOf(view)).toMatchObject({
      variants: [
        { action: 'moves.open' },
        { action: 'moves.site', link: MOVES_DATA.invite },
        { action: 'moves.rename', disabled: ScreenUnit.READ_ONLY_TEXT },
      ],
    });
  });
});

/**
 * Сцена приложения UI: сторис сервиса — сводка, сторис потребителя — его
 * экран (старт — цель перехода). `withConsumer` — входит ли сторис
 * потребителя в приложение.
 */
const appCodes = (withConsumer: boolean): AppCodeLoaders => {
  const summary = UiScene.story('overview', [SummaryScreenDef]);
  const detail = UiScene.story('inspect', [DetailScreenDef]);
  const service = UiModuleDef.define({
    name: 'service',
    label: 'Сервис',
    description: 'Сводка с местом раздела.',
    screens: [SummaryScreenDef],
    stories: [summary],
    sockets: [SectionSocketDef],
  });
  const consumer = UiModuleDef.define({
    name: 'movesConsumer',
    label: 'Потребитель',
    description: 'Экран потребителя и вклад с переходом.',
    screens: [DetailScreenDef],
    stories: [detail],
    plugs: [MovesPlugDef],
  });
  const set = UiSetDef.define({
    name: 'cutUi',
    label: 'Сцена отсечения',
    description: 'Сервис и потребитель в приложении UI.',
    app: ExampleAppDef,
    modules: [service, consumer],
  });
  const app = UiAppDef.define({
    name: 'cutApp',
    label: 'Приложение сцены',
    description: 'Приложение UI сцены отсечения.',
    set,
    channel: 'mini-channel',
    stories: withConsumer ? [summary, detail] : [summary],
    entries: { start: UiScene.entry(SummaryScreenDef) },
  });
  return AppCodeLoaders.of(app, [
    CodeLoaders.of(service, [
      CodeLoader.screen(SummaryScreenDef, async () => new SummaryScreenCode()),
    ]),
    CodeLoaders.of(consumer, [
      CodeLoader.screen(DetailScreenDef, async () => new DetailScreenCode()),
      CodeLoader.plug(MovesPlugDef, async () => new MovesPlugCode()),
    ]),
  ]);
};

describe('Варианты вклада — состав приложения UI', () => {
  /** Имена вариантов в показе и в действиях вида. */
  const variantsOf = async (withConsumer: boolean) => {
    const view = (await open(new RuntimeKit(appCodes(withConsumer)))).view();
    const show = showOf(view) as {
      readonly variants: readonly { readonly action: string }[];
    };
    return {
      shown: show.variants.map((variant) => variant.action),
      actions: view.actions.map((action) => action.name),
    };
  };

  test('сторис потребителя нет в приложении — переход отрезан: его нет ни в показе, ни в виде', async () => {
    const { shown, actions } = await variantsOf(false);

    expect(shown).toEqual(['moves.site', 'moves.rename']);
    expect(actions).not.toContain('moves.open');
  });

  test('сторис потребителя в приложении — переход в показе и в виде', async () => {
    const { shown, actions } = await variantsOf(true);

    expect(shown).toEqual(['moves.open', 'moves.site', 'moves.rename']);
    expect(actions).toContain('moves.open');
  });
});

describe('Варианты вклада — исполнение', () => {
  test('переход → moved на экран потребителя по адресу из кода вклада', async () => {
    const kit = new RuntimeKit(movesSceneCodes());
    const summary = await open(kit);

    expect(
      await summary.act({ action: 'moves.open', revision: 1, trace }),
    ).toEqual({
      kind: 'moved',
      address: { screen: DETAIL_ID, params: { id: 'm-1' } },
    });
  });

  test('переход на свой экран с теми же параметрами — stayed; на экран вне to — дефект', async () => {
    const home = new RuntimeKit(
      movesSceneCodes(
        new MovesWith({
          open: () =>
            SummaryScreenDef.at({}) as unknown as Address<
              typeof DetailScreenDef
            >,
        }),
      ),
    );
    expect(
      await (await open(home)).act({
        action: 'moves.open',
        revision: 1,
        trace,
      }),
    ).toMatchObject({ kind: 'stayed' });

    const away = new RuntimeKit(
      movesSceneCodes(
        new MovesWith({
          open: () =>
            OutsideScreenDef.at({}) as unknown as Address<
              typeof DetailScreenDef
            >,
        }),
      ),
    );
    expect(
      await (await open(away)).act({
        action: 'moves.open',
        revision: 1,
        trace,
      }),
    ).toMatchObject({ kind: 'refused', refusal: { code: 'SERVER_INTERNAL' } });
    expect(defectOf(away)?.text).toContain('вне to');
  });

  test('адрес перехода — не адрес: дефект', async () => {
    const kit = new RuntimeKit(
      movesSceneCodes(
        new MovesWith({
          open: () =>
            ({ exit: 'closed' }) as unknown as Address<typeof DetailScreenDef>,
        }),
      ),
    );
    const summary = await open(kit);

    expect(
      await summary.act({ action: 'moves.open', revision: 1, trace }),
    ).toMatchObject({ kind: 'refused', refusal: { code: 'SERVER_INTERNAL' } });
    expect(defectOf(kit)?.text).toContain(
      'Вклад moves: go варианта open вернул не адрес',
    );
  });

  test('ссылку исполнить нельзя — неизвестное действие', async () => {
    const kit = new RuntimeKit(movesSceneCodes());
    const summary = await open(kit);

    expect(
      await summary.act({ action: 'moves.site', revision: 1, trace }),
    ).toEqual({ kind: 'unavailable', reason: 'unknown' });
  });

  test('ввод не по схеме — замечание на поле; по схеме — UC и заметка вклада', async () => {
    const kit = new RuntimeKit(movesSceneCodes());
    kit.ucs.answer(CreateTaskUcDef, ok({ taskId: TASK_A }));
    const summary = await open(kit);

    expect(
      await summary.act({
        action: 'moves.rename',
        input: { title: 7 },
        revision: 1,
        trace,
      }),
    ).toMatchObject({ kind: 'rejected', issues: [{ field: 'title' }] });
    expect(
      await summary.act({
        action: 'moves.rename',
        input: { title: 'Хлеб' },
        revision: 1,
        trace,
      }),
    ).toEqual({ kind: 'stayed', revision: 2, note: 'Создана из m-1' });
  });
});

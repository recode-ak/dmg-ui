import { describe, expect, test } from 'bun:test';
import { ok } from 'dmg-core';
import { ExampleAppDef } from 'dmg-core/testing/example';
import {
  AccountSectionPlugDef,
  exampleCodes,
  ProfileSummaryScreenDef,
  TaskAssignedNotificationDef,
  TaskListScreenDef,
  TasksSectionPlugDef,
} from 'dmg-ui/example';
import * as v from 'valibot';
import {
  ConsumerUiModuleDef,
  DetailScreenCode,
  DetailScreenDef,
  MovesPlugCode,
  MovesPlugDef,
  MovesUiModuleDef,
  movesSceneCodes,
  noteSceneCodes,
  plugSceneCodes,
  SECTION_OWNER,
  SectionSocketDef,
  ServiceUiModuleDef,
  SummaryNoteNotificationDef,
  SummaryScreenCode,
  SummaryScreenDef,
  TasksPlugCode,
  TasksPlugDef,
} from '../../testing/ui-plug.fixture';
import { testRenderContext } from '../../testing/ui-runtime.fixture';
import { PlugDef } from '../manifest/plug-def';
import { PlugShow } from '../manifest/plug-show';
import { ScreenDef } from '../manifest/screen-def';
import { SocketDef } from '../manifest/socket-def';
import { UiModuleDef } from '../manifest/ui-module-def';
import { UiSetDef } from '../manifest/ui-set-def';
import { Availability } from '../screen/availability';
import { CodeDefect } from '../screen/code-defect';
import {
  type PlugAvailabilityFns,
  PlugCode,
  type PlugGoes,
  type PlugLoaded,
} from '../screen/plug-code';
import { ScreenCode } from '../screen/screen-code';
import { AppCodeLoaders } from './app-code-loaders';
import { CodeLoader, CodeLoaders } from './code-loaders';
import type { RenderContext } from './context.types';
import type { InstanceView } from './outcome.types';
import { ScreenPreview } from './screen-preview';

// Превью экрана сервиса с примером вклада (D-UI-205): показ по частям
// примера вклада ставится на путь места в пример хозяина; `load` вклада не
// зовётся, доступность — из кода вклада.

/** Превью по сборке кода. */
const preview = (codes: AppCodeLoaders) =>
  new ScreenPreview({ set: codes.set, codes });

/** Бросок вызова; не бросил — `undefined`. */
const thrown = async (run: () => unknown): Promise<unknown> => {
  try {
    await run();
  } catch (error) {
    return error;
  }
  return undefined;
};

/** Доступность действий вида по именам. */
const kinds = (view: InstanceView) =>
  Object.fromEntries(
    view.actions.map((action) => [action.name, action.availability]),
  );

/** Значение `sections` в данных вида. */
const sections = (view: InstanceView) =>
  (view.data as { readonly sections: readonly unknown[] }).sections;

describe('ScreenPreview.screen с вкладом — учебный профиль', () => {
  const profile = (
    plug: typeof TasksSectionPlugDef | typeof AccountSectionPlugDef,
    example: string,
    context: RenderContext = testRenderContext,
  ) =>
    preview(exampleCodes()).screen(ProfileSummaryScreenDef, 'active', context, {
      plug,
      example,
    });

  test('список мест — показ один, тексты по данным примера; в виде — варианты вклада', async () => {
    const view = await profile(TasksSectionPlugDef, 'one');

    expect(sections(view)).toEqual([
      expect.objectContaining({
        plug: 'tasksSection',
        key: 'tasks',
        texts: { title: '📋 Мои задачи', lines: ['Открытых задач: 1'] },
        given: { userId: expect.any(String) },
      }),
    ]);
    expect(kinds(view)).toEqual({
      'tasksSection.completeAll': { kind: 'available' },
      'tasksSection.add': { kind: 'available' },
      close: { kind: 'available' },
    });
  });

  test('литерал условного вклада в примере хозяина заменён показом названного', async () => {
    const view = await preview(exampleCodes()).screen(
      ProfileSummaryScreenDef,
      'withSection',
      testRenderContext,
      { plug: AccountSectionPlugDef, example: 'own' },
    );

    expect(sections(view).map((show) => (show as PlugShow).plug)).toEqual([
      'accountSection',
    ]);
  });

  test('доступность — из кода вклада: на пределе открытых «Добавить» отключено', async () => {
    const view = await profile(TasksSectionPlugDef, 'atLimit');

    expect(kinds(view)['tasksSection.add']).toEqual({
      kind: 'disabled',
      text: expect.stringContaining('открытых'),
    });
    expect(kinds(view)['tasksSection.completeAll']).toEqual({
      kind: 'available',
    });
  });

  test('readOnly — решения вклада отключены текстом ядра, в показе — тоже', async () => {
    const view = await profile(TasksSectionPlugDef, 'one', {
      ...testRenderContext,
      readOnly: true,
    });
    const readOnly = {
      kind: 'disabled',
      text: expect.stringContaining('Только чтение'),
    } as const;

    expect(kinds(view)['tasksSection.completeAll']).toEqual(readOnly);
    expect(kinds(view)['tasksSection.add']).toEqual(readOnly);
    expect((sections(view)[0] as PlugShow).variants).toEqual([
      expect.objectContaining({
        disabled: expect.stringContaining('Только чтение'),
      }),
      expect.objectContaining({
        disabled: expect.stringContaining('Только чтение'),
      }),
    ]);
  });

  test('хозяин без места вклада — CodeDefect с экраном, местом и вкладом', async () => {
    const error = await thrown(() =>
      preview(exampleCodes()).screen(
        TaskListScreenDef,
        'full',
        testRenderContext,
        { plug: TasksSectionPlugDef, example: 'one' },
      ),
    );

    expect(error).toBeInstanceOf(CodeDefect);
    expect((error as Error).message).toBe(
      'Экран taskList: нет места profileSection вклада tasksSection',
    );
  });

  test('нет примера вклада — CodeDefect с вкладом и именем примера', async () => {
    const error = await thrown(() => profile(TasksSectionPlugDef, 'missing'));

    expect(error).toBeInstanceOf(CodeDefect);
    expect((error as Error).message).toBe(
      'Вклад tasksSection: нет примера missing',
    );
  });
});

describe('ScreenPreview.screen с вкладом — переход и ссылка', () => {
  /** Код «переходов», у которого `go` бросает: превью его не зовёт. */
  class NoGo extends MovesPlugCode {
    override readonly go: Partial<PlugGoes<typeof MovesPlugDef>> = {
      open: () => {
        throw new Error('go позван');
      },
    };
  }

  test('ссылка — адрес по данным примера, переход — без адреса, go не зовётся', async () => {
    const view = await preview(movesSceneCodes(new NoGo())).screen(
      SummaryScreenDef,
      'empty',
      testRenderContext,
      { plug: MovesPlugDef, example: 'open' },
    );

    expect((sections(view)[0] as PlugShow).variants).toEqual([
      { action: 'moves.open', label: 'Открыть', effect: 'откроет m-1' },
      {
        action: 'moves.site',
        label: 'Сайт',
        effect: 'откроет сайт',
        link: 'zq-group/m-1',
      },
      { action: 'moves.rename', label: 'Новая', effect: 'создаст задачу' },
    ]);
    expect(view.actions.find((a) => a.name === 'moves.site')?.link).toBe(
      'zq-group/m-1',
    );
    expect(view.actions.find((a) => a.name === 'moves.open')).toEqual({
      name: 'moves.open',
      availability: { kind: 'available' },
      fields: [],
    });
  });
});

describe('ScreenPreview.screen с вкладом — два вклада одного места', () => {
  const BothUiSetDef = UiSetDef.define({
    name: 'bothUi',
    label: 'Два вклада',
    description: 'Сервис и два потребителя одного места.',
    app: ExampleAppDef,
    modules: [ServiceUiModuleDef, ConsumerUiModuleDef, MovesUiModuleDef],
  });
  const codes = AppCodeLoaders.ofSet(BothUiSetDef, [
    CodeLoaders.of(ServiceUiModuleDef, [
      CodeLoader.screen(SummaryScreenDef, async () => new SummaryScreenCode()),
    ]),
    CodeLoaders.of(ConsumerUiModuleDef, [
      CodeLoader.plug(TasksPlugDef, async () => new TasksPlugCode()),
    ]),
    CodeLoaders.of(MovesUiModuleDef, [
      CodeLoader.screen(DetailScreenDef, async () => new DetailScreenCode()),
      CodeLoader.plug(MovesPlugDef, async () => new MovesPlugCode()),
    ]),
  ]);

  test('в превью — только названный вклад и его варианты', async () => {
    const view = await preview(codes).screen(
      SummaryScreenDef,
      'empty',
      testRenderContext,
      { plug: TasksPlugDef, example: 'two' },
    );

    expect(sections(view)).toEqual([
      {
        plug: 'tasks',
        key: 'tasks',
        texts: { title: 'Мои задачи', lines: ['Открытых: 2'] },
        variants: [
          {
            action: 'tasks.completeAll',
            label: 'Выполнить все',
            effect: 'Выполнит задач: 2',
          },
          {
            action: 'tasks.create',
            label: 'Новая задача',
            effect: 'Создаст задачу',
          },
        ],
        given: { owner: SECTION_OWNER },
        take: { count: 2 },
        data: { open: 2, ids: ['t-1', 't-2'] },
      },
    ]);
    expect(view.actions.map((a) => a.name).sort()).toEqual([
      'close',
      'tasks.completeAll',
      'tasks.create',
    ]);
  });

  test('вклад не из набора превью — бросок загрузчика', async () => {
    const error = await thrown(() =>
      preview(plugSceneCodes()).screen(
        SummaryScreenDef,
        'empty',
        testRenderContext,
        {
          plug: MovesPlugDef,
          example: 'open',
        },
      ),
    );

    expect(error).toBeInstanceOf(Error);
  });
});

/**
 * Сцена одиночного поля места: хозяин кладёт показ значением по пути
 * `box.section`; вклад «проба» — с примерами по схеме и без, доступность
 * читает субъекта.
 */
const SingleScreenDef = ScreenDef.define({
  name: 'single',
  label: 'Одиночное',
  description: 'Хозяин с одиночным полем места.',
  reads: [],
  data: v.object({
    box: v.optional(
      v.object({ section: v.optional(PlugShow.schema(SectionSocketDef)) }),
    ),
  }),
  sockets: [{ socket: SectionSocketDef, at: 'box.section' }],
  examples: {
    empty: {
      label: 'Пустое поле',
      description: 'Поля места нет, родитель есть.',
      params: {},
      data: { box: {} },
    },
    orphan: {
      label: 'Без родителя',
      description: 'Родителя поля места нет.',
      params: {},
      data: {},
    },
  },
});

const ProbePlugDef = PlugDef.define({
  name: 'probe',
  label: 'Проба',
  description: 'Вклад в одиночное поле.',
  socket: SectionSocketDef,
  key: 'probe',
  reads: [],
  data: v.object({ n: v.number() }),
  texts: { title: 'Проба {n}' },
  variants: {
    act: {
      label: 'Действие',
      description: 'Переход без UC.',
      effect: 'сделает',
      to: () => [SingleScreenDef],
    },
  },
  examples: {
    good: {
      label: 'По схеме',
      description: 'Пример по схемам.',
      given: { owner: SECTION_OWNER },
      data: { n: 1 },
      take: { count: 1 },
    },
    badData: {
      label: 'Данные не по схеме',
      description: 'Пример с ошибкой.',
      given: { owner: SECTION_OWNER },
      data: { n: 'x' },
      take: { count: 1 },
    },
    badTake: {
      label: 'take не по схеме',
      description: 'Пример с ошибкой.',
      given: { owner: SECTION_OWNER },
      data: { n: 1 },
      take: { count: 'x' },
    },
    badGiven: {
      label: 'given не по схеме',
      description: 'Пример с ошибкой.',
      given: { owner: 1 },
      data: { n: 1 },
      take: { count: 1 },
    },
  },
});

/** Код «пробы»: доступность читает субъекта — без него бросок. */
class ProbePlugCode extends PlugCode<typeof ProbePlugDef> {
  override readonly availability: Partial<
    PlugAvailabilityFns<typeof ProbePlugDef>
  > = {
    act: ({ context }) => {
      if (context.subject === undefined) throw new Error('нет субъекта');
      return Availability.when(true, '');
    },
  };

  override readonly go: Partial<PlugGoes<typeof ProbePlugDef>> = {
    act: () => SingleScreenDef.at({}),
  };

  override async load(): Promise<PlugLoaded<typeof ProbePlugDef> | undefined> {
    return undefined;
  }
}

/** Код хозяина: превью `load` не зовёт — данные пусты. */
class SingleScreenCode extends ScreenCode<typeof SingleScreenDef> {
  override async load() {
    return ok({});
  }
}

/** Место без `take`: пример вклада с `take` — отказ превью. */
const BareSocketDef = SocketDef.define({
  name: 'bare',
  label: 'Голое',
  description: 'Место без take.',
  given: v.object({ owner: v.string() }),
  texts: {},
  variants: 'any',
});

/** Вклад в место без `take`: пример с `take` — не по схеме. */
const BarePlugDef = PlugDef.define({
  name: 'barePlug',
  label: 'Голый',
  description: 'Вклад в место без take.',
  socket: BareSocketDef,
  key: 'bare',
  reads: [],
  data: v.object({}),
  texts: {},
  variants: {},
  examples: {
    withTake: {
      label: 'С take',
      description: 'take у места без take.',
      given: { owner: SECTION_OWNER },
      data: {},
      take: { count: 1 },
    },
  },
});

/** Хозяин со списком под `nullable` (UI-47 его принимает) и местом без `take`. */
const MaybeScreenDef = ScreenDef.define({
  name: 'maybe',
  label: 'Может быть',
  description: 'Список показов под nullable.',
  reads: [],
  data: v.object({
    sections: v.nullable(v.array(PlugShow.schema(SectionSocketDef))),
    bare: v.optional(PlugShow.schema(BareSocketDef)),
  }),
  sockets: [
    { socket: SectionSocketDef, at: 'sections' },
    { socket: BareSocketDef, at: 'bare' },
  ],
  examples: {
    none: {
      label: 'Пусто',
      description: 'Списка нет.',
      params: {},
      data: { sections: null },
    },
  },
});

class MaybeScreenCode extends ScreenCode<typeof MaybeScreenDef> {
  override async load() {
    return ok({ sections: null });
  }
}

class BarePlugCode extends PlugCode<typeof BarePlugDef> {
  override async load(): Promise<PlugLoaded<typeof BarePlugDef> | undefined> {
    return undefined;
  }
}

const singleCodes = () => {
  const host = UiModuleDef.define({
    name: 'host',
    label: 'Хозяин',
    description: 'Хозяин одиночного поля.',
    screens: [SingleScreenDef, MaybeScreenDef],
    stories: [],
    sockets: [SectionSocketDef, BareSocketDef],
  });
  const guest = UiModuleDef.define({
    name: 'guest',
    label: 'Гость',
    description: 'Вклад «проба».',
    screens: [],
    stories: [],
    plugs: [ProbePlugDef, BarePlugDef],
  });
  const set = UiSetDef.define({
    name: 'singleUi',
    label: 'Одиночное поле',
    description: 'Хозяин и вклад в одиночное поле.',
    app: ExampleAppDef,
    modules: [host, guest],
  });
  return AppCodeLoaders.ofSet(set, [
    CodeLoaders.of(host, [
      CodeLoader.screen(SingleScreenDef, async () => new SingleScreenCode()),
      CodeLoader.screen(MaybeScreenDef, async () => new MaybeScreenCode()),
    ]),
    CodeLoaders.of(guest, [
      CodeLoader.plug(ProbePlugDef, async () => new ProbePlugCode()),
      CodeLoader.plug(BarePlugDef, async () => new BarePlugCode()),
    ]),
  ]);
};

describe('ScreenPreview.screen с вкладом — одиночное поле и ошибки примера', () => {
  const single = (
    screen: string,
    example: string,
    context: RenderContext = testRenderContext,
  ) =>
    preview(singleCodes()).screen(SingleScreenDef, screen, context, {
      plug: ProbePlugDef,
      example,
    });

  test('поле одиночное — показ значением; поля нет, родитель есть — ставится', async () => {
    const view = await single('empty', 'good');

    expect(view.data).toEqual({
      box: {
        section: expect.objectContaining({
          plug: 'probe',
          texts: { title: 'Проба 1' },
        }),
      },
    });
  });

  test('родителя пути нет — CodeDefect с экраном, примером и путём', async () => {
    const error = await thrown(() => single('orphan', 'good'));

    expect(error).toBeInstanceOf(CodeDefect);
    expect((error as Error).message).toBe(
      'Экран single, пример orphan: нет пути box.section',
    );
  });

  test('данные или given примера не по схеме — CodeDefect с вкладом, примером и полем, без значения', async () => {
    const data = await thrown(() => single('empty', 'badData'));
    const given = await thrown(() => single('empty', 'badGiven'));

    expect(data).toBeInstanceOf(CodeDefect);
    expect((data as Error).message).toBe(
      'Вклад probe, пример badData: data не по схеме (поля: n)',
    );
    expect((given as Error).message).toBe(
      'Вклад probe, пример badGiven: given не по схеме (поля: owner)',
    );
    expect(
      ((await thrown(() => single('empty', 'badTake'))) as Error).message,
    ).toBe('Вклад probe, пример badTake: take не по схеме (поля: count)');
  });

  test('доступность кода вклада без субъекта — как у экрана: бросок кода — CodeDefect', async () => {
    const { subject: _, ...bare } = testRenderContext;
    const error = await thrown(() => single('empty', 'good', bare));

    expect(error).toBeInstanceOf(CodeDefect);
    expect((error as Error).message).toStartWith('Вклад probe, пример good');
  });
});

describe('ScreenPreview.notification с вкладом', () => {
  /** Код вклада, у которого доступность бросает: показ уведомления её не зовёт. */
  class Throwing extends TasksPlugCode {
    override readonly availability: Partial<
      PlugAvailabilityFns<typeof TasksPlugDef>
    > = {
      create: () => {
        throw new Error('доступность позвана');
      },
    };
  }

  test('показ примера вклада без вариантов на пути места; ссылка наружу — по данным', async () => {
    const note = await preview(noteSceneCodes(new Throwing())).notification(
      SummaryNoteNotificationDef,
      'plain',
      { plug: TasksPlugDef, example: 'two' },
    );

    expect(note.data).toEqual({
      text: 'Новое дело',
      site: 'zq-group/s-1',
      case: {
        plug: 'tasks',
        key: 'tasks',
        texts: { title: 'Мои задачи', lines: ['Открытых: 2'] },
        variants: [],
        given: { owner: SECTION_OWNER },
        take: { count: 2 },
        data: { open: 2, ids: ['t-1', 't-2'] },
      },
    });
    expect(note.outlinks).toEqual([
      { name: 'visit', link: 'zq-group/s-1' },
      { name: 'own', link: 'tasks' },
    ]);
  });

  test('у уведомления нет места вклада — CodeDefect с уведомлением, местом и вкладом', async () => {
    const error = await thrown(() =>
      preview(exampleCodes()).notification(
        TaskAssignedNotificationDef,
        'sample',
        {
          plug: TasksSectionPlugDef,
          example: 'one',
        },
      ),
    );

    expect(error).toBeInstanceOf(CodeDefect);
    expect((error as Error).message).toBe(
      'Уведомление taskAssigned: нет места profileSection вклада tasksSection',
    );
  });

  test('без вклада — прежнее превью', async () => {
    const note = await preview(noteSceneCodes()).notification(
      SummaryNoteNotificationDef,
      'plain',
    );

    expect(note.data).toEqual({ text: 'Новое дело', site: 'zq-group/s-1' });
  });
});

describe('ScreenPreview.screen с вкладом — список под nullable, чужое место, take у места без take', () => {
  test('список показов под nullable — как его принимает UI-47: значение — [показ]', async () => {
    const view = await preview(singleCodes()).screen(
      MaybeScreenDef,
      'none',
      testRenderContext,
      { plug: ProbePlugDef, example: 'good' },
    );

    expect((view.data as { sections: unknown }).sections).toEqual([
      expect.objectContaining({ plug: 'probe' }),
    ]);
  });

  test('у хозяина другие места, но не место вклада — CodeDefect', async () => {
    const error = await thrown(() =>
      preview(singleCodes()).screen(
        SingleScreenDef,
        'empty',
        testRenderContext,
        {
          plug: BarePlugDef,
          example: 'withTake',
        },
      ),
    );

    expect((error as Error).message).toBe(
      'Экран single: нет места bare вклада barePlug',
    );
  });

  test('take в примере вклада у места без take — CodeDefect с вкладом и примером', async () => {
    const error = await thrown(() =>
      preview(singleCodes()).screen(MaybeScreenDef, 'none', testRenderContext, {
        plug: BarePlugDef,
        example: 'withTake',
      }),
    );

    expect(error).toBeInstanceOf(CodeDefect);
    expect((error as Error).message).toStartWith(
      'Вклад barePlug, пример withTake: take не по схеме',
    );
  });
});

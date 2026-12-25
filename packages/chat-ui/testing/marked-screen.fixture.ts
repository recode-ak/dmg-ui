import { type DomainError, ok, type Result } from 'dmg-core';
import { ExampleAppDef } from 'dmg-core/testing/example';
import {
  type ActionSteps,
  AppCodeLoaders,
  CodeLoader,
  CodeLoaders,
  type DataOf,
  type FieldValues,
  fieldMarked,
  ScreenCode,
  ScreenDef,
  UiAppDef,
  UiModuleDef,
  UiSetDef,
} from 'dmg-ui';
import {
  AppChatViews,
  ChatViews,
  DIALOG_CHANNEL,
  ScreenPresenter,
  TextBuilder,
} from 'dmg-ui/chat-ui';
import * as v from 'valibot';

// Экран полей с оформлением: текст о компании (единственное поле, основное
// действие), краткая строка с малым пределом, форма из названия и текста и
// строки номерами. Только Def, код, набор и представления: беседу собирает
// тест.

/** Данные «Компании» и вызовы действий, какими они дошли до кода экрана. */
export type MarkedWorld = {
  about: string;
  title: string;
  readonly calls: { readonly action: string; readonly input: unknown }[];
};

export const markedWorld = (about = '', title = ''): MarkedWorld => ({
  about,
  title,
  calls: [],
});

/** Строки действия выбора номерами. */
const ITEMS = [{ id: 'a', title: 'Первая' }];

/** Предел «Кратко»: знаки разметки входят в него. */
export const SHORT_MAX = 20;

const About = v.pipe(
  v.string(),
  v.maxLength(8000),
  v.title('О компании'),
  fieldMarked(),
);

export const CompanyScreenDef = ScreenDef.define({
  name: 'company',
  label: 'Компания',
  description: 'Тексты с оформлением.',
  reads: [],
  data: v.object({
    about: v.pipe(v.string(), v.description('О компании')),
    title: v.pipe(v.string(), v.description('Название')),
    items: v.array(
      v.object({
        id: v.pipe(v.string(), v.description('Ключ')),
        title: v.pipe(v.string(), v.description('Подпись')),
      }),
    ),
  }),
  primary: 'about',
  actions: {
    about: {
      label: 'Описание',
      description: 'Единственное поле с оформлением.',
      input: v.object({ about: About }),
    },
    short: {
      label: 'Кратко',
      description: 'Поле с оформлением и малым пределом.',
      input: v.object({
        note: v.pipe(
          v.string(),
          v.maxLength(SHORT_MAX),
          v.title('Кратко'),
          fieldMarked(),
        ),
      }),
    },
    page: {
      label: 'Страница',
      description: 'Название без метки и текст с меткой.',
      input: v.object({
        title: v.pipe(v.string(), v.title('Название')),
        about: About,
      }),
    },
    open: {
      label: 'Открыть',
      description: 'Строка списка.',
      input: v.object({ itemId: v.pipe(v.string(), v.description('Строка')) }),
      row: { list: 'items', key: 'id', label: 'title' },
    },
  },
});

type Company = typeof CompanyScreenDef;

class CompanyCode extends ScreenCode<Company> {
  override readonly actions: Partial<ActionSteps<Company>> = {
    about: {
      done: ({ input }) => {
        this.world.calls.push({ action: 'about', input });
        this.world.about = input.about;
        return CompanyScreenDef.at({});
      },
    },
    short: {
      done: ({ input }) => this.take('short', input),
    },
    page: {
      done: ({ input }) => this.take('page', input),
    },
    open: {
      done: ({ input }) => this.take('open', input),
    },
  };

  constructor(private readonly world: MarkedWorld) {
    super();
  }

  override async load(): Promise<Result<DataOf<Company>, DomainError>> {
    const { about, title } = this.world;
    return ok({ about, title, items: [...ITEMS] });
  }

  /** Прежние значения — из данных; у «Кратко» их нет. */
  override defaults(name: string, data: DataOf<Company>): FieldValues {
    if (name === 'about') return { about: data.about };
    if (name === 'page') return { title: data.title, about: data.about };
    return {};
  }

  private take(action: string, input: unknown) {
    this.world.calls.push({ action, input });
    return CompanyScreenDef.at({});
  }
}

export const MarkedUiModuleDef = UiModuleDef.define({
  name: 'marked',
  label: 'Оформление',
  description: 'Экран полей с оформлением.',
  screens: [CompanyScreenDef],
  stories: [],
});

export const MarkedSetDef = UiSetDef.define({
  name: 'markedUi',
  label: 'Набор оформления',
  description: 'Локальные экраны полей с оформлением.',
  app: ExampleAppDef,
  modules: [MarkedUiModuleDef],
});

export const MarkedAppDef = UiAppDef.define({
  name: 'markedDialog',
  label: 'Оформление',
  description: 'Приложение UI экранов полей с оформлением.',
  set: MarkedSetDef,
  channel: DIALOG_CHANNEL,
  stories: [],
  entries: {
    start: {
      label: 'Компания',
      description: 'Экран компании.',
      address: CompanyScreenDef.at({}),
    },
  },
});

/** Длиннее — вид текст не показывает: он не влез бы в сообщение. */
const SHOWN_MAX = 1000;

const chatViews = (history?: 'address') =>
  ChatViews.of(MarkedUiModuleDef, [
    ScreenPresenter.of(CompanyScreenDef, {
      render: ({ data }, kit) => {
        const about = data?.about ?? '';
        return kit.message(
          about === '' || about.length > SHOWN_MAX
            ? 'Компания'
            : new TextBuilder().marked(about).build(),
        );
      },
      choices: { open: 'numbers' },
      ...(history === undefined ? {} : { history }),
    }),
  ]);

/** `history` — вид со следом в истории. */
export const markedViews = (history?: 'address') =>
  AppChatViews.ofSet(MarkedSetDef, [chatViews(history)]);

const codeLoaders = (world: MarkedWorld) =>
  CodeLoaders.of(MarkedUiModuleDef, [
    CodeLoader.screen(CompanyScreenDef, async () => new CompanyCode(world)),
  ]);

export const markedLoaders = (world: MarkedWorld) =>
  AppCodeLoaders.ofSet(MarkedSetDef, [codeLoaders(world)]);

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

// Малый мир текста с оформлением для сквозного сценария Telegram (D-UI-231):
// экран «Компания» с одним полем с меткой; вид показывает его значение.
// Относительный импорт за каталог пакета запрещён (D-UI-4…32), поэтому
// фикстура своя и малая. Из `testing/index.ts` не экспортируется.

/** Значение поля: его читает вид и пишет действие. */
export type MarkedWorld = { about: string };

export const markedWorld = (about: string): MarkedWorld => ({ about });

const CompanyScreenDef = ScreenDef.define({
  name: 'company',
  label: 'Компания',
  description: 'Текст о компании.',
  reads: [],
  data: v.object({
    about: v.pipe(v.string(), v.description('О компании')),
  }),
  actions: {
    about: {
      label: 'Описание',
      description: 'Поле с оформлением.',
      input: v.object({
        about: v.pipe(v.string(), v.title('О компании'), fieldMarked()),
      }),
    },
  },
});

type Company = typeof CompanyScreenDef;

class CompanyCode extends ScreenCode<Company> {
  override readonly actions: Partial<ActionSteps<Company>> = {
    about: {
      done: ({ input }) => {
        this.world.about = input.about;
        return CompanyScreenDef.at({});
      },
    },
  };

  constructor(private readonly world: MarkedWorld) {
    super();
  }

  override async load(): Promise<Result<DataOf<Company>, DomainError>> {
    return ok({ about: this.world.about });
  }

  override defaults(name: string, data: DataOf<Company>): FieldValues {
    return name === 'about' ? { about: data.about } : {};
  }
}

const MarkedUiModuleDef = UiModuleDef.define({
  name: 'markedText',
  label: 'Оформление',
  description: 'Экран поля с оформлением.',
  screens: [CompanyScreenDef],
  stories: [],
});

export const MarkedSetDef = UiSetDef.define({
  name: 'markedTextUi',
  label: 'Набор оформления',
  description: 'Локальный экран поля с оформлением.',
  app: ExampleAppDef,
  modules: [MarkedUiModuleDef],
});

export const MarkedAppDef = UiAppDef.define({
  name: 'markedTextDialog',
  label: 'Оформление',
  description: 'Приложение UI экрана поля с оформлением.',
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

export const markedAppViews = () =>
  AppChatViews.of(MarkedAppDef, [
    ChatViews.of(MarkedUiModuleDef, [
      ScreenPresenter.of(CompanyScreenDef, {
        render: ({ data }, kit) =>
          kit.message(
            data === undefined || data.about === ''
              ? 'Компания'
              : new TextBuilder().marked(data.about).build(),
          ),
      }),
    ]),
  ]);

export const markedAppLoaders = (world: MarkedWorld) =>
  AppCodeLoaders.of(MarkedAppDef, [
    CodeLoaders.of(MarkedUiModuleDef, [
      CodeLoader.screen(CompanyScreenDef, async () => new CompanyCode(world)),
    ]),
  ]);

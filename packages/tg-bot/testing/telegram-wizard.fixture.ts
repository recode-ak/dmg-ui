import { type DomainError, ok, type Result } from 'dmg-core';
import { ExampleAppDef } from 'dmg-core/testing/example';
import {
  type ActionSteps,
  AppCodeLoaders,
  CodeLoader,
  CodeLoaders,
  type DataOf,
  type FieldChoices,
  fieldLayout,
  type LocalFns,
  ScreenCode,
  ScreenDef,
  type StateOf,
  UiAppDef,
  UiModuleDef,
  UiSetDef,
} from 'dmg-ui';
import {
  AppChatViews,
  ChatViews,
  DIALOG_CHANNEL,
  ScreenPresenter,
} from 'dmg-ui/chat-ui';
import * as v from 'valibot';

// Малый мир мастера для сквозного сценария Telegram (D-UI-137): один экран
// «Опрос» с локальным действием формы без UC — исполняет код экрана, как
// «Заметка» в `chat-ui/testing`. Относительный импорт за каталог пакета
// запрещён (D-UI-4…32), поэтому фикстура своя и малая; поля: текст
// (обязательное), набор из пяти вариантов (от 1 до 2) и шкала 1–5 с
// раскладкой «ряд». Только Def, код экрана, набор и представления: беседу и
// сервер собирает тест. Из `testing/index.ts` не экспортируется.

/** Подпись действия экрана — кнопка, которая открывает мастер. */
export const FILL_LABEL = 'Заполнить';

/** Подписи пяти вариантов набора. */
export const TAGS = [
  { value: 'a', label: 'Первый' },
  { value: 'b', label: 'Второй' },
  { value: 'c', label: 'Третий' },
  { value: 'd', label: 'Четвёртый' },
  { value: 'e', label: 'Пятый' },
] as const;

/** Подписи шкалы: цифры от 1 до 5. */
export const SCALE = ['1', '2', '3', '4', '5'].map((value) => ({
  value,
  label: value,
}));

/** Вход локального действия: название, набор от 1 до 2 и шкала. */
export const FillInput = v.object({
  title: v.pipe(v.string(), v.nonEmpty(), v.title('Название')),
  tags: v.pipe(
    v.array(v.picklist(TAGS.map((tag) => tag.value))),
    v.minLength(1),
    v.maxLength(2),
    v.title('Метки'),
  ),
  score: v.pipe(
    v.picklist(SCALE.map((point) => point.value)),
    v.title('Оценка'),
    fieldLayout('row'),
  ),
});

/** Экран «Опрос»: локальное действие пишет название в состояние. */
export const SurveyScreenDef = ScreenDef.define({
  name: 'survey',
  label: 'Опрос',
  description: 'Опрос: локальное действие с тремя полями.',
  reads: [],
  data: v.object({}),
  state: v.strictObject({
    title: v.pipe(v.string(), v.description('Название')),
  }),
  actions: {},
  locals: {
    fill: {
      label: FILL_LABEL,
      description: 'Локальное действие: текст, набор и шкала.',
      input: FillInput,
    },
  },
});

type Survey = typeof SurveyScreenDef;

class SurveyCode extends ScreenCode<Survey> {
  override readonly actions: Partial<ActionSteps<Survey>> = {};

  override readonly locals: Partial<LocalFns<Survey>> = {
    fill: (state, _data, input): StateOf<Survey> => ({
      ...state,
      title: input.title,
    }),
  };

  override async load(): Promise<Result<DataOf<Survey>, DomainError>> {
    return ok({});
  }

  override initialState(): StateOf<Survey> {
    return { title: '' };
  }

  override choices(name: string): FieldChoices {
    return name === 'fill'
      ? { tags: TAGS.map((tag) => ({ ...tag })), score: SCALE }
      : {};
  }
}

export const SurveyUiModuleDef = UiModuleDef.define({
  name: 'survey',
  label: 'Опрос',
  description: 'Экран «Опрос» мастера на Telegram.',
  screens: [SurveyScreenDef],
  stories: [],
});

export const SurveySetDef = UiSetDef.define({
  name: 'surveyUi',
  label: 'Набор опроса',
  description: 'Локальный экран мастера на Telegram.',
  app: ExampleAppDef,
  modules: [SurveyUiModuleDef],
});

/** Приложение диалога: вход `start` — экран «Опрос». */
export const SurveyAppDef = UiAppDef.define({
  name: 'surveyDialog',
  label: 'Опрос',
  description: 'Приложение UI мастера на Telegram.',
  set: SurveySetDef,
  channel: DIALOG_CHANNEL,
  stories: [],
  entries: {
    start: {
      label: 'Опрос',
      description: 'Экран опроса.',
      address: SurveyScreenDef.at({}),
    },
  },
});

/** Код экрана для приложения диалога. */
export const surveyCodes = () =>
  AppCodeLoaders.of(SurveyAppDef, [
    CodeLoaders.of(SurveyUiModuleDef, [
      CodeLoader.screen(SurveyScreenDef, async () => new SurveyCode()),
    ]),
  ]);

/** Представления экрана: текст вида — подпись экрана. */
export const surveyViews = () =>
  AppChatViews.of(SurveyAppDef, [
    ChatViews.of(SurveyUiModuleDef, [
      ScreenPresenter.for(SurveyScreenDef, () => 'Опрос'),
    ]),
  ]);

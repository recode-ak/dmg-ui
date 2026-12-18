import type {
  AnyUiSetDef,
  AppCodeLoaders,
  InstanceView,
  RenderContext,
} from 'dmg-ui';

/** Сборка примеров: набор, сборка кода этого набора, контекст рендера (по умолчанию — `CHAT_EXAMPLES_CONTEXT`). */
export type ChatExamplesSpec = {
  readonly set: AnyUiSetDef;
  readonly codes: AppCodeLoaders;
  readonly context?: RenderContext;
};

/** Пример вклада на хозяине (D-UI-205): имя Def вклада и имя его примера. */
export type ChatPlugSample = {
  readonly plug: string;
  readonly example: string;
};

/** Вид экрана по примеру: `id` экрана из `UiIds`, имя примера; с вкладом — `plug`. */
export type ChatScreenExample = {
  readonly id: string;
  readonly name: string;
  readonly view: InstanceView;
  readonly plug?: ChatPlugSample;
};

/** Данные уведомления по примеру: `id` уведомления из `UiIds`, имя примера; с вкладом — `plug`. */
export type ChatNotificationExample = {
  readonly id: string;
  readonly name: string;
  readonly data: unknown;
  readonly plug?: ChatPlugSample;
};

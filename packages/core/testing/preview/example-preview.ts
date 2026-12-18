import {
  type AnyNotificationDef,
  type AnyScreenDef,
  type PlugSample,
  type RenderContext,
  ScreenPreview,
} from 'dmg-ui';
import type {
  ExamplePreviewSpec,
  ExampleRenderer,
} from './example-preview.types';

export type {
  ExamplePreviewSpec,
  ExampleRenderer,
} from './example-preview.types';

/** Контекст рендера примеров по умолчанию. */
const DEFAULT_CONTEXT: RenderContext = {
  locale: 'ru-RU',
  timeZone: 'Asia/Oral',
  delegate: false,
  readOnly: false,
};

/**
 * Помощник рендера примеров: вид примера из Def (`ScreenPreview`
 * ядра) через представление канала — порт `ExampleRenderer`. От канала и
 * сервера не зависит; снимки делает тест (`toMatchSnapshot`). Нет примера,
 * пример не по схеме или неверная дверь экрана (D-UI-181) — бросок, как у
 * `ScreenPreview`.
 */
export class ExamplePreview {
  private readonly preview: ScreenPreview;
  private readonly renderer: ExampleRenderer;
  private readonly context: RenderContext;

  constructor(spec: ExamplePreviewSpec) {
    this.preview = new ScreenPreview({ set: spec.set, codes: spec.codes });
    this.renderer = spec.renderer;
    this.context = spec.context ?? DEFAULT_CONTEXT;
  }

  /**
   * Экран по примеру; с `plug` — с показом примера вклада на пути его места
   * (D-UI-205, `ScreenPreview.screen`).
   */
  async screen(
    def: AnyScreenDef,
    example: string,
    plug?: PlugSample,
  ): Promise<string> {
    return this.renderer.screen(
      await this.preview.screen(def, example, this.context, plug),
    );
  }

  /**
   * Уведомление по примеру с целями нажатия (D-UI-183) — асинхронно, как `screen`:
   * переходы считает код уведомления. В тесте — `await`: снимок промиса
   * (`expect(promise).toMatchSnapshot()`) компилируется и пишет `Promise {}`.
   * С `plug` — показ примера вклада без вариантов на пути места (D-UI-205).
   */
  async notification(
    def: AnyNotificationDef,
    example: string,
    plug?: PlugSample,
  ): Promise<string> {
    return this.renderer.notification(
      await this.preview.notification(def, example, plug),
    );
  }
}

import { type AnyNotificationDef, DefText, UiIds } from 'dmg-ui';
import {
  type AppChatViews,
  type MessengerCapabilities,
  MessengerCapabilitiesSchema,
} from 'dmg-ui/chat-ui';
import * as v from 'valibot';
import { ChatExamples } from './chat-examples';
import { NOT_COMPOSED } from './example-limits.const';
import type {
  NoticeButton,
  NoticeLink,
  NoticeOutlink,
} from './example-limits.types';
import { NotificationLimits } from './notification-limits';
import { ScreenLimits } from './screen-limits';
import { WizardLimits } from './wizard-limits';

/**
 * CH-01 (D-UI-58): примеры экранов и уведомлений модулей сборки
 * представлений области — приложения UI или набора — укладываются в лимиты
 * мессенджера. Проверка единицы: примеры собирает тест (`ChatExamples`), а
 * `check` вызывает на каждой паре «сборка × возможности» и получает строки
 * `CH-01: …`. Число вариантов экрана — не нарушение, число кнопок
 * уведомления (действия и ссылки) — нарушение. Дефект представления — строкой; примеры другого
 * набора и возможности не по схеме — бросок программисту.
 */
export class ExampleLimits {
  readonly id = 'CH-01';

  constructor(private readonly examples: ChatExamples) {}

  /** Нарушения сборки на возможностях: экраны, уведомления, шаги мастера — в порядке примеров. */
  check(
    views: AppChatViews,
    capabilities: MessengerCapabilities,
  ): readonly string[] {
    this.verify(views, capabilities);
    const ids = new UiIds(views.set);
    const area =
      views.app === undefined
        ? `набор ${views.set.name}`
        : `приложение ${ids.app(views.app)}`;
    return [
      ...this.screens(ids, area, views, capabilities),
      ...this.notifications(ids, area, views, capabilities),
      ...this.wizards(area, views, capabilities),
    ];
  }

  /** Примеры и сборка — одного набора, возможности — по схеме; иначе бросок без значений. */
  private verify(
    views: AppChatViews,
    capabilities: MessengerCapabilities,
  ): void {
    if (this.examples.set !== views.set) {
      throw new Error(
        `ExampleLimits: примеры набора ${this.examples.set.name}, а представления — ${views.scopeName()}`,
      );
    }
    if (!v.is(MessengerCapabilitiesSchema, capabilities)) {
      throw new Error('ExampleLimits: возможности мессенджера не по схеме');
    }
  }

  /** Строки примеров экранов модулей сборки. */
  private screens(
    ids: UiIds,
    area: string,
    views: AppChatViews,
    capabilities: MessengerCapabilities,
  ): string[] {
    const measured = new Set(
      views
        .registries()
        .flatMap(({ module }) => module.screens.map((def) => ids.screen(def))),
    );
    const limits = new ScreenLimits(views, capabilities);
    return this.examples
      .screens()
      .filter(({ id }) => measured.has(id))
      .flatMap((example) =>
        ExampleLimits.lines(
          `${area}: экран ${example.id}, ${ChatExamples.where(example)}`,
          () => limits.compose(example.view),
          (messages) => limits.check(messages),
        ),
      );
  }

  /** Строки примеров уведомлений модулей сборки; ссылки — из Def. */
  private notifications(
    ids: UiIds,
    area: string,
    views: AppChatViews,
    capabilities: MessengerCapabilities,
  ): string[] {
    const measured = new Map(
      views
        .registries()
        .flatMap(({ module }) =>
          module.notifications.map((def): [string, AnyNotificationDef] => [
            ids.notification(def),
            def,
          ]),
        ),
    );
    const limits = new NotificationLimits(capabilities);
    return this.examples.notifications().flatMap((example) => {
      const { id, data } = example;
      const def = measured.get(id);
      if (def === undefined) return [];
      const presenter = views.notification(id);
      const links = ExampleLimits.links(ids, def);
      const actions = ExampleLimits.actions(def, data);
      const outlinks = ExampleLimits.outlinks(def, data);
      return ExampleLimits.lines(
        `${area}: уведомление ${id}, ${ChatExamples.where(example)}`,
        () => presenter.formatted(data),
        (text) => limits.check(text, links, actions, outlinks),
      );
    });
  }

  /** Строки шагов и итога мастера по действиям и локальным действиям с полями. */
  private wizards(
    area: string,
    views: AppChatViews,
    capabilities: MessengerCapabilities,
  ): string[] {
    return new WizardLimits(this.examples)
      .check(views, capabilities)
      .map((problem) => `CH-01: ${area}: ${problem}`);
  }

  /** Ссылки уведомления из Def со своей подписью или подписью экрана-цели — как их ставит беседа. */
  private static links(ids: UiIds, def: AnyNotificationDef): NoticeLink[] {
    return def.links().map((screen) => ({
      screen: ids.screen(screen),
      label: def.linkLabel(screen) ?? screen.label,
    }));
  }

  /**
   * Действия с UC уведомления из Def: подпись кнопки и ответ на нажатие с
   * подстановками из данных примера (D-UI-175), как его заполняет уведомитель.
   */
  private static actions(
    def: AnyNotificationDef,
    data: unknown,
  ): NoticeButton[] {
    return Object.values(def.actions).flatMap((action) =>
      'link' in action
        ? []
        : [
            {
              name: action.name,
              label: action.label,
              reply: DefText.fill(action.reply, data),
            },
          ],
    );
  }

  /**
   * Кнопки-ссылки уведомления (D-UI-168): подпись из Def, адрес — по пути из
   * данных примера (`NotificationLink.filled`), как его кладёт уведомитель;
   * без адреса кнопки нет.
   */
  private static outlinks(
    def: AnyNotificationDef,
    data: unknown,
  ): NoticeOutlink[] {
    return Object.values(def.actions).flatMap((action) => {
      if (!('link' in action)) return [];
      const link = action.filled(data);
      return link === undefined
        ? []
        : [{ name: action.name, label: action.label, link }];
    });
  }

  /**
   * Строки примера с местом и префиксом `CH-01: `. В `try` — только вызов
   * представления: его бросок — одна строка без текста броска; мера идёт вне
   * `try`.
   */
  private static lines<T>(
    place: string,
    show: () => T,
    measure: (shown: T) => readonly string[],
  ): string[] {
    let shown: T;
    try {
      shown = show();
    } catch {
      return [`CH-01: ${place}: ${NOT_COMPOSED}`];
    }
    return measure(shown).map((problem) => `CH-01: ${place}: ${problem}`);
  }
}

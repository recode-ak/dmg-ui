import type { GraphDocsKind } from 'dmg-core/graph';
import { UiCode } from './ui-code';
import { UiCodedDocs } from './ui-coded-docs';
import type { UiChannelSpec } from './ui-graph-provider.types';
import { UI_NODE_KINDS } from './ui-kinds';
import { UiNotificationDocs } from './ui-notification-docs';
import { UiStoryDocs } from './ui-story-docs';

/**
 * Раскладка видов ядра UI для состояния из графа (D-UI-155, D-UI-156): у
 * сторис, экрана, уведомления и модуля — свой файл с путями к коду по каналам
 * проекта, у действий экрана и уведомления, места, вклада и варианта —
 * строка в файле хозяина без кода (варианты вклада — в файле модуля
 * вклада); корни набора и приложения не объявляются. Порядок объявления
 * задаёт порядок таблиц в файле модуля: сторис, экран, уведомление,
 * действия, место, вклад, вариант, модуль.
 * @see ./ui-docs.test.ts
 */
export class UiDocs {
  private readonly codes: UiCode;

  constructor(
    channels: readonly UiChannelSpec[],
    supplied?: ReadonlySet<string>,
  ) {
    this.codes = new UiCode(channels, supplied);
  }

  kinds(): readonly GraphDocsKind[] {
    return [
      new UiStoryDocs(this.codes),
      new UiCodedDocs(UI_NODE_KINDS.screen, this.codes),
      new UiNotificationDocs(this.codes),
      { kind: UI_NODE_KINDS.action, layout: 'row' },
      { kind: UI_NODE_KINDS.notificationAction, layout: 'row' },
      { kind: UI_NODE_KINDS.socket, layout: 'row' },
      { kind: UI_NODE_KINDS.plug, layout: 'row' },
      { kind: UI_NODE_KINDS.variant, layout: 'row' },
      new UiCodedDocs(UI_NODE_KINDS.module, this.codes),
    ];
  }
}

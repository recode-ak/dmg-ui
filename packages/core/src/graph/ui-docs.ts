import type { GraphDocsKind } from 'dmg-core/graph';
import { UI_NODE_KINDS } from './ui-kinds';
import { UiNotificationDocs } from './ui-notification-docs';
import { UiStoryDocs } from './ui-story-docs';

/**
 * Раскладка видов ядра UI для состояния из графа (D-UI-155): у сторис, экрана,
 * уведомления и модуля — свой файл, у действий экрана и уведомления — строка в
 * файле хозяина; корни набора и приложения не объявляются. Порядок объявления
 * задаёт порядок таблиц в файле модуля: сторис, экран, уведомление, действия,
 * модуль.
 */
export const UI_DOCS: readonly GraphDocsKind[] = [
  new UiStoryDocs(),
  { kind: UI_NODE_KINDS.screen },
  new UiNotificationDocs(),
  { kind: UI_NODE_KINDS.action, layout: 'row' },
  { kind: UI_NODE_KINDS.notificationAction, layout: 'row' },
  { kind: UI_NODE_KINDS.module },
];

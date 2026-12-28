// Вход dmg-ui/testing (D-UI-32): помощник рендера примеров, наблюдатель в
// памяти, получатели уведомления по манифесту (D-UI-166), подставное чтение
// и реестр кода чужого модуля (D-UI-172), проверка имён файлов UI (NM-01,
// D-UI-112). Учебный проект живёт
// отдельно — вход dmg-ui/example; заглушки портов, сцены правил графа и
// заглушки сервера — внутренние помощники тестов ядра; общие помощники тестов
// каналов — вход dmg-ui/testing/fixtures.

export { ForeignCodes } from './foreign-codes';
export { MemoryUiObserver } from './memory-ui-observer';
export {
  NotificationRecipients,
  type NotificationRecipientsSpec,
  type RecipientQuery,
  type RecordedQuery,
} from './notification-recipients';
export {
  ExamplePreview,
  type ExamplePreviewSpec,
  type ExampleRenderer,
} from './preview';
export { type ReadCall, ReadStub, type ShowCall } from './read-stub';
export { UiFileNames } from './ui-file-names';
export type {
  UiNamesLayout,
  UiNamesModuleLayout,
  UiNamesSource,
  UiNamesTreeLayout,
  UiNamesViolation,
} from './ui-file-names.types';

import type { UiNodeSpec } from './ui-node.types';

/** Пакет схем: `import * as v` в описаниях узлов */
export const VALIBOT = 'valibot';

/** Папка общих экранов и уведомлений модуля */
export const SHARED_FOLDER = 'shared';

/** Экран: выход `done` — на него ссылается исход сторис */
export const SCREEN_NODE: UiNodeSpec = {
  kind: 'screen',
  subject: 'Экран',
  part: 'Screen',
  codeSuffix: 'scode',
  view: 'screen',
  list: 'screens',
  body: (name) => [
    `name: '${name}',`,
    "label: 'TODO: название экрана',",
    "description: 'TODO: что человек видит и делает на экране',",
    'reads: [],',
    'data: v.object({}),',
    'exits: {',
    '  done: {',
    "    label: 'TODO: итог экрана',",
    "    description: 'TODO: когда экран завершён',",
    '  },',
    '},',
  ],
  sharedNote: (def) =>
    `Экран в shared: добавь ${def} в screens сторис, которые его открывают.`,
  storyNote: (def) =>
    `Открой ${def} действием-переходом (to) с экрана сторис — иначе он недостижим (UI-07).`,
};

/** Уведомление: без `event` — событие домена генератор не знает */
export const NOTIFICATION_NODE: UiNodeSpec = {
  kind: 'notification',
  subject: 'Уведомление',
  part: 'Notification',
  codeSuffix: 'ncode',
  view: 'notification',
  list: 'notifications',
  body: (name) => [
    `name: '${name}',`,
    "label: 'TODO: заголовок уведомления',",
    "description: 'TODO: о чём уведомление',",
    '// TODO: event — событие домена, по которому приходит уведомление.',
    "recipients: { from: 'payload', fields: [] },",
    'reads: [],',
    'data: v.object({}),',
  ],
  fileNote: (path) =>
    `Заполни event (событие домена) в ${path} — без него файл не соберётся.`,
};

/**
 * Место сервиса: только описание — кода и представлений у места нет; договор
 * пуст (тексты и варианты автор называет сам), ставит его экран или
 * уведомление сервиса.
 */
export const SOCKET_NODE: UiNodeSpec = {
  kind: 'socket',
  subject: 'Место',
  part: 'Socket',
  list: 'sockets',
  body: (name) => [
    `name: '${name}',`,
    "label: 'TODO: название места',",
    "description: 'TODO: что другой модуль добавляет в место',",
    'given: v.object({}),',
    'texts: {},',
    "variants: 'any',",
  ],
  fileNote: (_path, def) =>
    `Поставь ${def} на экран или уведомление модуля: sockets: [{ socket: ${def}, at: '<путь>' }], показ в data — PlugShow.schema(${def}).`,
};

/**
 * Вклад в место `socket` (имя описания места и спецификатор его файла от
 * папки вклада): описание и код, представлений нет — тексты вклада
 * раскладывает представление сервиса.
 */
export const plugNode = (socket: string, from: string): UiNodeSpec => ({
  kind: 'plug',
  subject: 'Вклад',
  part: 'Plug',
  codeSuffix: 'pcode',
  list: 'plugs',
  imports: [{ name: socket, from }],
  body: (name) => [
    `name: '${name}',`,
    "label: 'TODO: название вклада',",
    "description: 'TODO: что вклад показывает в месте',",
    `socket: ${socket},`,
    '// TODO: key — ключ вклада в месте, по договору сервиса.',
    `key: '${name}',`,
    'reads: [],',
    'data: v.object({}),',
    'texts: {},',
    'variants: {},',
  ],
  fileNote: (path) =>
    `Заполни key, texts и variants по договору ${socket} в ${path} — без обязательных текстов и вариантов места вклад не соберётся.`,
});

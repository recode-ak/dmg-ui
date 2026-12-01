// Синтетические снимки беседы `version: 1` для читателя прежней версии
// (D-UI-136): ни один не взят из живых данных. Экраны — «Заявка» и
// «Доска» из `wizard-screen.fixture`: адреса `wizardUi/wizard/taskRequest`
// (`id: req-1`) и `wizardUi/wizard/taskBoard`. Фикстура не импортирует
// `../src/` (CoreImportScanner): снимок — просто данные.

/** Запись таблицы ссылок: ссылка и вид обязательны, остальное — по виду. */
export type LegacyRef = {
  ref: string;
  kind: string;
  [key: string]: unknown;
};

/** Снимок беседы как лежит в хранилище: часть полей — `unknown`, схему применяет читатель. */
export type LegacySnapshotJson = {
  version: number;
  person: string;
  serial: number;
  refs: LegacyRef[];
  seen: string[];
  notified?: string[];
  screen?: Record<string, unknown>;
  draft?: unknown;
  path?: unknown[];
};

/** Владелец снимков — `testUuid(1)` теста беседы. */
export const LEGACY_PERSON = '00000000-0000-4000-8000-000000000001';

/** Ссылки снимков: по ним тест нажимает кнопки. */
export const LEGACY_REFS = {
  /** `action create` живого экрана «Заявка». */
  action: 'abcde1',
  /** `choice` шага отброшенного черновика. */
  choice: 'abcde5',
  /** `skip` — вид, которого в версии 2 нет. */
  skip: 'abcde6',
  /** `confirm` с ключом `input` — в v0.11 там мог лежать открытый секрет: читатель отбрасывает. */
  confirm: 'abcde3',
  /** `page of field` — «Ещё» шага отброшенного черновика. */
  fieldPage: 'abcde7',
  /** `page of screen` — «Ещё» вида экрана. */
  screenPage: 'abcde8',
  /** `wizard` — шаг черновика формата версии 2 (только в `legacyHeadSnapshot`). */
  wizard: 'abcde7',
  /** `page of field` в `legacyHeadSnapshot`. */
  headFieldPage: 'abcde8',
} as const;

/** Одиннадцать видов ссылок версии 2 (`confirm` — с `input`) и `skip` — как писал прод `dmg-ui v0.11.0`. */
const PROD_REFS: LegacyRef[] = [
  {
    ref: 'abcde1',
    kind: 'action',
    screen: 1,
    revision: 3,
    action: 'create',
    label: 'Создать',
  },
  {
    ref: 'abcde2',
    kind: 'local',
    screen: 1,
    revision: 3,
    local: 'note',
    label: 'Заметка',
  },
  {
    ref: 'abcde3',
    kind: 'confirm',
    screen: 1,
    revision: 3,
    action: 'edit',
    yes: true,
    input: { id: 'req-1' },
    label: 'Да',
  },
  {
    ref: 'abcde4',
    kind: 'row',
    screen: 1,
    revision: 3,
    action: 'create',
    input: { id: 'req-1' },
    label: 'Заявка',
  },
  {
    ref: 'abcde5',
    kind: 'choice',
    draft: 2,
    field: 'priority',
    value: 1,
    label: 'Обычный',
  },
  {
    ref: 'abcde6',
    kind: 'skip',
    draft: 2,
    field: 'client',
    label: 'Пропустить',
  },
  {
    ref: 'abcde7',
    kind: 'page',
    of: 'field',
    owner: 2,
    page: 1,
    label: 'Ещё',
  },
  {
    ref: 'abcde8',
    kind: 'page',
    of: 'screen',
    owner: 1,
    page: 1,
    label: 'Ещё',
  },
  {
    ref: 'abcde9',
    kind: 'open',
    address: { screen: 'wizardUi/wizard/taskBoard', params: {} },
    label: 'На доску',
  },
  {
    ref: 'abcdea',
    kind: 'disabled',
    screen: 1,
    name: 'jumpTo',
    label: 'К части',
  },
  { ref: 'abcdeb', kind: 'back', screen: 1, label: 'Назад' },
  { ref: 'abcdec', kind: 'home', label: 'В начало' },
];

/**
 * Снимок прода: `version: 1`, черновик прежнего формата (поля описаны в самом
 * снимке, у третьего поля нет `kind`), все прежние виды ссылок, живой экран
 * «Заявка», путь из одной «Доски».
 */
export const legacyProdSnapshot = (): LegacySnapshotJson => ({
  version: 1,
  person: LEGACY_PERSON,
  serial: 2,
  refs: structuredClone(PROD_REFS),
  seen: ['s-1', 's-2'],
  notified: ['a'.repeat(64)],
  screen: {
    serial: 1,
    instance: {
      address: {
        screen: 'wizardUi/wizard/taskRequest',
        params: { id: 'req-1' },
      },
      state: {},
      revision: 3,
    },
    shown: '0123456789abcdef'.repeat(4),
    handles: ['m-1'],
    page: 0,
    latest: true,
    history: 'fedcba9876543210'.repeat(4),
    message: {
      kind: 'text',
      text: [
        { text: 'Заявка', styles: ['bold'] },
        { text: '\nСоздать или править.', styles: [] },
      ],
      options: [
        { ref: 'abcde1', label: 'Создать' },
        { ref: 'abcde9', label: 'На доску' },
      ],
    },
  },
  draft: {
    serial: 2,
    screen: 1,
    target: { kind: 'action', action: 'create', revision: 3 },
    fields: [
      {
        name: 'title',
        label: 'Название',
        kind: 'string',
        optional: false,
        hint: 'Коротко',
        example: 'Замена лампы',
        limits: { minLength: 1, maxLength: 80 },
      },
      {
        name: 'priority',
        label: 'Приоритет',
        kind: 'choice',
        optional: true,
        choices: [
          { value: 1, label: 'Обычный' },
          { value: 3, label: 'Срочный' },
        ],
      },
      { name: 'client', label: 'Клиент', optional: true, initial: 'Гость' },
    ],
    values: { title: 'Замена лампы', priority: 1 },
    answered: ['title'],
    page: 0,
  },
  path: [
    {
      address: { screen: 'wizardUi/wizard/taskBoard', params: {} },
      state: {},
      revision: 2,
    },
  ],
});

/**
 * Снимок формата `dmg-ui` до версии 2 снимка: тоже `version: 1`, но черновик
 * мастера (`WizardJson`) с формой, которую ядро не примет (`form: 9`), и
 * ссылки шагов мастера — различить с прежним по `version` нельзя.
 */
export const legacyHeadSnapshot = (): LegacySnapshotJson => ({
  version: 1,
  person: LEGACY_PERSON,
  serial: 2,
  refs: [
    {
      ref: 'abcde1',
      kind: 'action',
      screen: 1,
      revision: 3,
      action: 'create',
      label: 'Создать',
    },
    {
      ref: 'abcde5',
      kind: 'choice',
      draft: 2,
      field: 'priority',
      value: 1,
      label: 'Обычный',
    },
    {
      ref: 'abcde7',
      kind: 'wizard',
      draft: 2,
      at: 'title',
      act: 'next',
      label: 'След.',
    },
    {
      ref: 'abcde8',
      kind: 'page',
      of: 'field',
      owner: 2,
      page: 1,
      label: 'Ещё',
    },
    { ref: 'abcdec', kind: 'home', label: 'В начало' },
  ],
  seen: [],
  screen: {
    serial: 1,
    instance: {
      address: {
        screen: 'wizardUi/wizard/taskRequest',
        params: { id: 'req-1' },
      },
      state: {},
      revision: 3,
    },
    shown: '0123456789abcdef'.repeat(4),
    handles: ['m-1'],
    page: 0,
    latest: true,
  },
  draft: {
    serial: 2,
    screen: 1,
    address: { screen: 'wizardUi/wizard/taskRequest', params: { id: 'req-1' } },
    target: { kind: 'action', action: 'create', revision: 3 },
    form: { form: 9 },
    cursor: { kind: 'field', name: 'title' },
    page: 0,
  },
});

/**
 * Что читатель оставляет от ссылок снимка прода: без `skip` и без `confirm`
 * с ключом `input` (D-UI-136); остальное — как есть и по порядку.
 */
export const legacyReadable = (refs: readonly LegacyRef[]): LegacyRef[] =>
  refs.filter(
    (entry) =>
      entry.kind !== 'skip' && !(entry.kind === 'confirm' && 'input' in entry),
  );

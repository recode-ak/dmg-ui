import * as v from 'valibot';

// Вложенное (JSON Schema, параметры входа) схема не раскрывает: глубину держат
// нормализация и тесты видов, как у `DOMAIN_KINDS`.
const nested = v.record(v.string(), v.unknown());

const item = { label: v.string(), description: v.string() };

const outcome = v.strictObject({
  name: v.string(),
  ...item,
  exits: v.array(v.strictObject({ screen: v.string(), exit: v.string() })),
  after: v.union([
    v.literal('back'),
    v.literal('home'),
    v.strictObject({ screen: v.string(), params: v.unknown() }),
    v.strictObject({
      screen: v.string(),
      from: v.record(v.string(), v.string()),
    }),
  ]),
});

const local = v.strictObject({
  name: v.string(),
  ...item,
  hint: v.optional(v.string()),
  input: v.optional(nested),
});

/** Строка текста вклада: шаблон или ветка `when`/`by` (R-63). */
const plugTextLine = v.union([
  v.string(),
  v.strictObject({
    when: v.string(),
    text: v.string(),
    else: v.optional(v.string()),
  }),
  v.strictObject({
    by: v.string(),
    cases: v.record(v.string(), v.string()),
    else: v.optional(v.string()),
  }),
]);

const exit = v.strictObject({
  name: v.string(),
  ...item,
  data: v.optional(nested),
});

/** Выход экрана: описание — вторая строка, может не быть (R-61). */
const screenExit = v.strictObject({
  name: v.string(),
  label: v.string(),
  description: v.optional(v.string()),
  data: v.optional(nested),
});

const entry = v.strictObject({
  name: v.string(),
  ...item,
  screen: v.string(),
  params: v.unknown(),
  text: v.optional(v.literal(true)),
});

const via = { from: v.string(), screen: v.string() };

// Вход сторис: набор ключей задаёт вид (`via`), лишний ключ — отказ.
const startsFrom = v.variant('via', [
  v.strictObject({ via: v.literal('entry'), ...via, name: v.string() }),
  v.strictObject({ via: v.literal('notification'), ...via, event: v.string() }),
  v.strictObject({ via: v.literal('action'), ...via }),
  v.strictObject({ via: v.literal('variant'), ...via, host: v.string() }),
  v.strictObject({ via: v.literal('redirect'), ...via }),
]);

// Заметка ожидаемого отказа варианта вклада: код и текст с подстановками.
const plugCatch = v.strictObject({ error: v.string(), note: v.string() });

const variantKind = v.picklist(['press', 'go', 'link']);

/**
 * Схемы `props` видов поставщика `dmg-ui`: данные, как `DOMAIN_KINDS`.
 * Порядок ключей — как в `UiNodes` и `UiEdges`. У видов без свойств схемы нет.
 */
export const UI_PROPS = {
  uiSet: v.strictObject({ app: v.string() }),
  uiModule: v.strictObject({
    section: v.boolean(),
    suppliedBy: v.optional(v.pipe(v.string(), v.nonEmpty())),
  }),
  story: v.strictObject({
    hint: v.optional(v.string()),
    callers: v.array(v.string()),
    goal: v.string(),
    start: v.string(),
    outcomes: v.array(outcome),
    startsFrom: v.array(startsFrom),
    access: v.optional(nested),
  }),
  screen: v.strictObject({
    hint: v.optional(v.string()),
    params: nested,
    state: v.optional(nested),
    /** Схема данных экрана: метки полей видны в снимке (D-UI-182). */
    data: nested,
    primary: v.optional(v.string()),
    talk: v.optional(v.strictObject({ end: v.string() })),
    locals: v.array(local),
    exits: v.array(screenExit),
    /** Заметки экрана (D-UI-175): форма — как у выхода; без заметок ключа нет. */
    notes: v.optional(v.array(exit)),
    examples: v.array(v.string()),
    /** Почему экран сам не обновляется; без отказа ключа нет. */
    refreshNever: v.optional(v.string()),
  }),
  action: v.strictObject({
    hint: v.optional(v.string()),
    input: v.optional(nested),
    /** Подтверждение скалярами: строка таблицы снимка пишет только скаляры. */
    confirm: v.optional(v.string()),
    confirmDescription: v.optional(v.string()),
    row: v.optional(
      v.strictObject({
        list: v.string(),
        key: v.string(),
        label: v.string(),
        many: v.optional(v.literal(true)),
        chosen: v.optional(v.string()),
        line: v.optional(v.string()),
      }),
    ),
    /** Путь к полю адреса в `data` экрана у действия-ссылки (D-UI-168). */
    link: v.optional(v.string()),
    /** Действие вместо возврата по пути (UI-48); у прочих ключа нет. */
    back: v.optional(v.literal(true)),
    /** Повтор безвреден (D-UI-292) и свои слова скаляром; без `repeat` ключей нет. */
    repeat: v.optional(v.literal(true)),
    repeatNote: v.optional(v.string()),
  }),
  notification: v.strictObject({
    recipients: v.variant('from', [
      v.strictObject({
        from: v.literal('payload'),
        fields: v.array(v.string()),
      }),
      // UC получателей — конец ребра `recipients`, а не свойство.
      v.strictObject({
        from: v.literal('query'),
        input: v.record(v.string(), v.string()),
        fields: v.array(v.string()),
      }),
      // Место (D-UI-143): имена полей выхода UC, где ключ сообщества и handle темы.
      v.strictObject({
        from: v.literal('place'),
        input: v.record(v.string(), v.string()),
        place: v.strictObject({ community: v.string(), topic: v.string() }),
      }),
    ]),
    audience: v.optional(v.array(v.string())),
    data: nested,
    examples: v.array(v.string()),
    /** Свои подписи ссылок: `id` экрана → подпись (R-32 п. 1); ключа нет без своих. */
    linkLabels: v.optional(v.record(v.string(), v.string())),
    /** Заметки действий уведомления: форма — как у заметки экрана; без заметок ключа нет. */
    notes: v.optional(v.array(exit)),
  }),
  /** Действие уведомления с UC (`input`, `reply`) или ссылка (`link`, D-UI-168). */
  notificationAction: v.union([
    v.strictObject({
      input: v.record(v.string(), v.string()),
      reply: v.string(),
      repeat: v.optional(v.literal(true)),
      repeatNote: v.optional(v.string()),
    }),
    v.strictObject({ link: v.string() }),
  ]),
  /** Договор места: схемы `given`, `take`; тексты и варианты — как в нормализации. */
  socket: v.strictObject({
    given: nested,
    take: v.optional(nested),
    texts: v.array(
      v.strictObject({
        name: v.string(),
        ...item,
        required: v.optional(v.literal(true)),
        many: v.optional(v.literal(true)),
      }),
    ),
    variants: v.union([
      v.literal('any'),
      v.array(
        v.strictObject({
          name: v.string(),
          kind: variantKind,
          required: v.optional(v.literal(true)),
        }),
      ),
    ]),
  }),
  /** Вклад: ключ в месте, шаблоны текстов, схема данных, имена примеров; варианты — узлы, чтения — рёбра. */
  plug: v.strictObject({
    key: v.string(),
    texts: v.record(v.string(), v.union([plugTextLine, v.array(plugTextLine)])),
    data: nested,
    examples: v.array(v.string()),
    /** Почему вклад сам не обновляется; без отказа ключа нет. */
    refreshNever: v.optional(v.string()),
  }),
  /**
   * Вариант вклада: поля действия, которые у варианта бывают (подсказка, вход,
   * подтверждение, путь ссылки), вид, «что будет» и заметки исхода.
   */
  variant: v.strictObject({
    hint: v.optional(v.string()),
    input: v.optional(nested),
    /** Подтверждение скалярами: строка таблицы снимка пишет только скаляры. */
    confirm: v.optional(v.string()),
    confirmDescription: v.optional(v.string()),
    link: v.optional(v.string()),
    kind: variantKind,
    effect: v.string(),
    done: v.optional(v.string()),
    catches: v.optional(v.array(plugCatch)),
    repeat: v.optional(v.literal(true)),
    repeatNote: v.optional(v.string()),
  }),
  uiApp: v.strictObject({
    set: v.string(),
    channel: v.string(),
    roots: v.array(v.string()),
    entries: v.array(entry),
  }),
  refreshedBy: v.strictObject({
    records: v.array(
      v.strictObject({
        params: v.record(v.string(), v.string()),
        subject: v.optional(v.string()),
        any: v.boolean(),
      }),
    ),
  }),
  /**
   * Поле, на которое ложится отказ перехваченной ошибки (D-UI-135), или
   * признак отказа на форме (D-UI-235). Ключи необязательны: ребро без
   * привязки приходит пустыми свойствами.
   */
  catchField: v.strictObject({
    field: v.optional(v.string()),
    form: v.optional(v.literal(true)),
  }),
  /** Путь в `data` экрана к показу вклада места или списку показов. */
  hosts: v.strictObject({ at: v.string() }),
};

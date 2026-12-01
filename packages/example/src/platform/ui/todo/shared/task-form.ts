import { F } from 'dmg-core';
import {
  type Choice,
  fieldHint,
  fieldLayout,
  fieldLong,
  fieldWhen,
} from 'dmg-ui';
import * as v from 'valibot';

// Поля формы задачи, общие для «Запланировать» (список) и «Править»
// (карточка): подпись, подсказка и пределы поля совпадают в обоих действиях.
// В домен из формы уходит только название (`CreateTaskUcDef` принимает лишь
// `title`); остальные поля — учебная нагрузка формы.

/** Приоритет задачи: значения для схемы и подписи вариантов выбора. */
export const PRIORITIES = ['low', 'normal', 'high'] as const;
/** Метки задачи: значения для схемы; меток у задачи не больше двух. */
export const LABELS = ['home', 'work', 'study', 'sport'] as const;
/** Трудоёмкость задачи: шкала от одного до пяти. */
export const EFFORTS = ['1', '2', '3', '4', '5'] as const;

/** Подписи выбора приоритета — порядок схемы. */
export const PRIORITY_CHOICES: readonly Choice[] = [
  { value: 'low', label: 'Низкий' },
  { value: 'normal', label: 'Обычный' },
  { value: 'high', label: 'Высокий' },
];
/** Подписи выбора меток — порядок схемы. */
export const LABEL_CHOICES: readonly Choice[] = [
  { value: 'home', label: 'Дом' },
  { value: 'work', label: 'Работа' },
  { value: 'study', label: 'Учёба' },
  { value: 'sport', label: 'Спорт' },
];
/** Подписи шкалы трудоёмкости — значение и подпись совпадают. */
export const EFFORT_CHOICES: readonly Choice[] = EFFORTS.map((value) => ({
  value,
  label: value,
}));

/** Название задачи — поле обоих действий: `create` списка берёт его же. */
export const TITLE_SCHEMA = v.pipe(
  v.string(),
  v.nonEmpty('Название не может быть пустым'),
  v.title('Название задачи'),
  fieldHint('Коротко: что нужно сделать'),
  v.examples(['Купить хлеб']),
  v.description('Название новой задачи'),
);
/** Приоритет задачи: от него зависит, спросят ли причину срочности. */
export const PRIORITY_SCHEMA = v.pipe(
  v.picklist(PRIORITIES),
  v.title('Приоритет'),
  fieldHint('Насколько задача срочная'),
  v.description('Приоритет задачи'),
);
/** Причина срочности: нужна только при высоком приоритете (UI-40). */
export const REASON_SCHEMA = v.optional(
  v.pipe(
    v.string(),
    v.maxLength(500),
    v.title('Почему срочно'),
    fieldHint('Напиши, почему задача срочная'),
    fieldLong(),
    fieldWhen({ field: 'priority', in: ['high'] }),
    v.description('Причина срочности задачи'),
  ),
);
/** Метки задачи: от одной до двух. */
export const LABELS_SCHEMA = v.pipe(
  v.array(v.picklist(LABELS)),
  v.minLength(1),
  v.maxLength(2),
  v.title('Метки'),
  fieldHint('Отметь не больше двух'),
  v.description('Метки задачи'),
);
/** Срок задачи: необязательный день, к которому её нужно сделать. */
export const DUE_ON_SCHEMA = v.optional(
  v.pipe(
    v.string(),
    v.isoDate('Дата в виде ГГГГ-ММ-ДД'),
    v.title('Срок'),
    fieldHint('Укажи день, к которому нужно сделать'),
    v.examples(['2026-12-31']),
    v.description('День, к которому нужно сделать задачу'),
  ),
);
/** Трудоёмкость задачи: шкала 1…5, каналу — совет «ряд». */
export const EFFORT_SCHEMA = v.optional(
  v.pipe(
    v.picklist(EFFORTS),
    v.title('Трудоёмкость'),
    fieldHint('Сколько сил уйдёт: от 1 до 5'),
    fieldLayout('row'),
    v.description('Трудоёмкость задачи по шкале от 1 до 5'),
  ),
);
/** Напоминание о задаче: булево, начальное значение — «нет». */
export const REMIND_ME_SCHEMA = v.pipe(
  v.boolean(),
  v.title('Напомнить'),
  fieldHint('Пришлю напоминание о задаче'),
  v.description('Напоминать о задаче'),
);
/** Код доступа к задаче: секрет формы, заданное значение в вид не идёт. */
export const ACCESS_CODE_SCHEMA = v.optional(
  v.pipe(
    F.secret(v.string()),
    v.title('Код доступа'),
    fieldHint('Пусто — оставить прежний код'),
    v.description('Код доступа к задаче'),
  ),
);

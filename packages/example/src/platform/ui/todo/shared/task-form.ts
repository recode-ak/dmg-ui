import { F } from 'dmg-core';
import {
  type Choice,
  fieldLayout,
  fieldLong,
  fieldShow,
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
export const TITLE_SCHEMA = F.meaning(
  v.pipe(
    v.string(),
    v.nonEmpty('Название не может быть пустым'),
    v.description('Название новой задачи'),
  ),
  {
    label: 'Название задачи',
    hint: 'Коротко: что нужно сделать',
    example: 'Купить хлеб',
  },
);
/** Приоритет задачи: от него зависит, спросят ли причину срочности. */
export const PRIORITY_SCHEMA = F.meaning(
  v.pipe(v.picklist(PRIORITIES), v.description('Приоритет задачи')),
  { label: 'Приоритет', hint: 'Насколько задача срочная' },
);
/** Причина срочности: нужна только при высоком приоритете (UI-40). */
export const REASON_SCHEMA = v.optional(
  F.meaning(
    v.pipe(
      v.string(),
      v.maxLength(500),
      fieldLong(),
      fieldWhen({ field: 'priority', in: ['high'] }),
      v.description('Причина срочности задачи'),
    ),
    { label: 'Почему срочно', hint: 'Напиши, почему задача срочная' },
  ),
);
/** Метки задачи: от одной до двух. */
export const LABELS_SCHEMA = F.meaning(
  v.pipe(
    v.array(v.picklist(LABELS)),
    v.minLength(1),
    v.maxLength(2),
    v.description('Метки задачи'),
  ),
  { label: 'Метки', hint: 'Отметь не больше двух' },
);
/** Срок задачи: необязательный день, к которому её нужно сделать. */
export const DUE_ON_SCHEMA = v.optional(
  F.meaning(
    v.pipe(
      v.string(),
      v.isoDate('Дата в виде ГГГГ-ММ-ДД'),
      v.description('День, к которому нужно сделать задачу'),
      fieldShow({ example: true }),
    ),
    {
      label: 'Срок',
      hint: 'Укажи день, к которому нужно сделать',
      example: '2026-12-31',
    },
  ),
);
/** Трудоёмкость задачи: шкала 1…5, каналу — совет «ряд». */
export const EFFORT_SCHEMA = v.optional(
  F.meaning(
    v.pipe(
      v.picklist(EFFORTS),
      fieldLayout('row'),
      v.description('Трудоёмкость задачи по шкале от 1 до 5'),
    ),
    { label: 'Трудоёмкость', hint: 'Сколько сил уйдёт: от 1 до 5' },
  ),
);
/** Напоминание о задаче: булево, начальное значение — «нет». */
export const REMIND_ME_SCHEMA = F.meaning(
  v.pipe(v.boolean(), v.description('Напоминать о задаче')),
  { label: 'Напомнить', hint: 'Пришлю напоминание о задаче' },
);
/** Код доступа к задаче: секрет формы, заданное значение в вид не идёт. */
export const ACCESS_CODE_SCHEMA = v.optional(
  F.meaning(
    v.pipe(F.secret(v.string()), v.description('Код доступа к задаче')),
    { label: 'Код доступа', hint: 'Пусто — оставить прежний код' },
  ),
);

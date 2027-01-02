import * as v from 'valibot';
import {
  ACCENTS,
  MAX_LINK_URL,
  MOMENT_SHOWS,
  TEXT_STYLES,
} from '../message/message.const';
import {
  HASH_PATTERN,
  MAX_FRAGMENT_TEXT,
  MAX_FRAGMENTS,
  MAX_HANDLES,
  MAX_LABEL_LENGTH,
  MAX_NAME_LENGTH,
  MAX_NOTIFIED,
  MAX_NOTIFIED_KEY,
  MAX_PATH,
  MAX_PERSON_LENGTH,
  MAX_REF_LENGTH,
  MAX_REFS,
  MAX_SEEN,
  MAX_SHOWN_LENGTH,
  MAX_SIGNAL_ID,
  MAX_SIGNAL_TEXT,
  REF_PATTERN,
} from './conversation.const';
import type { ConversationSnapshot, RefEntry } from './conversation.types';
import { OLD_HELP_SECTIONS } from './help-deck.const';

// Схема снимка беседы (D-UI-45). Строгая в пределах: массивы и строки
// ограничены (`MAX_*` в `conversation.const.ts`), ссылка — `[a-z0-9]` до 16
// знаков, номера — целые не меньше 0.
// Последнее сообщение живого места — по схеме текстового сообщения с
// пределами, хэш ключа следа — 64 знака hex.
// Снимок экземпляра ядра (`screen.instance`), элементы пути переходов (до
// `MAX_PATH`), параметры адреса, вход подтверждения и форму черновика мастера
// схема не проверяет — их проверяет ядро. Аннотация
// `GenericSchema<unknown, …>` сверяет выход схемы с типом снимка.

/** Номер, ревизия, страница: целое не меньше 0. */
const Count = v.pipe(v.number(), v.integer(), v.minValue(0));

/** Имя действия, локального действия, поля, адреса экрана. */
const Name = v.pipe(v.string(), v.maxLength(MAX_NAME_LENGTH));

/** Подпись варианта или поля. */
const Label = v.pipe(v.string(), v.maxLength(MAX_LABEL_LENGTH));

const Ref = v.pipe(
  v.string(),
  v.minLength(1),
  v.maxLength(MAX_REF_LENGTH),
  v.regex(REF_PATTERN),
);

// Строка значения — и свободный текст собеседника: предел — как у сигнала.
const ChoiceValue = v.union([
  v.pipe(v.string(), v.maxLength(MAX_SIGNAL_TEXT)),
  v.number(),
  v.boolean(),
]);

const Address = v.object({
  screen: Name,
  params: v.unknown(),
});

/** Дошедшее сообщение уведомления или справки: handle и ссылки его вариантов. */
const NoticeMessageSchema = v.object({
  handle: v.string(),
  refs: v.pipe(v.array(Ref), v.maxLength(MAX_REFS)),
});

/**
 * Ссылка таблицы беседы версии 2 (D-UI-136): виды прежней версии без
 * `skip`. Экспортируется читателю версии 1 — ссылки старого снимка читаются
 * поэлементно этой же схемой, без копии вида.
 */
export const RefEntrySchema: v.GenericSchema<unknown, RefEntry> = v.variant(
  'kind',
  [
    v.object({
      ref: Ref,
      kind: v.literal('action'),
      screen: Count,
      revision: Count,
      action: Name,
      label: Label,
    }),
    v.object({
      ref: Ref,
      kind: v.literal('local'),
      screen: Count,
      revision: Count,
      local: Name,
      label: Label,
    }),
    v.object({
      ref: Ref,
      kind: v.literal('confirm'),
      screen: Count,
      revision: Count,
      action: Name,
      yes: v.boolean(),
      input: v.optional(v.unknown()),
      draft: v.optional(Count),
      label: Label,
    }),
    v.object({
      ref: Ref,
      kind: v.literal('row'),
      screen: Count,
      revision: Count,
      action: Name,
      input: v.unknown(),
      label: Label,
    }),
    v.object({
      ref: Ref,
      kind: v.literal('choice'),
      draft: Count,
      field: Name,
      value: ChoiceValue,
      label: Label,
    }),
    v.object({
      ref: Ref,
      kind: v.literal('wizard'),
      draft: Count,
      revision: v.optional(Count),
      at: v.pipe(v.string(), v.maxLength(MAX_NAME_LENGTH)),
      act: v.picklist([
        'prev',
        'next',
        'clear',
        'send',
        'cancel',
        'cancelYes',
        'cancelNo',
        'resume',
        'restart',
        'format',
      ]),
      label: Label,
    }),
    v.object({
      ref: Ref,
      kind: v.literal('page'),
      of: v.picklist(['screen', 'field']),
      owner: Count,
      page: Count,
      label: Label,
    }),
    v.object({
      ref: Ref,
      kind: v.literal('open'),
      address: Address,
      label: Label,
    }),
    v.object({
      ref: Ref,
      kind: v.literal('notice'),
      notification: Name,
      action: Name,
      input: v.unknown(),
      // Готовый ответ на успех (D-UI-175); в снимках до 0.35.0 ключа нет.
      reply: v.optional(v.pipe(v.string(), v.maxLength(MAX_FRAGMENT_TEXT))),
      label: Label,
      // Сообщение уведомления (D-UI-150); в снимках до 0.18.0 ключа нет.
      message: v.optional(NoticeMessageSchema),
      begun: v.optional(v.literal(true)),
      // Дело кончено, сообщение не правлено (D-UI-296); прежде ключа не было.
      settled: v.optional(
        v.object({
          reply: v.pipe(v.string(), v.maxLength(MAX_FRAGMENT_TEXT)),
          note: v.optional(v.pipe(v.string(), v.maxLength(MAX_FRAGMENT_TEXT))),
        }),
      ),
    }),
    v.object({
      ref: Ref,
      kind: v.literal('disabled'),
      screen: Count,
      name: Name,
      label: Label,
    }),
    v.object({
      ref: Ref,
      kind: v.literal('back'),
      screen: Count,
      label: Label,
    }),
    v.object({ ref: Ref, kind: v.literal('home'), label: Label }),
    v.object({
      ref: Ref,
      kind: v.literal('help'),
      to: v.picklist([...OLD_HELP_SECTIONS, 'index', 'resume']),
      // Карточка справки (D-UI-233); в снимках до 0.62.0 ключа нет.
      card: v.optional(Name),
      label: Label,
      message: v.optional(NoticeMessageSchema),
    }),
  ],
);

/** Последнее сообщение живого места: текстовое, со ссылками таблицы; не проходит — место в снимке без него. */
export const PlaceMessageSchema = v.object({
  kind: v.literal('text'),
  text: v.pipe(
    v.array(
      v.object({
        text: v.pipe(v.string(), v.maxLength(MAX_FRAGMENT_TEXT)),
        styles: v.pipe(
          v.array(v.picklist(TEXT_STYLES)),
          v.maxLength(TEXT_STYLES.length),
        ),
        link: v.optional(v.pipe(v.string(), v.maxLength(MAX_LINK_URL))),
        moment: v.optional(
          v.object({
            at: v.pipe(v.number(), v.safeInteger(), v.minValue(0)),
            show: v.picklist(MOMENT_SHOWS),
          }),
        ),
      }),
    ),
    v.maxLength(MAX_FRAGMENTS),
  ),
  options: v.pipe(
    v.array(
      v.object({
        ref: Ref,
        label: Label,
        accent: v.optional(v.picklist(ACCENTS)),
      }),
    ),
    v.maxLength(MAX_REFS),
  ),
  /** Кнопки-ссылки (D-UI-142): без них ключа нет; прежний снимок читается как прежде. */
  links: v.optional(
    v.pipe(
      v.array(
        v.object({
          label: Label,
          url: v.pipe(v.string(), v.maxLength(MAX_LINK_URL)),
        }),
      ),
      v.maxLength(MAX_REFS),
    ),
  ),
});

const LiveScreen = v.object({
  serial: Count,
  instance: v.unknown(),
  shown: v.pipe(v.string(), v.maxLength(MAX_SHOWN_LENGTH)),
  handles: v.pipe(v.array(v.string()), v.maxLength(MAX_HANDLES)),
  page: Count,
  latest: v.optional(v.boolean()),
  history: v.optional(v.pipe(v.string(), v.regex(HASH_PATTERN))),
  message: v.optional(PlaceMessageSchema),
  missed: v.optional(v.boolean()),
  doubt: v.optional(
    v.object({ unsure: v.boolean(), repeat: v.optional(v.literal(true)) }),
  ),
  resent: v.optional(v.object({ to: Count, unsure: v.boolean() })),
});

/**
 * Черновик мастера: номер, экран, адрес и цель, форма, курсор и страница.
 * Содержимое формы схема беседы не проверяет — его проверяет ядро
 * (`InputForm.fromJson`); здесь только то, что форма — объект.
 */
const Cursor = v.variant('kind', [
  v.object({ kind: v.literal('field'), name: Name }),
  v.object({ kind: v.literal('summary') }),
]);

const Draft = v.object({
  serial: Count,
  screen: Count,
  address: Address,
  target: v.variant('kind', [
    v.object({
      kind: v.literal('action'),
      action: Name,
      revision: Count,
    }),
    v.object({ kind: v.literal('local'), local: Name, revision: Count }),
  ]),
  form: v.looseObject({}),
  cursor: Cursor,
  page: Count,
});

/** Схема снимка беседы: мусор — не по схеме, без броска (`safeParse`). */
export const ConversationSnapshotSchema: v.GenericSchema<
  unknown,
  ConversationSnapshot
> = v.object({
  version: v.literal(2),
  person: v.pipe(v.string(), v.maxLength(MAX_PERSON_LENGTH)),
  serial: Count,
  refs: v.pipe(v.array(RefEntrySchema), v.maxLength(MAX_REFS)),
  seen: v.pipe(
    v.array(v.pipe(v.string(), v.maxLength(MAX_SIGNAL_ID))),
    v.maxLength(MAX_SEEN),
  ),
  notified: v.optional(
    v.pipe(
      v.array(v.pipe(v.string(), v.maxLength(MAX_NOTIFIED_KEY))),
      v.maxLength(MAX_NOTIFIED),
    ),
  ),
  screen: v.optional(LiveScreen),
  draft: v.optional(Draft),
  path: v.optional(v.pipe(v.array(v.unknown()), v.maxLength(MAX_PATH))),
});

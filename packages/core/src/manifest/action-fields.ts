import {
  type AnyUseCaseDef,
  F,
  FieldMeaning,
  type FieldMeaningJson,
  SchemaMark,
} from 'dmg-core';
import * as v from 'valibot';
import type { ActionFieldEdit, ActionFieldsSpec } from './action-fields.types';
import type { ActionSpec, InputSchema } from './screen-def.types';

/** Метка чувствительного поля: своей помеченной схеме пример домена не переносится. */
const SENSITIVE = new SchemaMark('sensitive');

/**
 * Метки, которые своя схема поля обязана сохранить: иначе снимает маску.
 * Секрет — первым: `F.secret` ставит и `sensitive`, совет должен назвать его.
 */
const MARKS = [
  ['secret', new SchemaMark('secret')],
  ['sensitive', SENSITIVE],
] as const;

/** Действия valibot, несущие смысл поля: в `show` их нет — смысл пишет `meaning`. */
const MEANING_ACTIONS: readonly string[] = ['title', 'description', 'examples'];

/** Ключи `v.metadata` со смыслом поля: ключи `FieldMeaningJson`, метаданных и JSON Schema. */
const MEANING_KEYS: readonly string[] = [
  'label',
  'hint',
  'example',
  'title',
  'examples',
];

/**
 * Схема формы действия из входа UC (D-UI-151): поля `fields` по порядку
 * списка, смысл — слоями `F.meaning` (экран главнее UC, UC — сущности),
 * своя схема — со смыслом поля UC под своим. Ошибка спеки — бросок при
 * определении экрана с именами экрана и действия.
 * @see ./action-fields.test.ts
 */
export class ActionFields {
  /** `owner` — слово хозяина действия в тексте ошибки: экран или вклад. */
  constructor(
    private readonly screen: string,
    private readonly action: string,
    private readonly spec: ActionSpec,
    private readonly owner = 'Экран',
  ) {}

  /** Схема входа действия: из `fields`, иначе `input` спеки (без обоих — `undefined`). */
  input(): InputSchema | undefined {
    const { fields, uc, input } = this.spec;
    if (fields === undefined) return input;
    if (uc === undefined) throw this.error('fields без uc — полям неоткуда');
    if (input !== undefined) {
      throw this.error('fields и input вместе — оставьте одно');
    }
    return v.object(this.entries(fields, this.ucEntries(uc)));
  }

  private entries(
    fields: ActionFieldsSpec,
    uc: v.ObjectEntries,
  ): v.ObjectEntries {
    if (fields === 'all') return { ...uc };
    if (fields.length === 0) {
      throw this.error("fields пуст — перечислите поля или задайте 'all'");
    }
    const out: Record<string, v.GenericSchema> = {};
    for (const item of fields) {
      const edit = typeof item === 'string' ? { name: item } : this.edit(item);
      if (Object.hasOwn(out, edit.name)) {
        throw this.error(`поле ${edit.name} в fields дважды`);
      }
      if (!Object.hasOwn(uc, edit.name)) {
        throw this.error(
          `поля ${edit.name} нет во входе UC; есть: ${Object.keys(uc).join(', ')}`,
        );
      }
      out[edit.name] = this.field(edit, uc[edit.name] as v.GenericSchema);
    }
    return out;
  }

  /** Правка без `meaning`, `schema` и `show` ничего не правит — это имя. */
  private edit(edit: ActionFieldEdit): ActionFieldEdit {
    const { name, meaning, schema, show } = edit;
    if (meaning === undefined && schema === undefined && show === undefined) {
      throw this.error(
        `правка поля ${name} без meaning, schema и show — укажите имя строкой`,
      );
    }
    return edit;
  }

  /** Поле формы: поле UC или своя схема, сверху смысл экрана и метки показа. */
  private field(edit: ActionFieldEdit, uc: v.GenericSchema): v.GenericSchema {
    const { name, meaning, schema, show } = edit;
    let out = schema === undefined ? uc : this.own(name, uc, schema);
    if (meaning !== undefined) out = this.meaning(name, out, meaning);
    for (const mark of show ?? []) out = v.pipe(out, this.shown(name, mark));
    return out;
  }

  /** Метка показа; действие со смыслом поля — бросок: смысл пишется одним путём. */
  private shown(name: string, mark: v.GenericMetadata): v.GenericMetadata {
    const carries =
      MEANING_ACTIONS.includes(mark.type) ||
      (mark.type === 'metadata' &&
        'metadata' in mark &&
        typeof mark.metadata === 'object' &&
        mark.metadata !== null &&
        Object.keys(mark.metadata).some((key) => MEANING_KEYS.includes(key)));
    if (carries) {
      throw this.error(
        `show поля ${name} несёт смысл (${mark.type}) — подпись, подсказку и пример задайте в meaning`,
      );
    }
    return mark;
  }

  /** `F.meaning` с текстом ошибки ядра под именами экрана, действия и поля. */
  private meaning(
    name: string,
    schema: v.GenericSchema,
    meaning: FieldMeaningJson,
  ): v.GenericSchema {
    try {
      return F.meaning(schema, meaning);
    } catch (error) {
      const text = error instanceof Error ? error.message : String(error);
      throw this.error(`поле ${name}: ${text}`);
    }
  }

  /**
   * Своя схема поля: смысл поля UC под смыслом своей схемы; пример домена
   * своей помеченной схеме не переносится. Метка чувствительного поля UC
   * обязана быть и у своей схемы — иначе форма покажет значение и пример.
   */
  private own(
    name: string,
    uc: v.GenericSchema,
    schema: v.GenericSchema,
  ): v.GenericSchema {
    for (const [key, mark] of MARKS) {
      if (mark.contains(uc) && !mark.contains(schema)) {
        throw this.error(
          `своя схема поля ${name} без метки ${key} поля UC — оберните её в F.${key}`,
        );
      }
    }
    const { example, ...inherited } = new FieldMeaning(uc).toJSON();
    const merged: FieldMeaningJson = {
      ...inherited,
      ...(example === undefined || SENSITIVE.contains(schema)
        ? {}
        : { example }),
      ...new FieldMeaning(schema).toJSON(),
    };
    return Object.keys(merged).length === 0
      ? schema
      : this.meaning(name, schema, merged);
  }

  /** Поля входа UC; вход не объект полей (`variant`, `union`…) — бросок. */
  private ucEntries(uc: AnyUseCaseDef): v.ObjectEntries {
    const input: unknown = uc.input;
    if (
      typeof input !== 'object' ||
      input === null ||
      !('entries' in input) ||
      typeof input.entries !== 'object' ||
      input.entries === null
    ) {
      throw this.error(
        `вход UC ${uc.name} — не объект полей, форму из fields не собрать — объявите input`,
      );
    }
    return input.entries as v.ObjectEntries;
  }

  private error(text: string): Error {
    return new Error(
      `${this.owner} ${this.screen}, действие ${this.action}: ${text}`,
    );
  }
}

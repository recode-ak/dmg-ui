import { toJsonSchema } from 'dmg-core';
import * as v from 'valibot';
import { SchemaCheck } from '../schema/schema-check';
import { CodeDefect } from '../screen/code-defect';
import { DefText } from './def-text';
import type { NormalizedNote, NoteSpec } from './screen-def.types';

/**
 * Объявивший заметки для сверки значения: ключ объявившего в значении
 * (`screen`, `notification`), сам объявивший, его заметки и слова текста
 * дефекта.
 */
export type NoteOwner = {
  readonly key: string;
  readonly def: object;
  readonly notes: Readonly<Record<string, DeclaredNote>>;
  /** Кто объявил — в тексте дефекта: «экрана», «уведомления». */
  readonly of: string;
  /** Что сверяется — начало текста дефекта формы: «заметка», «заметка перехода». */
  readonly what: string;
};

/**
 * Общее заметок экрана и уведомления (D-UI-175): подпись с подстановками
 * `{путь}` из данных заметки, описание — когда она звучит (граф,
 * документы), схема данных. Объявивший и значение заметки — у наследника.
 */
export abstract class DeclaredNote {
  readonly name: string;
  readonly label: string;
  readonly description: string;
  readonly data: v.GenericSchema | undefined;

  protected constructor(name: string, spec: NoteSpec) {
    this.name = name;
    this.label = spec.label;
    this.description = spec.description;
    this.data = spec.data;
  }

  /** Текст для канала: подпись с подстановками; пустой после них — `undefined`. */
  text(data: unknown): string | undefined {
    const filled = DefText.fill(this.label, data);
    return filled.trim() === '' ? undefined : filled;
  }

  normalize(): NormalizedNote {
    return {
      name: this.name,
      label: this.label,
      description: this.description,
      data: this.data === undefined ? undefined : toJsonSchema(this.data),
    };
  }

  /**
   * Заметки в нормализованной форме (D-UI-175); без заметок ключа нет —
   * общее экрана и уведомления.
   */
  static normalized(notes: Readonly<Record<string, DeclaredNote>>): {
    readonly notes?: readonly NormalizedNote[];
  } {
    const list = Object.values(notes);
    return list.length === 0 ? {} : { notes: list.map((n) => n.normalize()) };
  }

  /**
   * Текст значения заметки, которое вернул код, — одно место сверки
   * источника: форма значения, объявивший — `owner.def`, имя — из его
   * `notes`, данные — по схеме заметки; подпись с подстановками, пустая —
   * `undefined`. Не так — `CodeDefect` из имён с `where` в начале.
   */
  static textOf(
    value: unknown,
    owner: NoteOwner,
    where: string,
  ): string | undefined {
    if (
      typeof value !== 'object' ||
      value === null ||
      !(owner.key in value) ||
      !('note' in value)
    ) {
      throw new CodeDefect(`${where}: ${owner.what} — не значение заметки`);
    }
    const declared: unknown = Reflect.get(value, owner.key);
    const { note } = value;
    if (declared !== owner.def) {
      throw new CodeDefect(`${where}: заметка не своего ${owner.of}`);
    }
    if (typeof note !== 'string' || !Object.hasOwn(owner.notes, note)) {
      throw new CodeDefect(
        `${where}: заметка ${String(note)} не из notes ${owner.of}`,
      );
    }
    const spec = owner.notes[note];
    const data = 'data' in value ? value.data : undefined;
    if (spec?.data !== undefined && !new SchemaCheck(spec.data).run(data).ok) {
      throw new CodeDefect(`${where}: данные заметки ${note} не по схеме`);
    }
    return spec?.text(data);
  }

  /**
   * Данные значения заметки: без схемы — ключа нет; не по схеме — ошибка
   * программиста, бросок с именем `owner.name` (значений в тексте нет).
   */
  protected dataOf(owner: string, data: unknown): { readonly data?: unknown } {
    if (this.data === undefined) return {};
    const parsed = v.safeParse(this.data, data);
    if (!parsed.success) {
      throw new Error(
        `Заметка ${owner}.${this.name}: данные не по схеме — ${SchemaCheck.summary(this.data, parsed.issues)}`,
      );
    }
    return { data: parsed.output };
  }
}

import { toJsonSchema } from 'dmg-core';
import * as v from 'valibot';
import { SchemaCheck } from '../schema/schema-check';
import { DefText } from './def-text';
import type { NormalizedNote, NoteSpec } from './screen-def.types';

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

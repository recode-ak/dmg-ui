import { toJsonSchema } from 'dmg-core';
import * as v from 'valibot';
import { SchemaCheck } from '../schema/schema-check';
import { DefText } from './def-text';
import type {
  AnyScreenDef,
  NormalizedNote,
  NoteSpec,
} from './screen-def.types';
import type { NoteValue } from './screen-note.types';

export type { NoteValue } from './screen-note.types';

/**
 * Заметка экрана (D-UI-175): текст, который канал показывает перед видом
 * после действия экрана, ушедшего переходом `{ to, note }` из `done` или
 * `caught`. Показывается подпись с подстановками `{путь}` из данных
 * заметки; описание — когда она звучит (граф, документы).
 */
export class ScreenNote {
  readonly screen: AnyScreenDef;
  readonly name: string;
  readonly label: string;
  readonly description: string;
  readonly data: v.GenericSchema | undefined;

  constructor(screen: AnyScreenDef, name: string, spec: NoteSpec) {
    this.screen = screen;
    this.name = name;
    this.label = spec.label;
    this.description = spec.description;
    this.data = spec.data;
  }

  /**
   * Значение заметки для перехода: данные не по схеме — ошибка
   * программиста, бросок. У заметки без схемы данных нет.
   */
  with(data?: unknown): NoteValue {
    const head = { screen: this.screen, note: this.name };
    if (this.data === undefined) return head;
    const parsed = v.safeParse(this.data, data);
    if (!parsed.success) {
      throw new Error(
        `Заметка ${this.screen.name}.${this.name}: данные не по схеме — ${SchemaCheck.summary(this.data, parsed.issues)}`,
      );
    }
    return { ...head, data: parsed.output };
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
}

import { DeclaredNote } from './declared-note';
import type { AnyScreenDef, NoteSpec } from './screen-def.types';
import type { NoteValue } from './screen-note.types';

export type { NoteValue } from './screen-note.types';

/**
 * Заметка экрана (D-UI-175): текст, который канал показывает перед видом
 * после действия экрана, ушедшего переходом `{ to, note }` из `done` или
 * `caught`. Показывается подпись с подстановками `{путь}` из данных
 * заметки; описание — когда она звучит (граф, документы).
 */
export class ScreenNote extends DeclaredNote {
  readonly screen: AnyScreenDef;

  constructor(screen: AnyScreenDef, name: string, spec: NoteSpec) {
    super(name, spec);
    this.screen = screen;
  }

  /**
   * Значение заметки для перехода: данные не по схеме — ошибка
   * программиста, бросок. У заметки без схемы данных нет.
   */
  with(data?: unknown): NoteValue {
    return {
      screen: this.screen,
      note: this.name,
      ...this.dataOf(this.screen.name, data),
    };
  }
}

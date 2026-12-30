import { type AnyNotificationDef, type AnyUiAppDef, UiIds } from 'dmg-ui';
import type { AnyPageNotePresenter } from './page-views.types';

/** Имя реестра в отказе UI-06. */
const REGISTRY = 'PageNotes';

/**
 * Слова уведомлений приложения страниц: каждому уведомлению приложения — ровно
 * одно представление, иначе отказ UI-06. Отдельно от видов модулей: страница
 * берёт реестр одним куском и не ждёт код раздела.
 * @see ./page-notes.test.ts
 */
export class PageNotes {
  private constructor(
    private readonly ids: UiIds,
    private readonly notes: ReadonlyMap<
      AnyNotificationDef,
      AnyPageNotePresenter
    >,
  ) {}

  /** Отказ UI-06, по строке на нарушение: нет слов, вне приложения, двое. */
  static of(
    app: AnyUiAppDef,
    presenters: readonly AnyPageNotePresenter[],
  ): PageNotes {
    const defs = presenters.map((presenter) => presenter.def);
    const names = (list: readonly AnyNotificationDef[]) =>
      [...new Set(list)].map((def) => def.name).join(', ');
    const missing = app.notifications.filter((def) => !defs.includes(def));
    const outside = defs.filter((def) => !app.notifications.includes(def));
    const doubled = defs.filter((def, index) => defs.indexOf(def) !== index);
    const lines = [
      ...(missing.length > 0 ? [`нет слов для ${names(missing)}`] : []),
      ...(outside.length > 0 ? [`${names(outside)} вне приложения`] : []),
      ...(doubled.length > 0
        ? [`два представления для ${names(doubled)}`]
        : []),
    ];
    if (lines.length > 0) {
      const head = `UI-06: ${REGISTRY} приложения ${app.name}`;
      throw new Error(lines.map((line) => `${head}: ${line}`).join('\n'));
    }
    return new PageNotes(
      new UiIds(app.set),
      new Map(presenters.map((presenter) => [presenter.def, presenter])),
    );
  }

  /** Слова по `id` и данным с провода; пусто или нет такого — `undefined`. */
  text(id: string, data: unknown): string | undefined {
    const def = this.ids.findNotification(id);
    const text = def && this.notes.get(def)?.text(data).trim();
    return text === '' ? undefined : text;
  }
}

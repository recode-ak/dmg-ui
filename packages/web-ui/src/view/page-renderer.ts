import {
  type ActionField,
  FieldInput,
  type InstanceView,
  type NotificationPreview,
  UiIds,
} from 'dmg-ui';
import type { AppPageViews } from './app-page-views';

/** Тексты страницы: подписи рендера вида (на них опираются снимки) и состояний области. */
export const PAGE_TEXTS = {
  retry: 'Повторить',
  delegate: 'Ты работаешь за другого человека',
  readOnly: 'только чтение',
  optional: 'необязательно',
  blank: '____',
  example: 'Пример',
  limits: 'Пределы',
  loading: 'Загрузка…',
  refreshing: 'Обновляется…',
  expected: 'Ждём ответа…',
  offline: 'Нет связи — переподключаемся',
  confirm: 'Подтвердить',
  next: 'Дальше',
  prev: 'Назад',
  chosen: (chosen: number, total: number) => `выбрано ${chosen} из ${total}`,
  counter: (length: number, max: number) => `${length} / ${max}`,
} as const;

/**
 * Рендер вида и уведомления в текст страницы без клиента, провода и сервера:
 * заголовок, тело представления, формы действий с подписями полей и кнопкой,
 * действие-ссылка — строкой «подпись: адрес» (D-UI-168). Подписи — из Def
 * экрана (`UiIds.findScreen`), действий — в наборе: свои и варианты вкладов
 * мест (`UiSetDef.actionsOf`). Реализует порт
 * `ExampleRenderer` помощника рендера примеров.
 */
export class PageRenderer {
  private readonly ids: UiIds;

  constructor(private readonly views: AppPageViews) {
    this.ids = new UiIds(views.set);
  }

  screen(view: InstanceView): string {
    return this.join([
      `# ${this.ids.findScreen(view.screen)?.label ?? view.screen}`,
      this.header(view),
      ...this.content(view),
    ]);
  }

  notification(preview: NotificationPreview): string {
    return this.views.notification(preview.notification).text(preview.data);
  }

  private content(view: InstanceView): readonly (string | undefined)[] {
    if (view.status === 'refused') {
      return [view.refusal?.text, this.form(PAGE_TEXTS.retry, [])];
    }
    const def = this.ids.findScreen(view.screen);
    // Действия экрана в наборе: свои и варианты вкладов его мест.
    const entries =
      def === undefined ? undefined : this.views.set.actionsOf(def);
    return [
      this.views.screen(view.screen).text(view),
      ...view.actions
        .filter((action) => action.availability.kind === 'available')
        .map((action) => {
          const label = entries?.[action.name]?.label ?? action.name;
          // Действие-ссылка — строка «подпись: адрес», не кнопка (D-UI-168).
          return action.link === undefined
            ? this.form(label, action.fields)
            : `${label}: ${action.link}`;
        }),
      ...view.locals
        .filter((local) => local.availability.kind === 'available')
        .map((local) =>
          this.form(def?.locals[local.name]?.label ?? local.name, local.fields),
        ),
    ];
  }

  /** Форма: поля с подписями и кнопка действия. */
  private form(label: string, fields: readonly ActionField[]): string {
    return [
      ...fields.map((field) => `  ${this.field(field)}`),
      `  [${label}]`,
    ].join('\n');
  }

  private field(field: ActionField): string {
    const mark = field.optional ? ` (${PAGE_TEXTS.optional})` : '';
    const input =
      field.choices === undefined
        ? PAGE_TEXTS.blank
        : field.choices.map((choice) => choice.label).join(' | ');
    const notes = this.notes(field);
    return `${field.label}${mark}: ${input}${notes === '' ? '' : ` — ${notes}`}`;
  }

  /** Подсказка, пример и пределы через «; »; пустые части опускаются. */
  private notes(field: ActionField): string {
    const limits = new FieldInput(field).limitsText();
    return [
      field.hint,
      field.example === undefined
        ? undefined
        : `${PAGE_TEXTS.example}: ${field.example}`,
      limits === undefined ? undefined : `${PAGE_TEXTS.limits}: ${limits}`,
    ]
      .filter((part) => part !== undefined)
      .join('; ');
  }

  private header(view: InstanceView): string | undefined {
    const { delegate, readOnly } = view.context;
    if (!delegate && !readOnly) return undefined;
    const marks = [
      delegate ? PAGE_TEXTS.delegate : undefined,
      readOnly ? PAGE_TEXTS.readOnly : undefined,
    ].filter((mark) => mark !== undefined);
    return `(${marks.join(', ')})`;
  }

  /** Части через пустую строку; пустые части опускаются. */
  private join(parts: readonly (string | undefined)[]): string {
    return parts
      .filter((part) => part !== undefined && part !== '')
      .join('\n\n');
  }
}

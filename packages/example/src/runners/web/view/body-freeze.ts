import type {
  ActionModel,
  FormModel,
  ScreenBody,
  TaskRowModel,
} from '../../../frontend/web-kit/region-model.types';

/**
 * Отключает всё управление тела: строки, перетаскивание, зону, кнопки, формы
 * (и в разделах других модулей).
 * Ссылки остаются как есть и нажимаемыми: на сервер они не идут, поэтому их
 * не касаются ни обрыв связи, ни ожидание итога, ни загрузка другого экрана
 * (`loading`) — ссылка прежнего показа ведёт туда же (D-UI-168).
 */
export class BodyFreeze {
  freeze(body: ScreenBody): ScreenBody {
    switch (body.kind) {
      case 'list':
        return {
          ...body,
          rows: this.rows(body.rows),
          actions: this.actions(body.actions),
          forms: this.forms(body.forms),
        };
      case 'card':
        return {
          ...body,
          draggable: false,
          dropEnabled: false,
          actions: this.actions(body.actions),
          forms: this.forms(body.forms),
        };
      case 'assigned':
        return {
          ...body,
          rows: this.rows(body.rows),
          actions: this.actions(body.actions),
        };
      case 'profile':
        return {
          ...body,
          sections: body.sections.map((section) => ({
            ...section,
            actions: this.actions(section.actions),
            forms: this.forms(section.forms),
          })),
        };
      case 'user':
      case 'menu':
        return body;
    }
  }

  private rows(rows: readonly TaskRowModel[]): TaskRowModel[] {
    return rows.map((row) => ({ ...row, selectable: false, openable: false }));
  }

  private actions(actions: readonly ActionModel[]): ActionModel[] {
    return actions.map((action) => ({ ...action, enabled: false }));
  }

  private forms(forms: readonly FormModel[]): FormModel[] {
    return forms.map((form) => ({ ...form, enabled: false, available: false }));
  }
}

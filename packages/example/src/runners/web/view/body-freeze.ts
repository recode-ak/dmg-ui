import type {
  ActionModel,
  FormModel,
  RowBlockModel,
  RowButtonModel,
  ScreenBody,
  TaskRowModel,
} from '../../../frontend/web-kit/region-model.types';

/**
 * Отключает всё управление тела: строки и их кнопки, перетаскивание, зону,
 * кнопки, формы, блоки строк (и в разделах других модулей) — у каждого вида,
 * меню тоже; у «Пользователя» своего управления нет.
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
          blocks: this.blocks(body.blocks),
        };
      case 'menu':
        return {
          ...body,
          actions: this.actions(body.actions),
          forms: this.forms(body.forms),
          blocks: this.blocks(body.blocks),
        };
      case 'card':
        return {
          ...body,
          draggable: false,
          dropEnabled: false,
          actions: this.actions(body.actions),
          forms: this.forms(body.forms),
          blocks: this.blocks(body.blocks),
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
        return body;
    }
  }

  private rows(rows: readonly TaskRowModel[]): TaskRowModel[] {
    return rows.map((row) => ({
      ...row,
      selectable: false,
      openable: false,
      buttons: this.buttons(row.buttons),
    }));
  }

  private blocks(blocks: readonly RowBlockModel[]): RowBlockModel[] {
    return blocks.map((block) => ({
      ...block,
      rows: block.rows.map((row) => this.buttons(row)),
    }));
  }

  private buttons(buttons: readonly RowButtonModel[]): RowButtonModel[] {
    return buttons.map((button) => ({ ...button, enabled: false }));
  }

  private actions(actions: readonly ActionModel[]): ActionModel[] {
    return actions.map((action) => ({ ...action, enabled: false }));
  }

  private forms(forms: readonly FormModel[]): FormModel[] {
    return forms.map((form) => ({ ...form, enabled: false, available: false }));
  }
}

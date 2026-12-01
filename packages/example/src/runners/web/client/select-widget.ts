import type { FieldModel } from '../../../frontend/web-kit/region-model.types';
import { EXAMPLE_PEOPLE } from '../common/example-people.const';
import { CLIENT_TEXTS } from './client-texts.const';
import { h } from './dom-element';
import type { FieldWidget, WidgetBuild, WidgetEnv } from './field-dom.types';

/**
 * Список: варианты поля (значение элемента — номер варианта) или люди примера
 * (`person`, значение — `uuid`). Пустой пункт «— выберите —» — у
 * необязательного поля и пока ничего не выбрано.
 */
export class SelectWidget implements FieldWidget {
  constructor(private readonly people: boolean) {}

  build(env: WidgetEnv): WidgetBuild {
    const { field } = env;
    const blank = h('option', { value: '', text: CLIENT_TEXTS.choose });
    const options = this.people
      ? EXAMPLE_PEOPLE.map((person) =>
          h('option', { value: person.uuid, text: person.name }),
        )
      : (field.choices ?? []).map((choice, index) =>
          h('option', { value: String(index), text: choice.label }),
        );
    const withBlank =
      this.people ||
      field.optional ||
      !(field.choices ?? []).some((choice) => choice.chosen);
    const select = h(
      'select',
      {
        ...env.props(),
        value: this.selected(field),
        aria: env.aria,
      },
      withBlank ? [blank, ...options] : options,
    );
    select.addEventListener('change', () => {
      const live = env.binding();
      if (live === undefined) return;
      if (this.people || select.value === '') {
        live.onInput(select.value);
        return;
      }
      const choice = field.choices?.[Number(select.value)];
      if (choice !== undefined) live.onInput(choice.value);
    });
    select.addEventListener('blur', () => env.binding()?.onBlur());
    return {
      element: select,
      grouped: false,
      sync: (next) => {
        if (select.ownerDocument.activeElement === select) return;
        const value = this.selected(next);
        if (select.value !== value) select.value = value;
      },
    };
  }

  /** Значение элемента по модели: `uuid` человека или номер выбранного варианта. */
  private selected(field: FieldModel): string {
    if (this.people) return field.value;
    const index = (field.choices ?? []).findIndex((choice) => choice.chosen);
    return index < 0 ? '' : String(index);
  }
}

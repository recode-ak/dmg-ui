import { h } from './dom-element';
import type { FieldWidget, WidgetBuild, WidgetEnv } from './field-dom.types';

/**
 * Один флажок обязательного «да/нет» с начальным значением: отмечен — первый
 * вариант, снят — второй (`onInput(второй.value)`).
 */
export class CheckboxWidget implements FieldWidget {
  build(env: WidgetEnv): WidgetBuild {
    const [on, off] = env.field.choices ?? [];
    const box = h('input', {
      ...env.props(),
      type: 'checkbox',
      checked: on?.chosen === true,
      aria: env.aria,
    });
    box.addEventListener('change', () => {
      const choice = box.checked ? on : off;
      if (choice !== undefined) env.binding()?.onInput(choice.value);
    });
    box.addEventListener('blur', () => env.binding()?.onBlur());
    return {
      element: box,
      grouped: false,
      sync: (next) => {
        box.checked = next.choices?.[0]?.chosen === true;
      },
    };
  }
}

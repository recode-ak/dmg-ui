import { ControlIds } from '../../../frontend/web-kit/control-ids';
import { h } from './dom-element';
import type { FieldWidget, WidgetBuild, WidgetEnv } from './field-dom.types';

/**
 * Одиночный выбор радио-строками; `scale` — ряд, подписи под кнопками.
 * Выбор — `onInput(значение варианта)`; отметка и фокус по номеру варианта.
 */
export class RadioWidget implements FieldWidget {
  constructor(private readonly scale: boolean) {}

  build(env: WidgetEnv): WidgetBuild {
    const { field, form } = env;
    const radios = (field.choices ?? []).map((choice, index) => {
      const radio = h('input', {
        ...env.props(index),
        type: 'radio',
        value: String(index),
        checked: choice.chosen,
      });
      radio.addEventListener('change', () => {
        if (radio.checked) env.binding()?.onInput(choice.value);
      });
      return radio;
    });
    const group = h(
      'div',
      {
        class: this.scale ? 'choices scale' : 'choices',
        role: 'radiogroup',
        aria: {
          labelledby: ControlIds.label(env.region, form.name, field.name),
          ...env.aria,
        },
      },
      (field.choices ?? []).map((choice, index) =>
        h('label', { class: 'choice' }, [
          radios[index],
          h('span', { text: choice.label }),
        ]),
      ),
    );
    group.addEventListener('focusout', (event) => {
      if (
        !(
          event.relatedTarget instanceof Node &&
          group.contains(event.relatedTarget)
        )
      ) {
        env.binding()?.onBlur();
      }
    });
    return {
      element: group,
      grouped: true,
      sync: (next) => {
        radios.forEach((radio, index) => {
          radio.checked = next.choices?.[index]?.chosen === true;
        });
      },
    };
  }
}

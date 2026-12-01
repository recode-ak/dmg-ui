import { ControlIds } from '../../../frontend/web-kit/control-ids';
import { h } from './dom-element';
import type { FieldWidget, WidgetBuild, WidgetEnv } from './field-dom.types';

/**
 * Набор флажков: каждый вариант — свой флажок, `onToggle(значение)`.
 * Вариант, который нельзя добавить (предел набора), остаётся на клавиатуре:
 * причина — `title` и скрытый текст по `aria-describedby`; нажатие ничего не
 * меняет, отметка возвращается к модели.
 */
export class CheckboxesWidget implements FieldWidget {
  build(env: WidgetEnv): WidgetBuild {
    const { field, form, region } = env;
    const boxes = (field.choices ?? []).map((choice, index) => {
      const box = h('input', {
        ...env.props(index),
        type: 'checkbox',
        checked: choice.chosen,
      });
      box.addEventListener('change', () => {
        const live = env.binding();
        live?.onToggle(choice.value);
        // Недоступный вариант молчит: отметка не должна расходиться с формой.
        box.checked = live?.choices?.[index]?.chosen ?? choice.chosen;
      });
      return box;
    });
    const notes = boxes.map(() => h('span', { class: 'reason' }));
    const mark = (index: number, blocked: string | undefined): void => {
      const box = boxes[index];
      const note = notes[index];
      if (box === undefined || note === undefined) return;
      if (blocked === undefined) {
        box.removeAttribute('title');
        box.removeAttribute('aria-disabled');
        box.removeAttribute('aria-describedby');
        note.removeAttribute('id');
        note.textContent = '';
        return;
      }
      const id = ControlIds.blocked(region, form.name, field.name, index);
      box.setAttribute('title', blocked);
      box.setAttribute('aria-disabled', 'true');
      box.setAttribute('aria-describedby', id);
      note.setAttribute('id', id);
      note.textContent = blocked;
    };
    (field.choices ?? []).forEach((choice, index) => {
      mark(index, choice.blocked);
    });
    const group = h(
      'div',
      {
        class: 'choices',
        role: 'group',
        aria: {
          labelledby: ControlIds.label(region, form.name, field.name),
          ...env.aria,
        },
      },
      (field.choices ?? []).map((choice, index) =>
        h('label', { class: 'choice' }, [
          boxes[index],
          h('span', { text: choice.label }),
          notes[index],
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
        boxes.forEach((box, index) => {
          const choice = next.choices?.[index];
          box.checked = choice?.chosen === true;
          mark(index, choice?.blocked);
        });
      },
    };
  }
}

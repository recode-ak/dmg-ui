import { h } from './dom-element';
import type { FieldWidget, WidgetBuild, WidgetEnv } from './field-dom.types';

/** Строк в длинном тексте по умолчанию. */
const ROWS = 4;

/**
 * Длинный текст: Enter — перенос строки (отправка — кнопкой). Счётчик рисует
 * поле; значение из модели ставится только в элемент не в фокусе.
 */
export class TextareaWidget implements FieldWidget {
  build(env: WidgetEnv): WidgetBuild {
    const area = h('textarea', {
      ...env.props(),
      rows: ROWS,
      value: env.field.value,
      aria: env.aria,
    });
    area.addEventListener('input', () => env.binding()?.onInput(area.value));
    area.addEventListener('blur', () => env.binding()?.onBlur());
    return {
      element: area,
      grouped: false,
      sync: (next) => {
        if (area.ownerDocument.activeElement === area) return;
        if (area.value !== next.value) area.value = next.value;
      },
    };
  }
}

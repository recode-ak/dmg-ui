import type { FieldBounds } from '../../../frontend/web-kit/region-model.types';
import { h } from './dom-element';
import type { FieldWidget, WidgetBuild, WidgetEnv } from './field-dom.types';

/** Вид элемента однострочного ввода. */
type InputKind = 'text' | 'number' | 'date' | 'password';

/**
 * Однострочный ввод: строка, число с пределами, дата (нативная, ISO), момент
 * (текст с подсказкой формата) и секрет. Событие `input` — в `onInput`,
 * `blur` — в `onBlur`. Значение из модели ставится только в элемент не в
 * фокусе; у секрета — никогда ни в `value`, ни в атрибуты.
 */
export class InputWidget implements FieldWidget {
  constructor(private readonly kind: InputKind) {}

  build(env: WidgetEnv): WidgetBuild {
    const { field } = env;
    const secret = this.kind === 'password';
    const bounds: Partial<FieldBounds> =
      this.kind === 'number' ? (field.bounds ?? {}) : {};
    const input = h('input', {
      ...env.props(),
      type: this.kind,
      ...(secret ? { autocomplete: 'new-password' as const } : {}),
      ...(secret ? {} : { value: field.value }),
      ...bounds,
      aria: env.aria,
    });
    input.addEventListener('input', () => env.binding()?.onInput(input.value));
    input.addEventListener('blur', () => env.binding()?.onBlur());
    return {
      element: input,
      grouped: false,
      sync: (next) => {
        if (secret || input.ownerDocument.activeElement === input) return;
        if (input.value !== next.value) input.value = next.value;
      },
    };
  }
}

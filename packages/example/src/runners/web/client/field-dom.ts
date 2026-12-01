import { ControlIds } from '../../../frontend/web-kit/control-ids';
import type {
  FieldModel,
  FormModel,
} from '../../../frontend/web-kit/region-model.types';
import type { ExampleRegion } from '../common/example-web.types';
import type { RegionFrame } from '../view/region-frame';
import { CLIENT_TEXTS } from './client-texts.const';
import { h } from './dom-element';
import type { FieldView, FieldWidget, WidgetEnv } from './field-dom.types';
import { WIDGET_TABLE } from './widget-table.const';

/** Что нужно построителю поля. */
type FieldDomSpec = {
  readonly region: ExampleRegion;
  readonly frame: RegionFrame;
};

/**
 * Поле формы: подпись с клавишей, виджет по ключу реестра, подсказка,
 * счётчик, состояние секрета и замечания. Виджет — из таблицы
 * построителей; ключа без построителя нет — дефект сборки, бросок.
 * Производное (замечания, счётчик, секрет, отметки) обновляется на месте.
 */
export class FieldDom {
  constructor(private readonly spec: FieldDomSpec) {}

  build(form: FormModel, field: FieldModel): FieldView {
    const { region, frame } = this.spec;
    const table: Readonly<Record<string, FieldWidget>> = WIDGET_TABLE;
    const widget = table[field.widget];
    if (widget === undefined) {
      throw new Error(`FieldDom: нет построителя виджета ${field.widget}`);
    }
    const helpId = ControlIds.help(region, form.name, field.name);
    const labelId = ControlIds.label(region, form.name, field.name);
    const env: WidgetEnv = {
      region,
      form,
      field,
      labelId,
      binding: () => frame.pageOf(form.name)?.form?.bind(field.name),
      props: (index = 0) => ({
        name: field.name,
        disabled: !form.available,
        data: {
          'focus-key': ControlIds.choiceFocus(form.name, field.name, index),
          widget: field.widget,
          ...(index === 0 && field.hotkey !== undefined
            ? { hotkey: field.hotkey }
            : {}),
        },
      }),
      aria: {
        ...(field.help === undefined ? {} : { describedby: helpId }),
        ...(field.hotkey === undefined ? {} : { keyshortcuts: field.hotkey }),
      },
    };
    const built = widget.build(env);
    const issues = h('ul', { class: 'issues' });
    // Список замечаний пересобирается только при другом тексте: фокус и выделение не мигают.
    let listed = '';
    const list = (texts: readonly string[]): void => {
      const joined = texts.join('\n');
      if (joined === listed && issues.childElementCount === texts.length)
        return;
      listed = joined;
      issues.replaceChildren(...texts.map((text) => h('li', { text })));
    };
    list(field.issues);
    const counter =
      field.counter === undefined
        ? undefined
        : h('p', { class: 'counter', text: field.counter });
    const secret =
      field.secretState === undefined
        ? undefined
        : h('p', { class: 'secret-state', text: field.secretState });
    const caption = h('span', { class: 'label', id: labelId }, [
      h('span', {
        text: field.optional
          ? `${field.label}${CLIENT_TEXTS.optional}`
          : field.label,
      }),
      field.hotkey === undefined
        ? undefined
        : h('kbd', {
            title: CLIENT_TEXTS.hotkey,
            aria: { hidden: 'true' },
            text: field.hotkey,
          }),
    ]);
    const element = h('div', { class: 'field' }, [
      built.grouped ? caption : h('label', {}, [caption, built.element]),
      built.grouped ? built.element : undefined,
      field.help === undefined
        ? undefined
        : h('p', { class: 'help', id: helpId, text: field.help }),
      counter,
      secret,
      issues,
    ]);
    return {
      element,
      sync: (next) => {
        list(next.issues);
        if (counter !== undefined && next.counter !== undefined) {
          counter.textContent = next.counter;
        }
        if (secret !== undefined && next.secretState !== undefined) {
          secret.textContent = next.secretState;
        }
        built.sync(next);
      },
    };
  }
}

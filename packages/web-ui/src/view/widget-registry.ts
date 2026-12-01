import type { FieldBinding } from 'dmg-ui';
import type { WidgetFieldKeys, WidgetTable } from './widget.types';
import { WidgetKeys } from './widget-keys';

/**
 * Реестр «вид → виджет»: ключ — привязка по имени поля или `WidgetKeys`,
 * виджет — чем рисует оболочка канала. Реестр неизменяем: `replace` и
 * `forField` дают новый, прежний не меняется. Ключа без виджета нет — это
 * дефект сборки канала, а не данных человека (ERR-06).
 * @see ./widget-registry.test.ts
 */
export class WidgetRegistry<W> {
  private constructor(
    private readonly widgets: WidgetTable<W>,
    private readonly fields: WidgetFieldKeys,
  ) {}

  static of<W>(defaults: WidgetTable<W>): WidgetRegistry<W> {
    return new WidgetRegistry({ ...defaults }, {});
  }

  /** Заменить встроенный виджет ключа или добавить новый. */
  replace(key: string, widget: W): WidgetRegistry<W> {
    return new WidgetRegistry({ ...this.widgets, [key]: widget }, this.fields);
  }

  /** Свой ключ полю по имени: поле выбирается им, а не видом; у секрета — `keyOf`. */
  forField(name: string, key: string): WidgetRegistry<W> {
    return new WidgetRegistry(this.widgets, { ...this.fields, [name]: key });
  }

  /** Ключ привязки: секрет — всегда `secret`, прочие — по имени поля или виду. */
  keyOf(binding: FieldBinding): string {
    if (binding.field.secret === true) return 'secret';
    return this.fields[binding.field.name] ?? WidgetKeys.of(binding);
  }

  widget(binding: FieldBinding): W {
    const key = this.keyOf(binding);
    const widget = this.widgets[key];
    if (widget === undefined) {
      throw new Error(`Реестр виджетов: нет виджета для ключа ${key}`);
    }
    return widget;
  }
}

import type { FieldWidgetKey } from '../../../frontend/web-kit/field-widgets.const';
import { CheckboxWidget } from './checkbox-widget';
import { CheckboxesWidget } from './checkboxes-widget';
import type { FieldWidget } from './field-dom.types';
import { InputWidget } from './input-widget';
import { RadioWidget } from './radio-widget';
import { SelectWidget } from './select-widget';
import { TextareaWidget } from './textarea-widget';

/**
 * Построители DOM по ключу виджета: ключ даёт реестр модели
 * (`FieldModel.widget`), здесь — чем он рисуется. Ключа без построителя нет:
 * таблица обязана покрывать весь перечень ключей примера.
 */
export const WIDGET_TABLE = {
  text: new InputWidget('text'),
  number: new InputWidget('number'),
  date: new InputWidget('date'),
  datetime: new InputWidget('text'),
  textarea: new TextareaWidget(),
  checkbox: new CheckboxWidget(),
  radio: new RadioWidget(false),
  scale: new RadioWidget(true),
  select: new SelectWidget(false),
  checkboxes: new CheckboxesWidget(),
  secret: new InputWidget('password'),
  person: new SelectWidget(true),
} satisfies Record<FieldWidgetKey, FieldWidget>;

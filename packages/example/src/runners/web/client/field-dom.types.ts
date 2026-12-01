import type { FieldBinding } from 'dmg-ui';
import type {
  FieldModel,
  FormModel,
} from '../../../frontend/web-kit/region-model.types';
import type { ExampleRegion } from '../common/example-web.types';
import type { ElementProps } from './dom-element.types';

/** Общие свойства элемента ввода: имя, отключение, ключ фокуса и виджета. */
export type ControlProps = Pick<ElementProps, 'name' | 'disabled' | 'data'>;

/**
 * Что нужно построителю виджета: поле и форма модели, живая привязка поля
 * (обработчики ввода одни на всю жизнь формы, варианты — свежие) и общие
 * свойства элемента.
 */
export type WidgetEnv = {
  readonly region: ExampleRegion;
  readonly form: FormModel;
  readonly field: FieldModel;
  /** Идентификатор подписи поля — для группы, у которой подписи-обёртки нет. */
  readonly labelId: string;
  /** Привязка поля; формы больше нет — `undefined`, ввод молчит. */
  readonly binding: () => FieldBinding | undefined;
  /**
   * Свойства элемента ввода с номером `index` среди элементов поля: ключ
   * фокуса у первого — ключ поля, у прочих — с номером; клавиша поля — у первого.
   */
  readonly props: (index?: number) => ControlProps;
  /** `aria-describedby` подсказки и `aria-keyshortcuts` — для главного элемента поля. */
  readonly aria: Readonly<Record<string, string>>;
};

/** Построенный виджет: элемент, признак группы и приведение к новой модели поля. */
export type WidgetBuild = {
  readonly element: HTMLElement;
  /** Группа (радио, набор флажков): подпись снаружи, элемент подписан `aria-labelledby`. */
  readonly grouped: boolean;
  /**
   * Привести производное к модели той же структуры: значение — только у
   * элемента не в фокусе, секрет — никогда; блокировки вариантов, отметки.
   */
  readonly sync: (field: FieldModel) => void;
};

/** Построитель виджета по ключу реестра. */
export type FieldWidget = {
  build(env: WidgetEnv): WidgetBuild;
};

/** Построенное поле: корень и приведение производного (счётчик, замечания, секрет, виджет). */
export type FieldView = {
  readonly element: HTMLElement;
  readonly sync: (field: FieldModel) => void;
};

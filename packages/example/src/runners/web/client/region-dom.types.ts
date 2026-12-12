import type { RegionModel } from '../../../frontend/web-kit/region-model.types';
import type { WebRegion } from '../common/web.types';
import type { Gestures } from '../view/gestures';
import type { RegionFrame } from '../view/region-frame';
import type { DragDom } from './drag-dom';

/** Сборка показа одной области. */
export type RegionDomSpec = {
  readonly name: WebRegion;
  readonly frame: RegionFrame;
  readonly gestures: Gestures;
  readonly drag: DragDom;
  /** Закрытие области кнопкой; без него кнопки нет. */
  readonly close?: () => void;
  /** Текст пустой области. */
  readonly placeholder?: string;
  /** Новая модель области показана. */
  readonly onModel?: (model: RegionModel) => void;
};

import type { WebRegion } from '../common/web.types';
import type { Gestures } from '../view/gestures';
import type { RegionFrame } from '../view/region-frame';
import type { DragDom } from './drag-dom';

/** Что нужно построителю тела области. */
export type BodyDomSpec = {
  readonly name: WebRegion;
  readonly gestures: Gestures;
  /** Кадр области: живые формы, нажатие «Отправить» и применение исхода. */
  readonly frame: RegionFrame;
  readonly drag: DragDom;
  /** Заново показать область по последнему состоянию: форма после успеха забыта. */
  readonly redraw: () => void;
  /** Поставить фокус на элемент с ключом при следующей перерисовке. */
  readonly focus: (key: string) => void;
};

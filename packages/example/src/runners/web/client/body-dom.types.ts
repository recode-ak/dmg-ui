import type { ExampleRegion } from '../common/example-web.types';
import type { ExampleGestures } from '../view/example-gestures';
import type { RegionFrame } from '../view/region-frame';
import type { DragDom } from './drag-dom';

/** Что нужно построителю тела области. */
export type BodyDomSpec = {
  readonly name: ExampleRegion;
  readonly gestures: ExampleGestures;
  /** Кадр области: живые формы, нажатие «Отправить» и применение исхода. */
  readonly frame: RegionFrame;
  readonly drag: DragDom;
  /** Заново показать область по последнему состоянию: форма после успеха забыта. */
  readonly redraw: () => void;
  /** Поставить фокус на элемент с ключом при следующей перерисовке. */
  readonly focus: (key: string) => void;
};

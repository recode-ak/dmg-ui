import type { AnyScreenDef, DataOf } from 'dmg-ui';
import { ModuleView, type ModuleViews } from 'dmg-ui/web-ui';
import type { ScreenLines } from './region-store.types';

/** Вид экрана в этих модулях — строки его данных; разметка общая на модуль. */
export type DataLines = (data: unknown) => readonly string[];

export const screenLines = <D extends AnyScreenDef>(
  def: D,
  lines: (data: DataOf<D>) => readonly string[],
): ModuleView<DataLines> =>
  // Соответствие данных схеме экрана гарантирует ядро.
  ModuleView.for(def, (data: unknown) => lines(data as DataOf<D>));

export const linesOf =
  (views: ModuleViews<DataLines>): ScreenLines =>
  (screen, data) =>
    views.find(screen)?.(data) ?? [];

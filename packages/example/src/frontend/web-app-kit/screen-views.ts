import type { AnyScreenDef, DataOf, StateOf } from 'dmg-ui';
import { ModuleView, type ModuleViews } from 'dmg-ui/web-ui';
import type { ScreenDraws } from './screen-model.types';

/** Что вид экрана кладёт на страницу из его данных и состояния. */
export type ScreenShow = {
  /** Заголовок о деле — из данных; нет — имя экрана. */
  readonly title?: string;
  /** Строка над заголовком. */
  readonly before?: string;
  /** Строка под заголовком. */
  readonly below?: string;
  /** Подсказка экрана здесь не к месту. */
  readonly noHint?: true;
  readonly facts?: readonly { readonly label: string; readonly text: string }[];
  readonly items?: ScreenItems;
  /** Действие без полей, которое на этом экране главное, пока доступно. */
  readonly main?: string;
  /** Имена действий и ссылок, которых страница не рисует. */
  readonly omit?: readonly string[];
};

export type ScreenItems = {
  /** Список данных: по нему находится блок кнопок `PageRowBlock.list`. */
  readonly list: string;
  /** По месту в списке, без пропусков. */
  readonly rows: readonly ScreenItem[];
  /** Слово вместо пустого списка; пусто — ничего. */
  readonly none: string;
  /** Локальное действие отметки: отдельной формой не показывается. */
  readonly pick?: { readonly form: string; readonly field: string };
};

export type ScreenItem = {
  readonly title: string;
  readonly detail?: string;
  /** Какие действия строки показать; нет — все. */
  readonly actions?: readonly string[];
  /** Действия экрана, стоящие в этой строке и больше нигде. */
  readonly forms?: readonly string[];
  /**
   * Действие экрана или самой строки, которым её открывают: стоит на месте
   * названия и подписано им.
   */
  readonly opens?: string;
  readonly pick?: { readonly value: string; readonly chosen: boolean };
};

/** Вид экрана в этих модулях: заголовок и данные; разметка общая на модуль. */
export type ScreenDraw = {
  readonly title: string;
  show(data: unknown, state: unknown): ScreenShow;
};

export const screenShow = <D extends AnyScreenDef>(
  def: D,
  show: (data: DataOf<D>, state: StateOf<D>) => ScreenShow,
): ModuleView<ScreenDraw> => {
  // «Назад» — дело браузера и каркаса: такое действие страница не рисует.
  const backs = Object.entries(
    def.actions as Readonly<Record<string, { readonly back?: true }>>,
  ).flatMap(([name, action]) => (action.back ? [name] : []));
  return ModuleView.for(def, {
    title: def.label,
    // Соответствие данных и состояния схемам экрана гарантирует ядро.
    show: (data: unknown, state: unknown) => {
      const shown = show(data as DataOf<D>, state as StateOf<D>);
      return { ...shown, omit: [...backs, ...(shown.omit ?? [])] };
    },
  });
};

export const drawsOf =
  (views: ModuleViews<ScreenDraw>): ScreenDraws =>
  (screen) =>
    views.find(screen);

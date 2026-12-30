import type { PageRouteDef } from 'dmg-ui/web-ui';
import type { ThemeScript } from '../../web-app/server/theme-script';
import type { ExamplePerson } from '../common/example-people.types';

/**
 * Что рисует оболочка: человек (нет — страница выбора) и порт сервера для
 * политики содержимого. `open` — одна страница всем, без имён и форм: шапку
 * рисует клиент.
 */
export type PageShellSpec = {
  readonly person: ExamplePerson | undefined;
  readonly port: number;
  readonly open?: boolean;
  /** Название открытой страницы — продукта; нет — раннера web. */
  readonly title?: string;
  /** Пути входного куска и стилей из сборки; нет — постоянные. */
  readonly entry?: string;
  readonly sheet?: string;
  /** Ссылки установки на телефон, после стилей; с ними политика пускает манифест и worker. */
  readonly install?: string;
  /**
   * Скрипт темы: встаёт после `install` (его метатеги он переключает), и оба —
   * до стилей; политика пускает его по хешу. Нет — страница прежняя.
   */
  readonly theme?: ThemeScript;
  /** `form-action` политики, когда формы уходят не только к себе; нет — `'self'`. */
  readonly formAction?: string;
  /** Видимые из них — меню в шапке; по умолчанию — адреса раннера web. */
  readonly routes?: readonly PageRouteDef[];
  /** Своё продукта на странице с клиентом; нет — страница прежняя. */
  readonly page?: PageShellMarkup;
};

/** Разметка продукта без данных запроса: значения — его константы. */
export type PageShellMarkup = {
  /** Перед ссылкой на стили. */
  readonly head: string;
  /** Перед скриптом клиента: видно, пока он не приехал. */
  readonly body: string;
};

/** Готовая страница: разметка и заголовки ответа. */
export type PageShellPage = {
  readonly html: string;
  readonly headers: Record<string, string>;
};

import type { PageRouteDef } from 'dmg-ui/web-ui';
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
  /** Видимые из них — меню в шапке; по умолчанию — адреса раннера web. */
  readonly routes?: readonly PageRouteDef[];
};

/** Готовая страница: разметка и заголовки ответа. */
export type PageShellPage = {
  readonly html: string;
  readonly headers: Record<string, string>;
};

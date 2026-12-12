import type { AddressJson } from 'dmg-ui';
import type { LinkModel } from '../../../frontend/web-kit/link-model.types';

/** Запись входящих для показа: текст, ссылки на экраны и кнопки-ссылки. */
export type InboxItem = {
  readonly text: string;
  readonly links: readonly AddressJson[];
  /** Кнопки-ссылки уведомления (D-UI-168): `href` только у безопасного адреса. */
  readonly outlinks: readonly LinkModel[];
};

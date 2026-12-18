import type { AddressJson } from '../address/address-codec.types';
import type { AnyPlugDef } from '../manifest/plug-def.types';
import type { AnyUiSetDef } from '../manifest/ui-set-def.types';
import type { AppCodeLoaders } from './app-code-loaders';
import type { NotificationOutlink } from './notification-targets.types';

/** Превью набора UI: набор и сборка кода того же набора; портов нет. */
export type ScreenPreviewSpec = {
  readonly set: AnyUiSetDef;
  readonly codes: AppCodeLoaders;
};

/**
 * Пример вклада для превью хозяина (D-UI-205): вклад набора и имя его
 * примера; показ ставится на путь места вклада в примере хозяина.
 */
export type PlugSample = {
  readonly plug: AnyPlugDef;
  readonly example: string;
};

/**
 * Уведомление по примеру (D-UI-183): `id` узла, данные примера по схеме и
 * цели нажатия, как их доставил бы уведомитель — действия с UC (имена в порядке
 * Def), переходы из `links` кода по `payload` примера (без `payload` —
 * пусто) и ссылки наружу по данным.
 */
export type NotificationPreview = {
  readonly notification: string;
  readonly data: unknown;
  readonly actions: readonly string[];
  readonly links: readonly AddressJson[];
  readonly outlinks: readonly NotificationOutlink[];
};

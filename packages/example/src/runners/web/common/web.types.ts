import type { WEB_REGIONS } from './web.const';

/** Область страницы примера: основная, соседняя или модальная. */
export type WebRegion = (typeof WEB_REGIONS)[number];

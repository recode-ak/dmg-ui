import { ExternalUrl } from 'dmg-ui';
import type { LinkModel } from './link-model.types';

/**
 * Модель ссылки на DOM-странице (D-UI-142, web — контракт представления):
 * `href` есть только у безопасного адреса `ExternalUrl`; небезопасный —
 * просто подпись текстом. Объект, а не класс: преобразование без состояния
 * (biome `noStaticOnlyClass`).
 */
export const LinkModels = {
  of(label: string, url: string): LinkModel {
    return ExternalUrl.isSafe(url) ? { label, href: url } : { label };
  },
} as const;

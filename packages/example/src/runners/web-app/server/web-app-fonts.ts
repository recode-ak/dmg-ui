import { resolve } from 'node:path';
import { WEB_PATHS } from '../../web/common/web.const';
import type { WebFont } from '../../web/server/web-server.types';
import { contentHash } from './page-files';

/** Onest (OFL 1.1, текст — рядом): латиница, кириллица, казахские буквы. */
const FILES = ['latin', 'cyrillic', 'cyrillic-ext'].map(
  (subset) => `onest-${subset}-wght-normal.woff2`,
);
const DIR = resolve(import.meta.dir, '../client/fonts');

/**
 * Файлы шрифта для отдачи; путь несёт хеш, `name` — как файл зовут стили.
 * Поставка пакета их не везёт: нет файла — нет и шрифта, страница читается
 * системным.
 */
export const webAppFonts = async (
  dir = DIR,
): Promise<(WebFont & { readonly name: string })[]> => {
  const found = await Promise.all(
    FILES.map(async (name) => {
      const file = Bun.file(resolve(dir, name));
      if (!(await file.exists())) return [];
      const bytes = await file.bytes();
      const path = `${WEB_PATHS.fonts}${contentHash(bytes)}-${name}`;
      return [{ name, path, bytes }];
    }),
  );
  return found.flat();
};

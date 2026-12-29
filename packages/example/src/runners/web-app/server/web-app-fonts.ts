import { resolve } from 'node:path';
import { WEB_PATHS } from '../../web/common/web.const';
import type { WebFont } from '../../web/server/web-server.types';

/** Onest (OFL 1.1, текст — рядом): латиница, кириллица, казахские буквы. */
const FILES = ['latin', 'cyrillic', 'cyrillic-ext'].map(
  (subset) => `onest-${subset}-wght-normal.woff2`,
);
const DIR = resolve(import.meta.dir, '../client/fonts');

/**
 * Файлы шрифта для отдачи. Поставка пакета их не везёт: нет файла — нет и
 * шрифта, страница читается системным.
 */
export const webAppFonts = async (dir = DIR): Promise<WebFont[]> => {
  const found = await Promise.all(
    FILES.map(async (name) => {
      const file = Bun.file(resolve(dir, name));
      if (!(await file.exists())) return [];
      return [{ path: `${WEB_PATHS.fonts}${name}`, bytes: await file.bytes() }];
    }),
  );
  return found.flat();
};

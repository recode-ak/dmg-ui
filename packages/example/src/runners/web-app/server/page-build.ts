import { mkdir, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import type { PageAssets } from './page-assets';
import type { PageFile } from './page-files';
import type { PageInstall } from './page-install';

// Готовая сборка страницы: один файл на версию кода. Берётся в проект вместе с
// сервером. Сборщиков не грузит: все импорты страницы здесь — только типы.

export type PageBuild = {
  readonly assets: PageAssets;
  readonly install?: PageInstall;
};

/** Тело файла: текст как есть, байты — base64. */
type StoredFile = { readonly headers: PageFile['headers'] } & (
  | { readonly text: string }
  | { readonly base64: string }
);

type Stored<T extends { readonly files: PageInstall['files'] }> = Omit<
  T,
  'files'
> & { readonly files: readonly (readonly [string, StoredFile])[] };

type StoredBuild = {
  readonly assets: Stored<PageAssets>;
  readonly install?: Stored<PageInstall>;
};

/** Версия идёт в имя файла. */
const VERSION = /^[\w.-]+$/;

const pathOf = (dir: string, version: string): string => {
  // Без проверки типа `undefined` прошло бы образец как слово.
  if (typeof version !== 'string' || !VERSION.test(version)) {
    throw new Error(
      `Версия сборки — буквы, цифры, «_», «.», «-», а не ${JSON.stringify(version)}`,
    );
  }
  return join(dir, `${version}.json`);
};

const sha256 = (text: string): string =>
  new Bun.CryptoHasher('sha256').update(text).digest('hex');

const packed = <T extends { readonly files: PageInstall['files'] }>({
  files,
  ...rest
}: T): Stored<T> => ({
  ...rest,
  files: [...files].map(([path, { body, headers }]) => [
    path,
    typeof body === 'string'
      ? { headers, text: body }
      : { headers, base64: Buffer.from(body).toString('base64') },
  ]),
});

const unpacked = <T extends { readonly files: Stored<PageInstall>['files'] }>({
  files,
  ...rest
}: T) => ({
  ...rest,
  files: new Map<string, PageFile>(
    files.map(([path, file]) => [
      path,
      {
        body:
          'text' in file
            ? file.text
            : new Uint8Array(Buffer.from(file.base64, 'base64')),
        headers: file.headers,
      },
    ]),
  ),
});

/** Коммит кода в каталоге запуска: `git rev-parse HEAD`; не вышло — бросок. */
export const codeVersion = async (): Promise<string> => {
  const git = Bun.spawn(['git', 'rev-parse', 'HEAD'], {
    stdout: 'pipe',
    stderr: 'ignore',
  });
  const [head, code] = await Promise.all([
    new Response(git.stdout).text(),
    git.exited,
  ]);
  if (code !== 0) {
    throw new Error(
      'codeVersion: git rev-parse HEAD не вышел — запускай из копии репозитория',
    );
  }
  return head.trim();
};

/**
 * Записать сборку версии: `<dir>/<версия>.json`, первая строка — SHA-256
 * остального. Атомарно: читатель видит прежний файл или новый целиком.
 * @see ./page-build.test.ts
 */
export const writePage = async (
  dir: string,
  version: string,
  { assets, install }: PageBuild,
): Promise<void> => {
  const path = pathOf(dir, version);
  const stored: StoredBuild = {
    assets: packed(assets),
    ...(install === undefined ? {} : { install: packed(install) }),
  };
  const body = JSON.stringify(stored);
  await mkdir(dir, { recursive: true });
  // Рядом, а не в `/tmp`: `rename` атомарен только внутри одного диска.
  const draft = join(dir, `.${version}.${crypto.randomUUID()}.tmp`);
  try {
    await Bun.write(draft, `${sha256(body)}\n${body}`);
    await rename(draft, path);
  } catch (error) {
    await rm(draft, { force: true });
    throw error;
  }
};

/**
 * Прочитать сборку версии. Нет файла или он испорчен — бросок с путём; сам не
 * собирает никогда.
 */
export const readPage = async (
  dir: string,
  version: string,
): Promise<PageBuild> => {
  const path = pathOf(dir, version);
  const file = Bun.file(path);
  if (!(await file.exists())) throw new Error(`Нет готовой сборки: ${path}`);
  const text = await file.text();
  const end = text.indexOf('\n');
  const body = text.slice(end + 1);
  if (end < 0 || sha256(body) !== text.slice(0, end)) {
    throw new Error(`Готовая сборка испорчена: ${path} — собери заново`);
  }
  // Хеш сошёлся: писал `writePage`, форму повторно не проверяем.
  const { assets, install } = JSON.parse(body) as StoredBuild;
  return {
    assets: unpacked(assets),
    ...(install === undefined ? {} : { install: unpacked(install) }),
  };
};

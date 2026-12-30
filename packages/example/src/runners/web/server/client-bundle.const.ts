import { resolve } from 'node:path';

/** Вход клиента примера: единственный файл, который сам запускает страницу. */
export const CLIENT_ENTRY = resolve(import.meta.dir, '../client/main');

/**
 * Каталоги, которых нет в сборке для браузера. Сегменты, а не полные пути:
 * метафайл дописывает `../` до корня репо. Каталога `web-ui/src/url/` здесь
 * нет намеренно: клиент разбирает адрес.
 */
export const FORBIDDEN_SEGMENTS: readonly string[] = [
  'dmg-core/src/app/',
  'dmg-core/src/arch/',
  'dmg-core/src/graph/',
  'dmg-core/src/cli',
  'dmg-core/src/gen',
  'dmg-core/src/testing/example/backend/',
  'dmg-core/src/testing/example/runners/',
  'core/src/server/',
  'core/src/graph/',
  'web-ui/src/server/',
  'web-ui/src/graph/',
  'packages/example/src/runners/web/server/',
  'packages/example/src/runners/web-app/server/',
];

/**
 * Строка-комментарий вывода. Сборщик пишет в ней путь модуля, а путь процесса
 * ядра — `….process.ts` — похож на обращение к `process.`.
 */
export const COMMENT_LINES = /^\s*\/\/ .*$/gm;

/** Слова среды сервера, которых нет в выводе для браузера. */
export const FORBIDDEN_WORDS: readonly RegExp[] = [
  /(?<![\p{L}\p{N}_$])Bun\./u,
  /(?<![\p{L}\p{N}_$])process\./u,
  /(?<![\p{L}\p{N}_$.])require\(/u,
];

/** Настройки сборки кусками: имена файлов сервер отдаёт по ним же. */
export const SPLIT_NAMING = {
  entry: '_app-[hash].js',
  chunk: '_c-[hash].js',
} as const;

/** React и Svelte без этого собрались бы в варианте разработки. */
export const SPLIT_DEFINE = { 'process.env.NODE_ENV': '"production"' };

/**
 * `react-dom` обращается к `process.emit`, только когда он есть: слово
 * `process.` прощается куску, в котором лежит сам `react-dom`, и только ему.
 */
export const PROCESS_PARDON = {
  input: 'node_modules/react-dom/',
  word: FORBIDDEN_WORDS[1],
};

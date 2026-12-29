// Подмена node:fs для проверок дерева — её ставит slow-read.preload.ts; сама не запускается.
// READ_MS — задержка на первое чтение каждого файла в процессе (холодный кеш страниц); READ_EVERY=1 — на каждое.
import { readFileSync as read } from 'node:fs';

export * from 'node:fs';

const delay = Number(process.env.READ_MS ?? 0);
const every = process.env.READ_EVERY === '1';
const seen = new Set<string>();
let files = 0;
let ms = 0;
export const readFileSync = ((path: string, ...rest: [BufferEncoding]) => {
  const started = performance.now();
  if (delay > 0 && (every || !seen.has(path))) Bun.sleepSync(delay);
  const text = read(path, ...rest);
  ms += performance.now() - started;
  files += 1;
  seen.add(path);
  return text;
}) as typeof read;
export const report = () =>
  console.log(
    `чтений ${files}, разных файлов ${seen.size}, на чтение ${ms.toFixed(0)} мс`,
  );

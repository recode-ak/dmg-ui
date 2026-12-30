import { lstat, readFile, rm, writeFile } from 'node:fs/promises';

/** Права секретного файла каталога данных: читает и пишет только владелец. */
const MODE = 0o600;

/**
 * Текст секрета примера из файла каталога данных. Принимается только обычный
 * файл, свой и закрытый для группы и прочих: иначе в каталоге с открытыми
 * правами чужой подложил бы известное значение. Нет файла или он не принят —
 * `undefined`.
 */
export const readPrivate = async (
  file: string,
  uid: number | undefined,
): Promise<string | undefined> => {
  try {
    const stat = await lstat(file);
    if (!stat.isFile() || (stat.mode & 0o077) !== 0) return undefined;
    if (uid !== undefined && stat.uid !== uid) return undefined;
    return await readFile(file, 'utf8');
  } catch {
    return undefined;
  }
};

/** Запись с правами `0600` с первой секунды: старый файл удаляется, новый создаётся только если его нет. */
export const writePrivate = async (
  file: string,
  text: string,
): Promise<void> => {
  await rm(file, { force: true });
  await writeFile(file, text, { mode: MODE, flag: 'wx' });
};

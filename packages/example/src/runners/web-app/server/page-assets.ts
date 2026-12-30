import { SvelteBuild } from './svelte-build';

// Сборка клиента страницы: берётся в проект файлом вместе с `svelte-build.ts`.

/** Что сервер отдаёт странице. */
export type PageAssets = {
  /** Входной кусок — `/_app.js`. */
  readonly code: string;
  /** Куски модулей: путь отдачи → текст. */
  readonly chunks: ReadonlyMap<string, string>;
  /** Один файл стилей — `/_app.css`. */
  readonly styles: string;
};

export type PageAssetsSpec = {
  /** Вход клиента. */
  readonly entry: string;
  /** Свои листы стилей: между стилями деталей пакета и компонентов. */
  readonly sheets: readonly string[];
};

const ENTRY_NAME = '_app.js';

/** Сборка в памяти, один раз при старте; сбой или серверный импорт — бросок. */
export const pageAssets = async ({
  entry,
  sheets,
}: PageAssetsSpec): Promise<PageAssets> => {
  const svelte = new SvelteBuild();
  const built = await Bun.build({
    entrypoints: [entry],
    target: 'browser',
    conditions: ['browser'],
    splitting: true,
    minify: true,
    metafile: true,
    define: { 'process.env.NODE_ENV': '"production"' },
    naming: { entry: ENTRY_NAME, chunk: '_chunk-[hash].js' },
    plugins: [svelte.plugin()],
  });
  // Под `target: 'browser'` `node:fs` молча становится пустым объектом:
  // в тексте сборки его нет, виден он только в метафайле.
  const foreign = Object.values(built.metafile?.inputs ?? {})
    .flatMap((input) => input.imports.map((item) => item.path))
    .filter((path) => /^(node|bun):/.test(path));
  if (foreign.length > 0) {
    throw new Error(`Серверный импорт в клиенте: ${foreign.join(', ')}`);
  }
  let code = '';
  const chunks = new Map<string, string>();
  for (const output of built.outputs) {
    const name = output.path.slice(output.path.lastIndexOf('/') + 1);
    if (name === ENTRY_NAME) code = await output.text();
    else chunks.set(`/${name}`, await output.text());
  }
  const texts = await Promise.all(
    [
      Bun.fileURLToPath(import.meta.resolve('dmg-ui/web-ui/parts.css')),
      ...sheets,
    ].map((path) => Bun.file(path).text()),
  );
  return { code, chunks, styles: [...texts, svelte.styles()].join('\n') };
};

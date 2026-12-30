import {
  CLIENT_ENTRY,
  COMMENT_LINES,
  FORBIDDEN_SEGMENTS,
  FORBIDDEN_WORDS,
  PROCESS_PARDON,
  SPLIT_DEFINE,
  SPLIT_NAMING,
} from './client-bundle.const';
import type {
  ClientBundleResult,
  ClientBundleSpec,
  ClientChunk,
} from './client-bundle.types';

/**
 * Сборка клиента под браузер и проверка её запретных входов. Проверка — по
 * метафайлу, а не по тексту вывода: `import 'node:fs'` под `target: 'browser'`
 * собирается и заменяется пустым объектом, строки `node:` в выводе нет, он
 * виден только в `imports`; `bun:` роняет сборку. Вход строится один раз при
 * старте сервера, в памяти; пересборки по запросу нет.
 */
export class ClientBundle {
  protected constructor(protected readonly spec: ClientBundleSpec) {}

  /** Собирает клиент (или вход из `spec`); сбой сборки — бросок. */
  static build(
    spec: ClientBundleSpec = { entry: CLIENT_ENTRY },
  ): Promise<ClientBundleResult> {
    return new ClientBundle(spec).run();
  }

  protected async run(): Promise<ClientBundleResult> {
    const { spec } = this;
    const built = await Bun.build({
      entrypoints: [spec.entry],
      target: 'browser',
      metafile: true,
      minify: spec.split !== undefined,
      ...(spec.files === undefined ? {} : { files: spec.files }),
      ...(spec.split === undefined
        ? {}
        : {
            splitting: true,
            naming: SPLIT_NAMING,
            conditions: ['browser'],
            define: SPLIT_DEFINE,
            plugins: spec.split.plugins ?? [],
          }),
    });
    const inputs = built.metafile?.inputs ?? {};
    const imports = new Set<string>();
    for (const input of Object.values(inputs)) {
      for (const item of input.imports) imports.add(item.path);
    }
    const chunks =
      spec.split === undefined ? undefined : await ClientBundle.chunks(built);
    const [output] = built.outputs;
    const code =
      chunks?.[0]?.code ?? (output === undefined ? '' : await output.text());
    return {
      code,
      inputs: Object.keys(inputs),
      imports: [...imports],
      outputs: built.outputs.length,
      ...(chunks === undefined ? {} : { chunks }),
    };
  }

  /** Выходы с тем, что о них знает метафайл; входной кусок — первым. */
  private static async chunks(
    built: Bun.BuildOutput,
  ): Promise<readonly ClientChunk[]> {
    const described = new Map(
      Object.entries(built.metafile?.outputs ?? {}).map(([path, output]) => [
        ClientBundle.name(path),
        output,
      ]),
    );
    // Имя входа несёт хеш — узнаётся он по роду выхода и ставится первым.
    const outputs = built.outputs.toSorted(
      (a, b) =>
        Number(b.kind === 'entry-point') - Number(a.kind === 'entry-point'),
    );
    return Promise.all(
      outputs.map(async (output): Promise<ClientChunk> => {
        const path = ClientBundle.name(output.path);
        const meta = described.get(path);
        return {
          path,
          code: await output.text(),
          ...(meta?.entryPoint === undefined
            ? {}
            : { entryPoint: meta.entryPoint }),
          inputs: Object.keys(meta?.inputs ?? {}),
        };
      }),
    );
  }

  private static name(path: string): string {
    return path.slice(path.lastIndexOf('/') + 1);
  }

  /** Нарушения сборки для браузера: пустой список — чисто. Каждое называет, что нашлось. */
  static violations(
    bundle: Pick<ClientBundleResult, 'inputs' | 'imports' | 'code' | 'chunks'>,
  ): string[] {
    const found: string[] = [];
    for (const path of bundle.imports) {
      if (/^(node|bun):/.test(path)) found.push(`импорт «${path}» в сборке`);
    }
    for (const input of bundle.inputs) {
      const segment = FORBIDDEN_SEGMENTS.find((part) => input.includes(part));
      if (segment !== undefined) {
        found.push(`вход «${input}»: каталог «${segment}» не для браузера`);
      }
    }
    if (bundle.chunks === undefined) {
      return [...found, ...ClientBundle.words(bundle.code, 'в выводе')];
    }
    for (const chunk of bundle.chunks) {
      const pardon = chunk.inputs.some((input) =>
        input.includes(PROCESS_PARDON.input),
      );
      found.push(
        ...ClientBundle.words(
          chunk.code,
          `в куске ${chunk.path}`,
          pardon ? PROCESS_PARDON.word : undefined,
        ),
      );
    }
    return found;
  }

  private static words(
    text: string,
    where: string,
    pardoned?: RegExp,
  ): string[] {
    const code = text.replace(COMMENT_LINES, '');
    return FORBIDDEN_WORDS.filter(
      (word) => word !== pardoned && word.test(code),
    ).map((word) => `${where} слово среды ${word.source}`);
  }
}

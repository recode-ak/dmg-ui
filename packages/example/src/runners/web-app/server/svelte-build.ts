import { compile } from 'svelte/compiler';

/** `.svelte` → модуль для `Bun.build`; CSS компонентов копится для `/_app.css`. */
export class SvelteBuild {
  private readonly css = new Map<string, string>();

  compile(source: string, filename: string): string {
    const { js, css } = compile(source, {
      filename,
      generate: 'client',
      css: 'external',
      runes: true,
    });
    if (css !== null) this.css.set(filename, css.code);
    return js.code;
  }

  /** Стили всех собранных компонентов, в порядке имён файлов. */
  styles(): string {
    return [...this.css.keys()]
      .toSorted()
      .map((file) => this.css.get(file))
      .join('\n');
  }

  plugin(): Bun.BunPlugin {
    return {
      name: 'svelte',
      setup: (builder) => {
        builder.onLoad({ filter: /\.svelte$/ }, async ({ path }) => ({
          contents: this.compile(await Bun.file(path).text(), path),
          loader: 'js',
        }));
      },
    };
  }
}

// SPOIL=pair bun test --preload ./work/works/2026-12-29-load-tests/probes/spoil.preload.ts packages/core/src/text/marked-text.test.ts -t нагрузка
// Вносит порчу из spoil.const.ts при загрузке модуля: рабочее дерево не меняется. Без SPOIL — код как есть.
// OLD=1 — тесты разбора до правки (20315fb3): порог по настенным часам.

import { readFileSync } from 'node:fs';
import { plugin } from 'bun';
import { SPOILS } from './spoil.const';

const name = process.env.SPOIL ?? '';
const spoil = name === '' ? [] : SPOILS[name];
if (spoil === undefined) {
  throw new Error(`нет порчи «${name}»: ${Object.keys(SPOILS)}`);
}
plugin({
  name: 'spoil',
  setup(build) {
    for (const [file, from, to] of spoil) {
      const filter = new RegExp(`src/text/${file.replaceAll('.', '\\.')}$`);
      build.onLoad({ filter }, ({ path }) => {
        const text = readFileSync(path, 'utf8');
        if (text.split(from).length !== 2) {
          throw new Error(`${name}: образец в ${file} не один`);
        }
        return { contents: text.replace(from, () => to), loader: 'ts' };
      });
    }
    if (process.env.OLD !== '1') return;
    build.onLoad(
      { filter: /src\/text\/marked-text(\.typed|\.link)?\.test\.ts$/ },
      ({ path }) => {
        const file = path.slice(path.indexOf('packages/'));
        const { stdout } = Bun.spawnSync(['git', 'show', `20315fb3:${file}`], {
          stdin: 'ignore',
        });
        return { contents: stdout.toString(), loader: 'ts' };
      },
    );
  },
});

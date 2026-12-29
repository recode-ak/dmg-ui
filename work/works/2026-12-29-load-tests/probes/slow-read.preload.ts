// READ_MS=4 bun test --preload ./work/works/2026-12-29-load-tests/probes/slow-read.preload.ts checks/bot-token-scanner.test.ts
// Медленный диск по заказу: у модулей checks/ `node:fs` заменён на slow-fs.ts. Рабочее дерево не меняется.
import { afterAll } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { plugin } from 'bun';
import { report } from './slow-fs';

const slow = join(import.meta.dir, 'slow-fs.ts');
plugin({
  name: 'slow-read',
  setup(build) {
    build.onLoad({ filter: /\/checks\/[^/]+\.ts$/ }, ({ path }) => ({
      contents: readFileSync(path, 'utf8').replace(
        /^(import [^;]*? from) 'node:fs';$/m,
        `$1 '${slow}';`,
      ),
      loader: 'ts',
    }));
  },
});
afterAll(report);

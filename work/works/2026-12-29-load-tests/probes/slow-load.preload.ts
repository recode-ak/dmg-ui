// LOAD_MS=100 bun test --preload ./work/works/2026-12-29-load-tests/probes/slow-load.preload.ts packages/example/src/runners/dialog/example-dialog-views.test.ts
// Медленная загрузка модулей по заказу: каждый модуль packages/ читается дольше на LOAD_MS. Коды экранов
// грузятся динамическим import() внутри теста — задержка попадает в его предел. Рабочее дерево не меняется.
import { afterAll } from 'bun:test';
import { readFileSync } from 'node:fs';
import { plugin } from 'bun';

const delay = Number(process.env.LOAD_MS ?? 0);
let loaded = 0;
plugin({
  name: 'slow-load',
  setup(build) {
    build.onLoad({ filter: /\/packages\/.*\.ts$/ }, ({ path }) => {
      loaded += 1;
      Bun.sleepSync(delay);
      return { contents: readFileSync(path, 'utf8'), loader: 'ts' };
    });
  },
});
let atStart = 0;
queueMicrotask(() => {
  atStart = loaded;
});
afterAll(() =>
  console.log(
    `модулей packages/ загружено: ${loaded}, до тестов preload — ${atStart}`,
  ),
);

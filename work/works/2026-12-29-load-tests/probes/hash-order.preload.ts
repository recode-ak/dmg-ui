// LATE=1 OLD=1 bun test --preload ./work/works/2026-12-29-load-tests/probes/hash-order.preload.ts packages/tg-bot/testing/telegram-community-story.test.ts -t 'exclude одной группы'
// DEBT-UI-83: `Sha256.hex` считается в пуле потоков, порядок завершения случаен. LATE — номера вызовов (с 1),
// чьё завершение придержано на 50 мс: 1 — ban участника B раньше A; 1,2 — первым идёт ban группы 2.
// OLD=1 — тест до правки caf672d7. Рабочее дерево не меняется.

import { readFileSync } from 'node:fs';
import { plugin } from 'bun';

const late = JSON.stringify(
  (process.env.LATE ?? '').split(',').filter(Boolean).map(Number),
);
const TEST = 'packages/tg-bot/testing/telegram-community-story.test.ts';
plugin({
  name: 'hash-order',
  setup(build) {
    build.onLoad(
      { filter: /chat-ui\/src\/conversation\/sha256\.ts$/ },
      ({ path }) => {
        const text = readFileSync(path, 'utf8');
        const from = /static async hex\(([^)]*)\): Promise<string> \{/;
        if (!from.test(text)) throw new Error('образец hex не найден');
        return {
          contents: `let calls = 0;\n${text.replace(from, (all) => `${all}\n    if (${late}.includes(++calls)) await Bun.sleep(50);`)}`,
          loader: 'ts',
        };
      },
    );
    if (process.env.OLD !== '1') return;
    build.onLoad({ filter: /telegram-community-story\.test\.ts$/ }, () => ({
      contents: Bun.spawnSync(['git', 'show', `caf672d7^:${TEST}`], {
        stdin: 'ignore',
      }).stdout.toString(),
      loader: 'ts',
    }));
  },
});

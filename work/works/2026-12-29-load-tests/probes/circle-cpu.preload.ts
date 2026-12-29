// flock "$HEAVY_RUN_LOCK" sh work/works/2026-12-29-load-tests/probes/circle-cpu.sh
// Печатает процессорное время потока, которое сверяет «круг на случайных текстах». Рабочее дерево не меняется.

import { readFileSync } from 'node:fs';
import { plugin } from 'bun';

plugin({
  name: 'circle-cpu',
  setup(build) {
    build.onLoad({ filter: /marked-text\.link\.test\.ts$/ }, ({ path }) => {
      const text = readFileSync(path, 'utf8');
      const from = 'if (rounds <= 5000) expect(';
      if (text.split(from).length !== 2) throw new Error('образец не один');
      return {
        contents: text.replace(
          from,
          () =>
            `console.log('CPU потока, мс:', Math.round((user + system) / 1000));\n      ${from}`,
        ),
        loader: 'ts',
      };
    });
  },
});

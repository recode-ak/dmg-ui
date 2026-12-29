// LATE=1 bun test --preload ./work/works/2026-12-29-load-tests/probes/hash-order.preload.ts --preload ./work/works/2026-12-29-load-tests/probes/exclude-approve.preload.ts packages/tg-bot/testing/telegram-community-story.test.ts -t 'проба порядка'
// DISC-UI-107: два события по одному человеку в одном сообществе — «исключить», потом «принять» (и наоборот) —
// и что уходит в порт Bot API. LATE (hash-order.preload.ts) придерживает `Sha256.hex` первого события,
// SLOW_UC=1 — query UC первой реакции; без них — как есть. При LATE счётчик хеша один на процесс: пары гнать
// по одной — `-t 'исключить → принять'`, затем `-t 'принять → исключить'`. Дописывает тесты к сторис сообщества при загрузке:
// рабочее дерево не меняется.

import { readFileSync } from 'node:fs';
import { plugin } from 'bun';

const PROBE = `
describe('проба порядка', () => {
  test.each([
    ['исключить → принять', TaskEvents.assigned, TaskEvents.completed],
    ['принять → исключить', TaskEvents.completed, TaskEvents.assigned],
  ])('%s', async (name, first, second) => {
    const { api, bus, dispatch, telegram, updates } = world();
    await telegram.receive(updates.joinRequest(GROUP1, MEMBER_A));
    if (process.env.SLOW_UC === '1') {
      const origin = dispatch.dispatch.bind(dispatch);
      let queries = 0;
      dispatch.dispatch = async (request) => {
        if (request.uc.name === GetTaskUcDef.name && ++queries === 1) await Bun.sleep(50);
        return origin(request);
      };
    }
    bus.publish(envelope(first, 'e-1', TASK1));
    bus.publish(envelope(second, 'e-2', TASK1));
    await bus.delivered();
    console.log('события', name, '| порт:', api.journal.map((call) => call.method).join(', '));
  });
});
`;

plugin({
  name: 'exclude-approve',
  setup(build) {
    build.onLoad(
      { filter: /telegram-community-story\.test\.ts$/ },
      ({ path }) => ({
        contents: readFileSync(path, 'utf8') + PROBE,
        loader: 'ts',
      }),
    );
  },
});

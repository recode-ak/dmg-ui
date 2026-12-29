// MODE=slow OLD=1 bun test --preload ./work/works/2026-12-29-load-tests/probes/chat.preload.ts packages/chat-ui/src/conversation/conversations.test.ts -t 'сверх предела занятую'
// MODE: slow — каждая доставка медленнее на 250 мс (занятая машина); busy — порча: занятую беседу выгружают, доставка ждёт её;
// wait — порча: доставка ждёт очереди всех бесед;
// queue — порча: операции одного сообщества без очереди (тест — telegram-community-story.test.ts -t 'exclude одной группы').
// OLD=1 — conversations.test.ts до правки (20315fb3). Рабочее дерево не меняется.

import { readFileSync } from 'node:fs';
import { plugin } from 'bun';

const EDITS: Record<string, [RegExp, string, string]> = {
  slow: [
    /conversation\/conversations\.ts$/,
    '      const peer = await this.spec.peers(notification.recipient);',
    '      await Bun.sleep(250);\n      const peer = await this.spec.peers(notification.recipient);',
  ],
  busy: [/conversation\/conversations\.ts$/, ' && !this.lines.busy(peer)', ''],
  wait: [
    /conversation\/conversations\.ts$/,
    '      await this.unload(peer);',
    '      await Promise.all([...this.hosted.keys()].filter((one) => one !== peer).map((one) => this.lines.run(one, async () => {})));\n      await this.unload(peer);',
  ],
  queue: [
    /community\/community-reactions\.ts$/,
    'await this.lines.run(key, async () => {',
    'await (async (_: string, run: () => Promise<void>) => run())(key, async () => {',
  ],
};
const edit = EDITS[process.env.MODE ?? ''];
const TEST = 'packages/chat-ui/src/conversation/conversations.test.ts';
plugin({
  name: 'chat',
  setup(build) {
    if (edit !== undefined) {
      const [filter, from, to] = edit;
      build.onLoad({ filter }, ({ path }) => {
        const text = readFileSync(path, 'utf8');
        if (text.split(from).length !== 2)
          throw new Error(`образец не один: ${from}`);
        return { contents: text.replace(from, () => to), loader: 'ts' };
      });
    }
    if (process.env.OLD !== '1') return;
    build.onLoad({ filter: /conversations\.test\.ts$/ }, () => ({
      contents: Bun.spawnSync(['git', 'show', `20315fb3:${TEST}`], {
        stdin: 'ignore',
      }).stdout.toString(),
      loader: 'ts',
    }));
  },
});

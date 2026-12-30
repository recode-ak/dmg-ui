import { describe, expect, it } from 'bun:test';
import type { RegionBar } from 'dmg-ui/web-ui';
import { followSection } from './section-follow';

const bar = (region: RegionBar['region'], href: string, open = true) =>
  ({ region, href, open, closable: region !== 'main' }) as RegionBar;

/** Нажатие по пункту меню при таких областях; что каркас получил по порядку. */
const pressed = async (...bars: RegionBar[]): Promise<string[]> => {
  const calls: string[] = [];
  await followSection(
    {
      bars: () => bars,
      close: (region) => {
        calls.push(`close ${region}`);
      },
      follow: async (href) => {
        calls.push(`follow ${href}`);
      },
    },
    '/assigned',
  );
  return calls;
};

describe('followSection — пункт меню', () => {
  it('раздел открыт рядом — переход и следом соседняя закрывается', async () => {
    const calls = await pressed(bar('main', '/'), bar('side', '/assigned'));

    expect(calls).toEqual(['follow /assigned', 'close side']);
  });

  it('рядом другое, ничего или уже закрыто — только переход', async () => {
    for (const side of [
      bar('side', '/task?taskId=1'),
      bar('side', '/assigned', false),
    ]) {
      expect(await pressed(bar('main', '/assigned'), side)).toEqual([
        'follow /assigned',
      ]);
    }
  });
});

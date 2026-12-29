import { describe, expect, it } from 'bun:test';
import { resolve } from 'node:path';
import { svelteRender } from '../server/svelte-render.fixture';
import type { RegionPlace } from './region-place';
import type { PageNotice, RegionBar } from './web-app-shell';

const view = await svelteRender(resolve(import.meta.dir, 'Shell.svelte'));

const markup = (
  place: RegionPlace,
  notice: Partial<PageNotice> = {},
): string => {
  const bar: RegionBar = {
    region: 'main',
    open: true,
    closable: false,
    front: true,
    place,
    first: false,
    href: '/',
  };
  return view
    .render({
      shell: {
        bars: () => [bar],
        viewer: () => ({ roles: [] }),
        notice: () => ({ link: 'online', outdated: false, ...notice }),
      },
      passports: [],
    })
    .replace(/<!--.*?-->/g, '')
    .replace(/\s+/g, ' ');
};

const buttons = (html: string, label: string): string[] =>
  html.match(new RegExp(`<button[^>]*> ?${label} ?</button>`, 'g')) ?? [];

describe('Shell — слова каркаса на месте области', () => {
  it('«Сейчас недоступно» — с «Повторить»; без связи не нажать', () => {
    const online = markup({ kind: 'failed' });

    expect(online).toContain('Сейчас недоступно');
    expect(buttons(online, 'Повторить')).toHaveLength(1);
    expect(buttons(online, 'Повторить')[0]).toContain('aria-disabled="false"');
    expect(
      buttons(markup({ kind: 'failed' }, { link: 'offline' }), 'Повторить')[0],
    ).toContain('aria-disabled="true"');
  });

  it('«Войди, чтобы открыть» — с «Войти» на месте области', () => {
    const html = markup({ kind: 'signIn' });

    expect(buttons(html, 'Войти').join()).toContain('class="dmg-go"');
  });

  it('«Вход закончился» — полоса с «Войти»', () => {
    const html = markup({ kind: 'shown' }, { link: 'signed-out' });

    expect(buttons(html, 'Войти').join()).toContain('class="dmg-alt"');
  });
});

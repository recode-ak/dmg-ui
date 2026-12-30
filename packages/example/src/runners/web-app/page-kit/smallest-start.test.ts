import { describe, expect, it } from 'bun:test';
import { startClient } from '../smallest/start-client';
import type { PageEnv } from './page-start';

// Наименьший клиент без пропуска: дальше каркаса дело не доходит.

type Node = { tag: string; textContent: string; onclick?: () => void };

describe('smallest — пропуск не выдан', () => {
  it('403 на /_guest — слова и «Повторить», соединения нет', async () => {
    const seen: string[] = [];
    let drawn: Node[] = [];
    const env: PageEnv = {
      browser: {
        addEventListener: () => {},
        fetch: async (path: string, init: RequestInit) => {
          seen.push(`${init.method} ${path}`);
          return new Response(null, { status: 403 });
        },
      } as unknown as Window,
      root: {
        ownerDocument: {
          createElement: (tag: string) => ({ tag, textContent: '' }),
        },
        replaceChildren: (...nodes: Node[]) => {
          drawn = nodes;
        },
      } as unknown as HTMLElement,
      origin: 'http://example.test',
      connect: () => {
        seen.push('socket');
        throw new Error('сокета быть не должно');
      },
      reload: () => seen.push('reload'),
      log: () => {},
    };

    await startClient(env);

    expect(drawn.map(({ tag, textContent }) => [tag, textContent])).toEqual([
      ['h1', 'Сейчас недоступно'],
      ['p', 'Попробуй позже'],
      ['button', 'Повторить'],
    ]);
    drawn[2]?.onclick?.();
    expect(seen).toEqual(['POST /_guest', 'reload']);
  });
});

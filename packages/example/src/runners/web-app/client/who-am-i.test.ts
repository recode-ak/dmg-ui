import { describe, expect, test } from 'bun:test';
import { ManualPageClock } from 'dmg-ui/web-ui/testing';
import { takeGuestPass, WHO_TIMEOUT_MS, whoAmI } from './who-am-i';

// Вопрос «кто я» до соединения: ответ, «не дошло» и «дошло не то».

const ask = (
  fetch: (url: string) => Promise<Response>,
  clock = new ManualPageClock(),
) => whoAmI({ fetch, clock });

describe('whoAmI', () => {
  test('ответ сервера — answer; спрашивает /_me', async () => {
    const asked: string[] = [];

    const outcome = await ask(async (url) => {
      asked.push(url);
      return Response.json({ who: 'guest', uuid: 'g-1', release: 'abc' });
    });

    expect(outcome).toEqual({
      kind: 'answer',
      who: 'guest',
      uuid: 'g-1',
      release: 'abc',
    });
    expect(asked).toEqual(['/_me']);
  });

  test('запрос не дошёл — unreachable', async () => {
    const outcome = await ask(async () => {
      throw new TypeError('Failed to fetch');
    });

    expect(outcome).toEqual({ kind: 'unreachable' });
  });

  test('ответа нет дольше срока — unreachable', async () => {
    const clock = new ManualPageClock();

    const pending = ask(() => new Promise(() => {}), clock);
    clock.advance(WHO_TIMEOUT_MS);

    expect(await pending).toEqual({ kind: 'unreachable' });
  });

  test.each([
    ['5xx', () => new Response('{}', { status: 503 })],
    ['не JSON', () => new Response('<html>')],
    ['без известного поля', () => Response.json({ who: 'none' })],
    ['чужое значение', () => Response.json({ who: 'admin', release: 'a' })],
  ])('%s — broken', async (_name, response) => {
    const outcome = await ask(async () => response());

    expect(outcome).toEqual({ kind: 'broken' });
  });
});

describe('takeGuestPass', () => {
  const take = (
    fetch: (url: string, init: RequestInit) => Promise<Response>,
    clock = new ManualPageClock(),
  ) => takeGuestPass({ fetch, clock });

  test('пропуск выдан; спрашивает POST /_guest', async () => {
    const asked: unknown[] = [];

    await take(async (url, init) => {
      asked.push([url, init.method]);
      return new Response(null, { status: 204 });
    });

    expect(asked).toEqual([['/_guest', 'POST']]);
  });

  test('отказ сервера — бросок', async () => {
    const taking = take(async () => new Response(null, { status: 403 }));

    await expect(taking).rejects.toThrow('пропуск гостя не выдан');
  });

  test('ответа нет дольше срока — бросок', async () => {
    const clock = new ManualPageClock();

    // Не `rejects`: Bun ждёт его на месте и до стрелки часов не дойдёт.
    const taking = take(() => new Promise(() => {}), clock).catch(
      (error: Error) => error.message,
    );
    expect(clock.pending()).toEqual([WHO_TIMEOUT_MS]);
    clock.advance(WHO_TIMEOUT_MS);

    expect(await taking).toBe('пропуск гостя не выдан');
  });
});

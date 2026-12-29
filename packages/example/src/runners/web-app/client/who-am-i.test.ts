import { describe, expect, test } from 'bun:test';
import { ManualPageClock } from 'dmg-ui/web-ui/testing';
import { WHO_TIMEOUT_MS, whoAmI } from './who-am-i';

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

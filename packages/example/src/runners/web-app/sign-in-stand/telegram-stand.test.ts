import { afterEach, describe, expect, test } from 'bun:test';
import { startStand } from './telegram-stand';
import { STAND_CLIENT, standTokens } from './telegram-stand.fixture.test';

const stands: { stop(): unknown }[] = [];
const start = async () => {
  const stand = await startStand(STAND_CLIENT);
  stands.push(stand);
  return stand;
};

afterEach(async () => {
  for (const stand of stands.splice(0)) await stand.stop();
});

describe('startStand()', () => {
  test('слушает только петлю', async () => {
    const stand = await start();

    expect(new URL(stand.origin).hostname).toBe('127.0.0.1');
  });

  test('код годен один раз и только со своим verifier и секретом', async () => {
    const stand = await start();
    const { code, verifier } = await standTokens(stand).code();
    const exchange = standTokens(stand).exchange;

    expect((await exchange(code, verifier, 'other')).status).toBe(401);
    expect(await (await exchange(code, verifier)).json()).toHaveProperty(
      'id_token',
    );
    // Как настоящий: отказ обмена приходит со статусом 200, только в теле.
    const again = await exchange(code, verifier);
    expect(again.status).toBe(200);
    expect(await again.json()).toStrictEqual({ error: 'invalid_grant' });
    const next = await standTokens(stand).code();
    expect(await (await exchange(next.code, 'other')).json()).toStrictEqual({
      error: 'invalid_grant',
    });
  });

  test('токен как настоящий: живёт 30 секунд, id строкой', async () => {
    const stand = await start();
    const [, body] = (await standTokens(stand).token()).split('.');
    const claims = JSON.parse(
      Buffer.from(body ?? '', 'base64url').toString(),
    ) as Record<string, unknown>;

    expect(claims.id).toBe('987654321');
    expect(Number(claims.exp) - Number(claims.iat)).toBe(30);
    expect(claims.family_name).toBe('');
  });

  test('down отвечает 502, silent не отвечает до остановки', async () => {
    const stand = await start();
    const { code, verifier } = await standTokens(stand).code();

    stand.mode = 'down';
    expect((await standTokens(stand).exchange(code, verifier)).status).toBe(
      502,
    );
    stand.mode = 'silent';
    const hung = standTokens(stand)
      .exchange(code, verifier, undefined, AbortSignal.timeout(100))
      .then(
        () => 'ответил',
        () => 'молчит',
      );
    expect(await hung).toBe('молчит');
  });
});

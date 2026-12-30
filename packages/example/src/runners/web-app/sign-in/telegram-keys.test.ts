import { afterEach, describe, expect, test } from 'bun:test';
import { PERSON, startStand } from '../sign-in-stand/telegram-stand';
import {
  STAND_CLIENT,
  standTokens,
} from '../sign-in-stand/telegram-stand.fixture.test';
import { TELEGRAM_ORIGIN, TelegramKeys } from './telegram-keys';

const stops: (() => unknown)[] = [];
afterEach(async () => {
  for (const stop of stops.splice(0)) await stop();
});

const start = async (now?: () => number) => {
  const stand = await startStand(STAND_CLIENT);
  stops.push(stand.stop);
  const keys = new TelegramKeys(stand.origin, now);
  const { token } = standTokens(stand);
  const verify = (jwt: string, signal = AbortSignal.timeout(2000)) =>
    keys.verify(jwt, { clientId: STAND_CLIENT.id, nonce: 'n' }, signal);
  return { stand, keys, token, verify };
};

const unknownKid = (jwt: string) => {
  const [, body, sign] = jwt.split('.');
  const head = Buffer.from('{"alg":"RS256","kid":"nobody"}');
  return `${head.toString('base64url')}.${body}.${sign}`;
};

const PASSED = {
  ok: true,
  person: { id: PERSON.id, name: PERSON.name, username: PERSON.nick },
} as const;

describe('TelegramKeys.verify()', () => {
  test('адрес настоящего Telegram — константа', () => {
    expect(TELEGRAM_ORIGIN).toBe('https://oauth.telegram.org');
  });

  test('годный токен проходит: RS256, ES256, id строкой и числом', async () => {
    const s = await start();

    for (const mode of ['good', 'es256', 'id-number'] as const) {
      s.stand.mode = mode;
      expect(await s.verify(await s.token())).toStrictEqual(PASSED);
    }
    expect(s.stand.keyCalls).toBe(1);
  });

  test('каждая порча — свой отказ', async () => {
    const s = await start();

    for (const [mode, step] of [
      ['bad-nonce', 'nonce'],
      ['no-nonce', 'nonce'],
      ['bad-iss', 'iss'],
      ['bad-aud', 'aud'],
      ['expired', 'exp'],
      ['bad-signature', 'signature'],
      ['alg-none', 'alg'],
      ['no-id', 'no-id'],
    ] as const) {
      s.stand.mode = mode;
      expect(await s.verify(await s.token())).toStrictEqual({
        ok: false,
        why: 'ours',
        step,
      });
    }
  });

  test('смена ключа — одно перечитывание, и вход проходит', async () => {
    const s = await start();
    await s.verify(await s.token());

    s.stand.mode = 'new-key';
    const jwt = await s.token();

    expect(await s.verify(jwt)).toStrictEqual(PASSED);
    expect(s.stand.keyCalls).toBe(2);
  });

  test('незнакомый kid — не больше одного запроса на проверку', async () => {
    const s = await start();
    const jwt = unknownKid(await s.token());
    const refusal = { ok: false, why: 'ours', step: 'no-key' } as const;

    expect(await s.verify(jwt)).toStrictEqual(refusal);
    expect(s.stand.keyCalls).toBe(1);
    expect(await s.verify(jwt)).toStrictEqual(refusal);
    expect(s.stand.keyCalls).toBe(2);
  });

  test('два входа разом — один запрос ключей', async () => {
    const s = await start();
    const [first, second] = [await s.token(), await s.token()];

    expect(
      await Promise.all([s.verify(first), s.verify(second)]),
    ).toStrictEqual([PASSED, PASSED]);
    expect(s.stand.keyCalls).toBe(1);
  });

  test('ключи в памяти сутки, после — заново', async () => {
    const clock = { ms: Date.now() };
    const s = await start(() => clock.ms);
    const jwt = await s.token();
    await s.verify(jwt);

    clock.ms += 24 * 60 * 60 * 1000 - 1;
    await s.verify(jwt);
    expect(s.stand.keyCalls).toBe(1);
    clock.ms += 1;
    await s.verify(jwt);
    expect(s.stand.keyCalls).toBe(2);
  });

  const broken = (answer: () => Response | Promise<Response>) => {
    const seen = { calls: 0 };
    const server = Bun.serve({
      hostname: '127.0.0.1',
      port: 0,
      fetch: () => {
        seen.calls += 1;
        return answer();
      },
    });
    stops.push(() => server.stop(true));
    const keys = new TelegramKeys(`http://127.0.0.1:${server.port}`);
    const verify = (jwt: string, ms = 2000) =>
      keys.verify(
        jwt,
        { clientId: STAND_CLIENT.id, nonce: 'n' },
        AbortSignal.timeout(ms),
      );
    return { seen, verify };
  };

  test('ключи не читаются — silent', async () => {
    const jwt = await (await start()).token();

    for (const answer of [
      () => new Response('', { status: 502 }),
      () => Response.json({ keys: [{}] }, { status: 500 }),
      () => new Response(''),
      () => new Response('<html>'),
      () => Response.json({ keys: 'x' }),
      () => Response.json({ keys: [] }),
    ]) {
      expect(await broken(answer).verify(jwt)).toStrictEqual({
        ok: false,
        why: 'silent',
      });
    }
  });

  test('переадресации не верим', async () => {
    const s = await start();
    const jwt = await s.token();
    const moved = broken(() =>
      Response.redirect(`${s.stand.origin}/.well-known/jwks.json`, 302),
    );

    expect(await moved.verify(jwt)).toStrictEqual({ ok: false, why: 'silent' });
    expect(s.stand.keyCalls).toBe(0);
  });

  test('не ответили в срок вызывающего — silent', async () => {
    const jwt = await (await start()).token();
    const hung = Promise.withResolvers<Response>();
    const slow = broken(() => hung.promise);

    expect(await slow.verify(jwt, 50)).toStrictEqual({
      ok: false,
      why: 'silent',
    });
    hung.resolve(new Response(''));
  });

  test('неудачный запрос не запоминается', async () => {
    const jwt = await (await start()).token();
    const flaky = broken(() => new Response('', { status: 502 }));

    await flaky.verify(jwt);
    await flaky.verify(jwt);

    expect(flaky.seen.calls).toBe(2);
  });

  test('токен не по форме ключей не спрашивает и не бросает', async () => {
    const s = await start();

    expect(await s.verify('not-a-token')).toStrictEqual({
      ok: false,
      why: 'ours',
      step: 'shape',
    });
  });
});

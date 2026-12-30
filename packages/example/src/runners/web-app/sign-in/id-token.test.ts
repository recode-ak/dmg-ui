import { beforeAll, describe, expect, test } from 'bun:test';
import { type Jwk, type TokenStep, verifyIdToken } from './id-token';

const ISSUER = 'https://oauth.example';
const NOW_S = 1_800_000_000;
const CLAIMS = {
  iss: ISSUER,
  aud: '42',
  exp: NOW_S + 3600,
  id: '987654321',
  nonce: 'n',
  name: 'Анна',
  preferred_username: 'anna_t',
  sub: '1234123412341234',
};

const b64 = (value: string | ArrayBuffer) =>
  Buffer.from(value as string).toString('base64url');
const encode = (value: unknown) => b64(JSON.stringify(value));

let rsa: CryptoKeyPair;
let ec: CryptoKeyPair;
let keys: Jwk[];

beforeAll(async () => {
  rsa = await crypto.subtle.generateKey(
    {
      name: 'RSASSA-PKCS1-v1_5',
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: 'SHA-256',
    },
    true,
    ['sign', 'verify'],
  );
  ec = await crypto.subtle.generateKey(
    { name: 'ECDSA', namedCurve: 'P-256' },
    true,
    ['sign', 'verify'],
  );
  keys = [
    { ...(await crypto.subtle.exportKey('jwk', rsa.publicKey)), kid: 'r' },
    { ...(await crypto.subtle.exportKey('jwk', ec.publicKey)), kid: 'e' },
  ];
});

const signed = async (
  claims: unknown,
  header: unknown = { alg: 'RS256', kid: 'r' },
  by: 'rsa' | 'ec' = 'rsa',
) => {
  const text = `${encode(header)}.${encode(claims)}`;
  const sign = await crypto.subtle.sign(
    by === 'ec' ? { name: 'ECDSA', hash: 'SHA-256' } : 'RSASSA-PKCS1-v1_5',
    by === 'ec' ? ec.privateKey : rsa.privateKey,
    new TextEncoder().encode(text),
  );
  return `${text}.${b64(sign)}`;
};

const verify = (token: string, jwks: readonly Jwk[] = keys) =>
  verifyIdToken(token, {
    keys: jwks,
    issuer: ISSUER,
    clientId: '42',
    nonce: 'n',
    nowS: NOW_S,
  });

const refused = (step: TokenStep) => ({ ok: false, step }) as const;

describe('verifyIdToken()', () => {
  test('RS256 и ES256 — наружу только id, name, username', async () => {
    const person = { id: 987654321, name: 'Анна', username: 'anna_t' };

    expect(await verify(await signed(CLAIMS))).toStrictEqual({
      ok: true,
      person,
    });
    expect(
      await verify(await signed(CLAIMS, { alg: 'ES256', kid: 'e' }, 'ec')),
    ).toStrictEqual({ ok: true, person });
  });

  test('не три части base64url — shape', async () => {
    const good = await signed(CLAIMS);
    const [head, body, sign] = good.split('.');

    for (const token of [
      '',
      'a.b',
      `${good}.x`,
      `${head}.${body}.`,
      `${head}.${body}.${sign}=`,
      `${head}.${body}+.${sign}`,
    ]) {
      expect(await verify(token)).toStrictEqual(refused('shape'));
    }
  });

  test('заголовок не объект или с crit — shape', async () => {
    for (const header of [
      'text',
      [1],
      null,
      { alg: 'RS256', kid: 'r', crit: ['x'] },
    ]) {
      expect(await verify(await signed(CLAIMS, header))).toStrictEqual(
        refused('shape'),
      );
    }
  });

  test('HS256, none, чужое имя и без alg — alg', async () => {
    for (const alg of ['HS256', 'none', 'toString', 'rs256', undefined]) {
      expect(
        await verify(await signed(CLAIMS, { alg, kid: 'r' })),
      ).toStrictEqual(refused('alg'));
    }
  });

  test('ключ другого типа или с другим alg — alg', async () => {
    expect(
      await verify(await signed(CLAIMS, { alg: 'RS256', kid: 'e' })),
    ).toStrictEqual(refused('alg'));
    expect(
      await verify(
        await signed(CLAIMS),
        keys.map((key) => ({ ...key, alg: 'RS512' })),
      ),
    ).toStrictEqual(refused('alg'));
  });

  test('ключа с таким kid нет — no-key', async () => {
    for (const kid of ['other', undefined, 1]) {
      expect(
        await verify(await signed(CLAIMS, { alg: 'RS256', kid })),
      ).toStrictEqual(refused('no-key'));
    }
  });

  test('подпись не та — signature, и раньше полей', async () => {
    const [head, , sign] = (await signed(CLAIMS)).split('.');
    const forged = `${head}.${encode({ ...CLAIMS, iss: 'x', id: 1 })}.${sign}`;

    expect(await verify(forged)).toStrictEqual(refused('signature'));
  });

  test('негодный ключ — signature, а не бросок', async () => {
    expect(
      await verify(await signed(CLAIMS), [{ kid: 'r', kty: 'RSA' }]),
    ).toStrictEqual(refused('signature'));
  });

  test('iss и aud — точное равенство', async () => {
    for (const [step, claims] of [
      ['iss', { ...CLAIMS, iss: `${ISSUER}/` }],
      ['iss', { ...CLAIMS, iss: undefined }],
      ['aud', { ...CLAIMS, aud: '421' }],
      ['aud', { ...CLAIMS, aud: ['42'] }],
      ['aud', { ...CLAIMS, aud: 42 }],
    ] as const) {
      expect(await verify(await signed(claims))).toStrictEqual(refused(step));
    }
  });

  test('exp: допуск 60 секунд, без него и не числом — отказ', async () => {
    const at = async (exp: unknown) => verify(await signed({ ...CLAIMS, exp }));

    expect((await at(NOW_S - 59)).ok).toBe(true);
    for (const exp of [NOW_S - 60, undefined, `${NOW_S + 3600}`, null]) {
      expect(await at(exp)).toStrictEqual(refused('exp'));
    }
  });

  test('бесконечный exp — отказ', async () => {
    const text = `${encode({ alg: 'RS256', kid: 'r' })}.${b64(
      JSON.stringify(CLAIMS).replace(`"exp":${CLAIMS.exp}`, '"exp":1e999'),
    )}`;
    const sign = await crypto.subtle.sign(
      'RSASSA-PKCS1-v1_5',
      rsa.privateKey,
      new TextEncoder().encode(text),
    );

    expect(await verify(`${text}.${b64(sign)}`)).toStrictEqual(refused('exp'));
  });

  test('nonce обязателен: другой и не пришедший — отказ', async () => {
    for (const nonce of ['m', '', null, undefined]) {
      expect(await verify(await signed({ ...CLAIMS, nonce }))).toStrictEqual(
        refused('nonce'),
      );
    }
  });

  test('id строкой и числом — одно и то же число', async () => {
    for (const id of ['123', 123]) {
      const result = await verify(await signed({ ...CLAIMS, id }));

      expect(result.ok && result.person.id).toBe(123);
    }
  });

  test('id не по форме, не целое, не больше 0, без него — no-id', async () => {
    for (const id of [
      '0',
      '012',
      '1e3',
      ' 1',
      '1 ',
      '-1',
      '1.5',
      '12345678901234567',
      '9999999999999999',
      '',
      1.5,
      0,
      -1,
      2 ** 53,
      true,
      ['1'],
      null,
      undefined,
    ]) {
      expect(await verify(await signed({ ...CLAIMS, id }))).toStrictEqual(
        refused('no-id'),
      );
    }
  });

  test('username: не прислан, ника нет и мусор различимы', async () => {
    const at = async (preferred_username: unknown) => {
      const result = await verify(
        await signed({ ...CLAIMS, preferred_username }),
      );
      return result.ok ? result.person.username : 'отказ';
    };

    expect(await at(undefined)).toBeUndefined();
    expect(await at(null)).toBeNull();
    expect(await at('')).toBeNull();
    for (const junk of ['a b', 'a'.repeat(33), 'анна', 7, '<i>']) {
      expect(await at(junk)).toBeUndefined();
    }
    expect(await at('a'.repeat(32))).toBe('a'.repeat(32));
  });

  test('name обрезан до 256 знаков, не строка — не прислан', async () => {
    const at = async (name: unknown) => {
      const result = await verify(await signed({ ...CLAIMS, name }));
      return result.ok ? result.person.name : 'отказ';
    };

    expect(await at('😀'.repeat(300))).toBe('😀'.repeat(256));
    expect(await at(7)).toBeUndefined();
  });
});

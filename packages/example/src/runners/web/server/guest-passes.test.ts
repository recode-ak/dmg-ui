import { describe, expect, test } from 'bun:test';
import { createHmac } from 'node:crypto';
import { chmodSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { useTempDir } from 'dmg-core/testing';
import { EXAMPLE_PEOPLE } from '../common/example-people.const';
import { GuestPasses } from './guest-passes';

// Пропуск гостя нигде не хранится: случайный номер, срок и подпись ключом из
// `guest.key` (D-UI-237). Негодный — `undefined` без причины.

const tmp = useTempDir('example-web-guests-');
const AT = Date.UTC(2026, 0, 1);
const DAY = 24 * 60 * 60 * 1000;
const UUID = '7c9e6679-7425-40de-944b-e07fc1f90ae7';

const keyFile = () => tmp().file('guest.key');

const open = (now = () => AT) => GuestPasses.open(tmp().path, undefined, now);

/** Пропуск с подписью ключом каталога — для подделки частей. */
const signed = (body: string): string => {
  const key = Buffer.from(readFileSync(keyFile(), 'utf8'), 'base64url');
  return `${body}.${createHmac('sha256', key).update(body).digest('base64url')}`;
};

const parts = (pass: string) => {
  const [mark = '', uuid = '', expiry = '', signature = ''] = pass.split('.');
  return { mark, uuid, expiry, signature };
};

describe('GuestPasses', () => {
  test('свой пропуск годен: uuid гостя, 93 знака, каждый раз новый номер', async () => {
    const passes = await open();

    const first = passes.issue();
    const second = passes.issue();

    expect(first).toHaveLength(93);
    expect(passes.uuidOf(first)).toBe(parts(first).uuid);
    expect(passes.uuidOf(second)).not.toBe(passes.uuidOf(first));
  });

  test('изменённые номер, срок и подпись — undefined', async () => {
    const passes = await open();
    const { mark, uuid, expiry, signature } = parts(passes.issue());
    const flipped = `${signature.startsWith('A') ? 'B' : 'A'}${signature.slice(1)}`;

    for (const forged of [
      `${mark}.${UUID}.${expiry}.${signature}`,
      `${mark}.${uuid}.${Number(expiry) + 1}.${signature}`,
      `${mark}.${uuid}.${expiry}.${flipped}`,
      `${mark}.${uuid}.${expiry}.${signature.slice(0, -1)}`,
    ]) {
      expect(passes.uuidOf(forged)).toBeUndefined();
    }
  });

  test('чужой ключ, мусор и длинная строка — undefined', async () => {
    const passes = await open();
    mkdirSync(tmp().file('other'));
    const other = await GuestPasses.open(tmp().file('other'));

    expect(passes.uuidOf(other.issue())).toBeUndefined();
    expect(passes.uuidOf('мусор')).toBeUndefined();
    expect(passes.uuidOf('g.'.repeat(150))).toBeUndefined();
  });

  test('срок — сутки: за миг до конца годен, в конце — нет', async () => {
    let now = AT;
    const passes = await open(() => now);
    const pass = passes.issue();

    now = AT + DAY - 1000;
    expect(passes.uuidOf(pass)).toBeDefined();
    now = AT + DAY;
    expect(passes.uuidOf(pass)).toBeUndefined();
  });

  test('подписанный номер человека примера — undefined: гость не поднимается до человека', async () => {
    const passes = await open();

    for (const { uuid } of EXAMPLE_PEOPLE) {
      const pass = signed(`g.${uuid}.${AT / 1000 + 60}`);
      expect(passes.uuidOf(pass)).toBeUndefined();
    }
    expect(passes.uuidOf(signed(`g.${UUID}.${AT / 1000 + 60}`))).toBe(UUID);
  });

  test('перезапуск с тем же каталогом — пропуск годен; файл ключа 0600', async () => {
    const pass = (await open()).issue();

    expect((await open()).uuidOf(pass)).toBeDefined();
    expect(statSync(keyFile()).mode & 0o777).toBe(0o600);
  });

  test('файл ключа открыт группе — новый ключ, старый пропуск негоден', async () => {
    const pass = (await open()).issue();
    chmodSync(keyFile(), 0o640);

    expect((await open()).uuidOf(pass)).toBeUndefined();
    expect(statSync(keyFile()).mode & 0o777).toBe(0o600);
  });
});

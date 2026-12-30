import { afterEach, describe, expect, it } from 'bun:test';
import { useTempDir } from 'dmg-core/testing';
import { EXAMPLE_PEOPLE } from '../../web/common/example-people.const';
import { PERSON } from '../sign-in-stand/telegram-stand';
import { standSignIn } from './stand-sign-in';

const tmp = useTempDir('stand-sign-in-');
const stops: (() => Promise<void>)[] = [];

afterEach(async () => {
  await Promise.all(stops.splice(0).map((stop) => stop()));
});

const up = async () => {
  const stood = await standSignIn(tmp().path);
  stops.push(() => stood.stop());
  return stood;
};

describe('standSignIn() — вход учебного приложения', () => {
  it('на странице Telegram выбирают Анну, Бориса, незнакомца или отказ', async () => {
    const s = await up();
    s.returnTo(['http://localhost:1']);
    const query = new URLSearchParams({
      client_id: s.signIn.clientId,
      redirect_uri: 'http://localhost:1/_enter/back',
      response_type: 'code',
      code_challenge_method: 'S256',
    });

    const page = await (
      await fetch(`${s.signIn.telegram}/auth?${query}`)
    ).text();

    expect(
      [...page.matchAll(/>(Войти как [^<]+|Отказаться)</g)].map((m) => m[1]),
    ).toEqual([
      'Войти как Анна',
      'Войти как Борис',
      'Войти как Незнакомец',
      'Отказаться',
    ]);
  });

  it('Анна и Борис узнаны, незнакомец — unknown', async () => {
    const { signIn, ids } = await up();
    const who = (id: number) => signIn.person({ id });

    expect(await who(PERSON.id)).toEqual({
      kind: 'known',
      uuid: EXAMPLE_PEOPLE[0]?.uuid ?? '',
    });
    expect(await who(ids.boris)).toEqual({
      kind: 'known',
      uuid: EXAMPLE_PEOPLE[1]?.uuid ?? '',
    });
    expect(await who(ids.stranger)).toEqual({ kind: 'unknown' });
  });
});

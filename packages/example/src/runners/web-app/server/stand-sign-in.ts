import { join } from 'node:path';
import { EXAMPLE_PEOPLE } from '../../web/common/example-people.const';
import { PersonPasses } from '../sign-in/person-passes';
import type { SignIn } from '../sign-in/sign-in.types';
import { SIGN_IN_WORDS } from '../sign-in/sign-in-words.const';
import {
  PERSON,
  type StandPerson,
  startStand,
} from '../sign-in-stand/telegram-stand';

const CLIENT = { id: '42', secret: 'stand-secret' };
/** Пропуска вошедших — своим файлом рядом с данными приложения. */
const PASSES_FILE = 'person-passes.db';

const [anna, boris] = EXAMPLE_PEOPLE;
const BORIS: StandPerson = { id: 123456789, name: 'Борис', nick: 'boris_t' };
const STRANGER: StandPerson = {
  id: 555000111,
  name: 'Незнакомец',
  nick: 'stranger_t',
};
const PEOPLE = [{ ...PERSON, name: 'Анна' }, BORIS, STRANGER];
/** Кого узнаёт приложение: id в Telegram → человек учебного набора. */
const KNOWN = new Map([
  [PERSON.id, anna?.uuid],
  [BORIS.id, boris?.uuid],
]);

/**
 * Вход учебного приложения с подставным Telegram: только петля, не для прода.
 * `returnTo` — источники приложения, они известны после его старта.
 */
export const standSignIn = async (dataDir: string) => {
  const stand = await startStand({ ...CLIENT, redirect: [], people: PEOPLE });
  const passes = PersonPasses.open(join(dataDir, PASSES_FILE));
  const signIn: SignIn = {
    clientId: CLIENT.id,
    clientSecret: CLIENT.secret,
    person: async ({ id }) => {
      const uuid = KNOWN.get(id);
      return uuid === undefined ? { kind: 'unknown' } : { kind: 'known', uuid };
    },
    passes,
    words: SIGN_IN_WORDS,
    telegram: stand.origin,
  };
  return {
    signIn,
    ids: { boris: BORIS.id, stranger: STRANGER.id },
    returnTo: (origins: readonly string[]): void => {
      stand.redirect = origins.map((origin) => `${origin}/_enter/back`);
    },
    stop: async (): Promise<void> => {
      await stand.stop();
      passes.close();
    },
  };
};

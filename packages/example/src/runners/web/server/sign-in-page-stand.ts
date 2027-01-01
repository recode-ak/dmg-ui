import { join } from 'node:path';
import { InProcEventBus } from 'dmg-core/app';
import { ExampleApp, type ExampleUser } from 'dmg-core/testing/example';
import { ApiAppDispatch, UiServer } from 'dmg-ui/server';
import { ExampleWebAppUiAppDef } from '../../web-app/example-web-app.ui-app';
import type { PageAssets } from '../../web-app/server/page-assets';
import { servePage } from '../../web-app/server/page-server';
import { PersonPasses } from '../../web-app/sign-in/person-passes';
import { SIGN_IN_WORDS } from '../../web-app/sign-in/sign-in-words.const';
import { PERSON, startStand } from '../../web-app/sign-in-stand/telegram-stand';
import { EXAMPLE_PEOPLE } from '../common/example-people.const';
import { ExampleCallers } from './example-callers';
import { PLACES } from './runner-web.const';

export type SignInPageStandSpec = {
  readonly dataDir: string;
  readonly assets: PageAssets;
  readonly logger: Parameters<typeof servePage>[0]['logger'];
  /** Часы пропусков вошедших. */
  readonly now: () => number;
};

const ANNA = EXAMPLE_PEOPLE[0]?.uuid ?? '';
const BORIS = EXAMPLE_PEOPLE[1]?.uuid ?? '';
/** Все гости стенда — один гость приложения. */
const GUEST = 'guest-1';
const CLIENT = { id: '42', secret: 'stand-secret' };
/** Второй человек стенда: смена человека в одном браузере. */
const SECOND = { id: 123456789, name: 'Борис Тестов', nick: 'boris_t' };

/**
 * `servePage` с настоящим входом и подставным Telegram — стенд браузерных
 * сценариев входа. Приложение открывают на `localhost`, стенд слушает
 * `127.0.0.1`: это разные сайты, как приложение и Telegram.
 */
export const serveSignInPageStand = async ({
  dataDir,
  assets,
  logger,
  now,
}: SignInPageStandSpec) => {
  // Первая ссылка — Анна, она же `#yes`.
  const stand = await startStand({
    ...CLIENT,
    redirect: [],
    people: [PERSON, SECOND],
  });
  const context = { bus: new InProcEventBus(logger), logger };
  const example = new ExampleApp(
    { mode: 'test', dataDir, users: [ANNA, BORIS] },
    context,
  );
  const passes = PersonPasses.open(join(dataDir, 'person-passes.db'), now);
  const guests = new Set<string>();
  const server = await servePage<ExampleUser>({
    app: ExampleWebAppUiAppDef,
    server: new UiServer({
      app: ExampleWebAppUiAppDef,
      set: ExampleWebAppUiAppDef.set,
      dispatch: new ApiAppDispatch(example.api),
      context,
    }),
    callers: new ExampleCallers(example.callers),
    places: PLACES,
    logger,
    passes: {
      cookie: 'example_pass',
      person: async (token) => (guests.has(token) ? GUEST : undefined),
      issue: async () => {
        const token = crypto.randomUUID();
        guests.add(token);
        return token;
      },
    },
    assets,
    signIn: {
      clientId: CLIENT.id,
      clientSecret: CLIENT.secret,
      person: async ({ id }) => {
        const uuid = new Map([
          [PERSON.id, ANNA],
          [SECOND.id, BORIS],
        ]).get(id);
        return uuid === undefined
          ? { kind: 'unknown' }
          : { kind: 'known', uuid };
      },
      passes,
      words: SIGN_IN_WORDS,
      telegram: stand.origin,
    },
    title: 'Задачи',
    port: 0,
    off: () => {},
  });
  const origin = `http://localhost:${server.port}`;
  stand.redirect = `${origin}/_enter/back`;
  return {
    server,
    stand,
    origin,
    passes,
    words: SIGN_IN_WORDS,
    /** Кого стенд впускает как Анну. */
    anna: ANNA,
    /** Ссылка страницы стенда, по которой входит второй. */
    second: `a[data-person="${SECOND.id}"]`,
    stop: async (): Promise<void> => {
      await server.stop();
      await stand.stop();
      passes.close();
    },
  };
};

import { chmodSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { GuestCaller, ok, type Trace } from 'dmg-core';
import { InProcEventBus } from 'dmg-core/app';
import { ExampleApp, type ExampleUser } from 'dmg-core/testing/example';
import { ApiAppDispatch, UiServer } from 'dmg-ui/server';
import { EXAMPLE_PEOPLE } from '../../../../packages/example/src/runners/web/common/example-people.const';
import { exampleSubjectWire } from '../../../../packages/example/src/runners/web/example-subject.wire';
import { PLACES } from '../../../../packages/example/src/runners/web/server/runner-web.const';
import { APP_BRAND } from '../../../../packages/example/src/runners/web-app/app-brand.const';
import { ExampleWebAppUiAppDef } from '../../../../packages/example/src/runners/web-app/example-web-app.ui-app';
import { LOST_WORDS } from '../../../../packages/example/src/runners/web-app/lost-words.const';
import { pageAssets } from '../../../../packages/example/src/runners/web-app/server/page-assets';
import { pageInstall } from '../../../../packages/example/src/runners/web-app/server/page-install';
import { servePage } from '../../../../packages/example/src/runners/web-app/server/page-server';
import { PersonPasses } from '../../../../packages/example/src/runners/web-app/sign-in/person-passes';
import { SIGN_IN_WORDS } from '../../../../packages/example/src/runners/web-app/sign-in/sign-in-words.const';
import {
  PERSON,
  startStand,
} from '../../../../packages/example/src/runners/web-app/sign-in-stand/telegram-stand';
import { closeJournal, journalLogger, openJournal } from './journal';

// Учебное web-приложение на `servePage` с входом через Telegram: настоящим
// (`origin`, ключи бота) или подставным на петле.

const APP = resolve(
  import.meta.dir,
  '../../../../packages/example/src/runners/web-app',
);

export type ProbeMode =
  | { readonly kind: 'stand' }
  | {
      readonly kind: 'telegram';
      readonly origin: string;
      readonly clientId: string;
      readonly clientSecret: string;
    };

/** Окружение → режим; отказ называет переменную и не называет значения. */
export const probeMode = (
  env: Readonly<Record<string, string | undefined>>,
): ProbeMode => {
  if (env.PROBE_STAND === '1') return { kind: 'stand' };
  const given = (name: string): string => {
    const value = env[name]?.trim();
    if (!value) throw new Error(`${name}: не задана`);
    return value;
  };
  const clientId = given('TG_CLIENT_ID');
  const clientSecret = given('TG_CLIENT_SECRET');
  const origin = given('PROBE_ORIGIN').replace(/\/$/, '');
  if (!URL.canParse(origin) || new URL(origin).origin !== origin) {
    throw new Error('PROBE_ORIGIN: нужен адрес вида https://домен, без пути');
  }
  if (!origin.startsWith('https://')) {
    throw new Error('PROBE_ORIGIN: нужен https');
  }
  return { kind: 'telegram', origin, clientId, clientSecret };
};

/**
 * Учебные uuid, по одному на аккаунт Telegram по порядку первого входа. Первые
 * два — люди примера: только их клиент зовёт по имени («Анна», «Борис») и
 * только им даёт «Выйти».
 */
const POOL = [
  ...EXAMPLE_PEOPLE.map((person) => person.uuid),
  ...Array.from(
    { length: 30 },
    (_, at) => `00000000-0000-4000-8000-${String(at + 101).padStart(12, '0')}`,
  ),
];

/** Кто какой uuid получил; вместо id Telegram в файле его отпечаток. */
const peopleIn = (file: string) => {
  let known: Record<string, string> = {};
  try {
    known = JSON.parse(readFileSync(file, 'utf8'));
  } catch (error) {
    if ((error as { code?: string }).code !== 'ENOENT') throw error;
  }
  return {
    uuidOf(id: number): string | undefined {
      const key = new Bun.CryptoHasher('sha256').update(`${id}`).digest('hex');
      const own = known[key] ?? POOL[Object.keys(known).length];
      if (own !== undefined && known[key] === undefined) {
        known[key] = own;
        writeFileSync(file, JSON.stringify(known), { mode: 0o600 });
      }
      return own;
    },
    all: (): readonly string[] => Object.values(known),
  };
};

export const startProbe = async ({
  mode,
  dir,
  port,
  print = console.log,
}: {
  readonly mode: ProbeMode;
  /** Каталог данных, пропусков и журнала. */
  readonly dir: string;
  readonly port: number;
  readonly print?: (line: string) => void;
}) => {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  chmodSync(dir, 0o700);
  const write = openJournal(join(dir, 'probe.log'), print);
  const logger = journalLogger(write);
  const context = { bus: new InProcEventBus(logger), logger };
  const example = new ExampleApp(
    { mode: 'test', dataDir: dir, users: POOL },
    context,
  );
  const people = peopleIn(join(dir, 'people.json'));
  const passes = PersonPasses.open(join(dir, 'person-passes.db'));
  // Пропуска гостей — тем же хранилищем, своим файлом: переживают перезапуск.
  const guests = PersonPasses.open(join(dir, 'guest-passes.db'));
  const client =
    mode.kind === 'stand' ? { id: '42', secret: 'stand-secret' } : undefined;
  const stand =
    client === undefined
      ? undefined
      : await startStand({
          ...client,
          redirect: [],
          people: [
            PERSON,
            { id: 123456789, name: 'Второй Тестовый', nick: 'second_t' },
          ],
        });
  const assets = await pageAssets({
    entry: join(APP, 'client/main-telegram.ts'),
    sheets: [join(APP, 'page-kit/page.css'), join(APP, 'client/app.css')],
    fonts: ['latin', 'cyrillic', 'cyrillic-ext'].map((subset) =>
      join(APP, `client/fonts/onest-${subset}-wght-normal.woff2`),
    ),
  });
  const server = await servePage<ExampleUser>({
    app: ExampleWebAppUiAppDef,
    server: new UiServer({
      app: ExampleWebAppUiAppDef,
      set: ExampleWebAppUiAppDef.set,
      dispatch: new ApiAppDispatch(example.api),
      context,
    }),
    callers: {
      resolve: async (uuid: string, trace: Trace) =>
        people.all().includes(uuid)
          ? example.callers.resolve(uuid, trace)
          : ok(new GuestCaller<ExampleUser>()),
    },
    places: PLACES,
    logger,
    subjectToWire: exampleSubjectWire.toWire,
    passes: {
      cookie: mode.kind === 'stand' ? 'probe_pass' : '__Host-probe_pass',
      person: async (token) => guests.person(token),
      issue: async () => guests.issue(crypto.randomUUID()),
    },
    signIn: {
      clientId: mode.kind === 'stand' ? '42' : mode.clientId,
      clientSecret: mode.kind === 'stand' ? 'stand-secret' : mode.clientSecret,
      passes,
      words: SIGN_IN_WORDS,
      person: async ({ id }) => {
        const uuid = people.uuidOf(id);
        return uuid === undefined
          ? { kind: 'unknown' }
          : { kind: 'known', uuid };
      },
      ...(stand === undefined ? {} : { telegram: stand.origin }),
    },
    ...(mode.kind === 'telegram' ? { origin: mode.origin } : {}),
    assets,
    install: await pageInstall({
      name: APP_BRAND.name,
      icon: join(APP, 'server', APP_BRAND.icon),
      paper: APP_BRAND.paper,
      styles: assets.styles,
      words: LOST_WORDS,
    }),
    title: APP_BRAND.name,
    port,
    off: example.start(),
  });
  if (stand !== undefined) {
    stand.redirect = server.origins.map((origin) => `${origin}/_enter/back`);
  }
  write(`сервер запущен (${mode.kind})`);
  return {
    server,
    stand,
    /**
     * Сервер забывает входы, страницы не перезагружая: у открытой появляется
     * «Вход закончился», набранное остаётся.
     */
    async forget(): Promise<void> {
      for (const uuid of people.all()) passes.forgetPerson(uuid);
      write('входы забыты по Enter');
      await server.recheck();
    },
    async stop(): Promise<void> {
      await server.stop();
      await stand?.stop();
      passes.close();
      guests.close();
      closeJournal();
    },
  };
};

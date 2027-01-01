import { join, resolve } from 'node:path';
import { ConsoleLogger } from 'dmg-core/app';
import { EXAMPLE_PEOPLE } from '../../web/common/example-people.const';
import { serveSmallestStand } from '../../web/server/smallest-stand';
import { PersonPasses } from '../sign-in/person-passes';
import { SIGN_IN_WORDS } from '../sign-in/sign-in-words.const';
import { startStand } from '../sign-in-stand/telegram-stand';
import { pageAssets } from './page-assets';

// Жертва испытания мусором: `servePage` учебного приложения с входом через
// подставной Telegram отдельным процессом. Тест говорит с ним по `ipc`: взводит
// задержку следующего вызова или `person` и отпускает его. `--crash` —
// контроль: `person` роняет непойманный отказ. Аргументы: каталог данных,
// `--crash`.

export type VictimOrder = {
  readonly kind: 'arm' | 'release';
  readonly what: 'call' | 'person';
};

export type VictimWord =
  | { readonly kind: 'ready'; readonly port: number }
  | { readonly kind: 'armed' | 'started'; readonly what: VictimOrder['what'] };

const [dataDir = '', flag] = process.argv.slice(2);
const crash = flag === '--crash';
const say = (word: VictimWord) => process.send?.(word);

const armed = new Set<VictimOrder['what']>();
const releases = new Map<VictimOrder['what'], () => void>();
const held = async (what: VictimOrder['what']): Promise<void> => {
  if (!armed.delete(what)) return;
  const release = Promise.withResolvers<void>();
  releases.set(what, release.resolve);
  say({ kind: 'started', what });
  await release.promise;
};
process.on('message', ({ kind, what }: VictimOrder) => {
  if (kind === 'release') releases.get(what)?.();
  else {
    armed.add(what);
    say({ kind: 'armed', what });
  }
});
// Тест пропал — жертва не остаётся.
process.on('disconnect', () => process.exit(1));

const logger = new ConsoleLogger({ level: 'error' });
const [anna] = EXAMPLE_PEOPLE;
const ANNA = anna?.uuid ?? '';
const client = { id: '42', secret: 'stand-secret' };
const stand = await startStand({ ...client, redirect: [] });
const passes = PersonPasses.open(join(dataDir, 'passes.db'));
const guests = new Map<string, string>();
const at = (path: string) => resolve(import.meta.dir, path);

const server = await serveSmallestStand({
  dataDir,
  person: ANNA,
  logger,
  beforeCall: () => held('call'),
  passes: {
    cookie: 'example_pass',
    person: async (token) => guests.get(token),
    issue: async () => {
      const token = crypto.randomUUID();
      guests.set(token, crypto.randomUUID());
      return token;
    },
  },
  signIn: {
    clientId: client.id,
    clientSecret: client.secret,
    passes,
    words: SIGN_IN_WORDS,
    telegram: stand.origin,
    person: async () => {
      if (crash) void Promise.reject(new Error('контрольный отказ'));
      await held('person');
      return { kind: 'known', uuid: ANNA };
    },
  },
  assets: await pageAssets({
    entry: at('../client/main.ts'),
    sheets: [at('../client/app.css')],
  }),
  port: 0,
  health: async () => true,
});
stand.redirect = server.origins.map((origin) => `${origin}/_enter/back`);

process.once('SIGTERM', async () => {
  await server.stop();
  await stand.stop();
  passes.close();
  process.exit(0);
});
say({ kind: 'ready', port: server.port });

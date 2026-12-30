import { ConsoleLogger } from 'dmg-core/app';
import { EXAMPLE_PEOPLE } from '../../web/common/example-people.const';
import { serveSmallestStand } from '../../web/server/smallest-stand';
import { type PageBuild, readPage } from './page-build';

// Отдельный процесс: сервер на готовой сборке и его отказы. Непойманный отказ
// или брошенный сервер видны здесь кодом выхода и неоконченным процессом.
// Аргументы: каталог данных, каталог сборки, её версия.

const [dataDir = '', dir = '', version = ''] = process.argv.slice(2);
const [person] = EXAMPLE_PEOPLE;

const serve = (build: PageBuild, port: number) =>
  serveSmallestStand({
    ...build,
    dataDir,
    person: person?.uuid ?? '',
    passes: {
      cookie: 'example_pass',
      person: async () => undefined,
      issue: async () => undefined,
    },
    port,
    logger: new ConsoleLogger({ level: 'error' }),
  });

const refusal = (attempt: Promise<unknown>): Promise<string> =>
  attempt.then(
    () => '',
    (error: unknown) => String(error),
  );

const missing = await refusal(readPage(dir, 'no-such-version'));
const busy = Bun.serve({
  hostname: '127.0.0.1',
  port: 0,
  fetch: () => new Response('чужой'),
});
const port = busy.port ?? 0;
const build = await readPage(dir, version);
const taken = await refusal(serve(build, port));
await busy.stop(true);

// Порт свободен, и ничего от отказа не осталось: тот же процесс поднимается.
const server = await serve(build, port);
const sent = await fetch(
  `http://127.0.0.1:${server.port}${build.assets.entry}`,
);
const status = sent.status;
await server.stop();

const compiler = Object.keys(require.cache).filter((path) =>
  path.includes('/svelte/src/compiler/'),
).length;
console.log(JSON.stringify({ missing, taken, status, compiler }));

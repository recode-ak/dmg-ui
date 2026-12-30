import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ConsoleLogger, systemClock } from 'dmg-core/app';
import { EXAMPLE_PEOPLE } from '../../web/common/example-people.const';
import { DataDir } from '../../web/server/data-dir';
import { DemoTasks } from '../../web/server/demo-tasks';
import { RunnerEnv } from '../../web/server/runner-env';
import { WebServer } from '../../web/server/web-server';
import { standSignIn } from './stand-sign-in';
import { WEB_APP_PRODUCT } from './web-app-product';

// Вход web-приложения: единственный читатель окружения и сигналов (ARC-09). Отказ
// окружения печатает имя переменной без значения и завершает процесс. Ни
// пропусков, ни заголовков запросов, ни адресов из браузера в консоль не идёт.

const env = RunnerEnv.read(process.env);
if (!env.ok) {
  console.error(`Окружение не годится: ${env.error.text}`);
  process.exit(1);
}
const { port, delayMs, logLevel } = env.value;
// Стабильный каталог: данные и пропуска переживают перезапуск (нужно для
// проверки остановки и запуска); начать с чистого — удалить его.
const dataDir = env.value.dataDir ?? join(tmpdir(), 'dmg-ui-example-web-app');

try {
  await DataDir.prepare(
    dataDir,
    process.getuid?.(),
    env.value.dataDir === undefined,
  );
} catch (error) {
  console.error(
    error instanceof Error ? error.message : 'Каталог данных не годится',
  );
  process.exit(1);
}

const logger = new ConsoleLogger({ level: logLevel });

// Учебные задачи — только пустому каталогу и только отсюда: фикстуры тестов
// поднимают сервер сами и начинают с пустого.
await DemoTasks.seed({ dataDir, now: systemClock, logger }).catch(() => {
  console.error('Не удалось записать учебные задачи.');
  process.exit(1);
});

// Настоящего Telegram у примера нет: вход идёт через подставной.
const telegram = await standSignIn(dataDir).catch(() => {
  console.error('Не удалось запустить подставной Telegram.');
  return process.exit(1);
});

const server = await WebServer.start({
  port,
  dataDir,
  delayMs,
  product: { ...WEB_APP_PRODUCT, signIn: telegram.signIn },
  ...(process.getuid === undefined ? {} : { uid: process.getuid() }),
  logger,
}).catch(() => {
  console.error(
    'Не удалось запустить сервер: порт занят или сборка клиента не удалась.',
  );
  return process.exit(1);
});

telegram.returnTo(server.origins);

let stopping = false;
const shutdown = async (): Promise<void> => {
  // Второй сигнал — выход сразу.
  if (stopping) process.exit(1);
  stopping = true;
  await server.stop();
  await telegram.stop();
  console.log('Остановлен.');
};
process.on('SIGINT', () => void shutdown());
process.on('SIGTERM', () => void shutdown());

const [local, loopback] = server.origins;
const people = EXAMPLE_PEOPLE.map((person) => person.name).join(', ');
console.log(`Готов: ${local} и ${loopback}. Люди: ${people}.`);
console.log(`Каталог данных: ${dataDir}`);
console.log(`Подставной Telegram: ${telegram.signIn.telegram}.`);
if (delayMs > 0) console.log(`Медленный сервер: команды ждут ${delayMs} мс.`);

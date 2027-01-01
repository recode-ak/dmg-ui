import { homedir } from 'node:os';
import { join } from 'node:path';
import { type ProbeMode, probeMode, startProbe } from './server';

// Запуск пробы: единственный читатель окружения, клавиатуры и сигналов.

const PORT = 8787;

let mode: ProbeMode;
try {
  mode = probeMode(process.env);
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Окружение негодно');
  process.exit(1);
}

const root = join(homedir(), '.cache/dmg-ui-phone-probe');
// Подставные входы не смешиваются с настоящими.
const dir = mode.kind === 'stand' ? join(root, 'stand') : root;
const probe = await startProbe({ mode, dir, port: PORT });

console.log(
  mode.kind === 'stand'
    ? `Открой http://localhost:${PORT} (подставной Telegram).`
    : `Открой на телефоне ${mode.origin}`,
);
console.log(`Журнал: ${join(dir, 'probe.log')}`);
console.log('Enter — сервер забудет входы. Ctrl+C — остановить.');

// Без терминала клавиатуру не читаем: чтение stdin там не кончается.
if (process.stdin.isTTY) process.stdin.on('data', () => void probe.forget());

let stopping = false;
const shutdown = async (): Promise<void> => {
  if (stopping) process.exit(1);
  stopping = true;
  await probe.stop();
  process.exit(0);
};
process.on('SIGINT', () => void shutdown());
process.on('SIGTERM', () => void shutdown());

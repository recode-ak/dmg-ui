import { writeFile } from 'node:fs/promises';
import { assignCase } from './assign-case';
import { runnerWorld } from './runner-world';

// Предпрогон учебного кейса (D-UI-210): `bun run example:tg:walk [файл]` —
// кейс в мире учебного бота, стенограмма всех ролей в файл или в вывод. Без
// токена и сети: подставной Telegram и временный каталог. Неудача — её текст
// и стенограмма до неё в поток ошибок, код 1.

const out = process.argv[2];
const { world } = await runnerWorld();
try {
  const { transcript } = await world.walk(assignCase);
  if (out === undefined) {
    console.log(transcript);
  } else {
    await writeFile(out, `${transcript}\n`);
    console.log(`Стенограмма: ${out}`);
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  console.error(world.transcript());
  process.exitCode = 1;
} finally {
  await world.cleanup();
}

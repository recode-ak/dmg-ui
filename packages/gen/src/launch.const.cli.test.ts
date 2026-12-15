import { beforeAll, describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { mkdir, symlink, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { DmgCoreCli, PackageSource } from 'dmg-core/cli';
import type { LaunchPart } from 'dmg-core/gen';
import { useTempDir } from 'dmg-core/testing';
import { DMG_UI } from './dmg-ui.const';
import { LAUNCH_SHEETS } from './launch.const';

// Сквозной проход листов запуска слоя UI через `dmg-core init` и `launch` у
// проекта-потребителя: ядро находит экспорт `launch` входа `dmg-ui/dmg-core`.
// Тексты строк отчёта — контракт ядра (`launch-check.md`). `node_modules`
// проекта собирается до первого вызова CLI — у каждого теста свой каталог.

const REPO = resolve(import.meta.dir, '../../..');
const CORE = join(REPO, 'node_modules/dmg-core');
const CHANNELS = 'docs/product/path-principles.md';
const VOICE = 'docs/product/about/voice.md';
const SUPPLEMENT = 'docs/product/people/voice.md';
const CONTOUR = 'docs/product/index.md';

const tmp = useTempDir('dmg-ui-launch-');

let cli: DmgCoreCli;

beforeAll(async () => {
  cli = new DmgCoreCli(await PackageSource.load(CORE));
});

const put = async (root: string, path: string, text: string) => {
  await mkdir(dirname(join(root, path)), { recursive: true });
  await writeFile(join(root, path), text);
};

const read = (root: string, path: string) =>
  readFileSync(join(root, path), 'utf8');

const sheet = (name: string) => {
  const found = LAUNCH_SHEETS.find((item) => item.name === name);
  if (found === undefined) throw new Error(`нет листа ${name}`);
  return found;
};

/** Номера строк пометок «Заполнить» файла — как их называет отчёт */
const marks = (text: string): string =>
  text
    .split('\n')
    .flatMap((line, index) =>
      line.startsWith('> **Заполнить:**') ? [index + 1] : [],
    )
    .join(', ');

/** Пустой каталог с установленными пакетами: ядро и слой в `node_modules` */
const empty = async (): Promise<string> => {
  const root = tmp().path;
  await mkdir(join(root, 'node_modules'), { recursive: true });
  await symlink(REPO, join(root, 'node_modules', DMG_UI));
  await symlink(CORE, join(root, 'node_modules/dmg-core'));
  return root;
};

/** Новый проект сразу со слоем: `init --profile single --provider dmg-ui` */
const project = async (): Promise<string> => {
  const root = await empty();
  const init = await cli.init(root, [
    '--profile',
    'single',
    '--name',
    'sklad',
    '--provider',
    DMG_UI,
  ]);
  expect(init.ok).toBe(true);
  return root;
};

/**
 * Отчёт `launch --check [part]`: итог первой строкой. Шаги слоя — части
 * `product` (D-144 ядра): по умолчанию проверяется описание продукта.
 */
const check = async (
  root: string,
  part: LaunchPart | 'both' = 'product',
): Promise<readonly string[]> => {
  const args = part === 'both' ? ['--check'] : ['--check', part];
  const result = await cli.launch(root, args);
  const lines = result.out ?? [];
  expect(lines[0]).toStartWith(
    `${args.join(' ').replace('--', 'launch --')}: `,
  );
  return lines;
};

describe('dmg-core init --provider dmg-ui — каркас сразу со слоем', () => {
  it('листы слоя на месте, «Основа» ведёт на слой, строки названы без ручной правки', async () => {
    const root = await project();

    expect(read(root, CHANNELS)).toContain(
      '**Основа:** [принципы пути](../../node_modules/dmg-ui/docs/product/path-principles.md)',
    );
    expect(read(root, SUPPLEMENT)).toContain(
      '**Основа:** [voice](../../../node_modules/dmg-ui/docs/product/people/voice.md)',
    );
    expect(read(root, CONTOUR)).toContain('](./path-principles.md) — ');
    expect(read(root, 'docs/product/people/index.md')).toContain(
      '- [voice](./voice.md) — ',
    );
    expect(read(root, SUPPLEMENT)).toEndWith(
      [
        '## Знания проекта',
        '',
        '- [Голос продукта](../about/voice.md) — всегда: голос продукта',
        '- [Ценности](../about/values.md) — всегда: с чем текст не должен спорить',
        '',
      ].join('\n'),
    );
    const plan = await cli.launch(root);
    expect(plan.ok).toBe(true);
    expect(plan.messages.join('\n')).not.toContain('Впиши');
  });

  it('описание продукта называет шаги «Каналы» и «Голос» с тем, чем грозит, и не называет дополнение voice', async () => {
    const root = await project();

    const lines = await check(root);

    expect(lines).toContain(
      `  шаг «Каналы» — ${CHANNELS} — заполни по пометкам «Заполнить» (строки: ${marks(read(root, CHANNELS))}); ${sheet('path-principles').risk}`,
    );
    expect(lines).toContain(
      `  шаг «Голос» — ${VOICE} — заполни по пометкам «Заполнить» (строки: ${marks(read(root, VOICE))}); ${sheet('voice').risk}`,
    );
    expect(lines.filter((line) => line.includes(SUPPLEMENT))).toEqual([]);
  });

  it('запуск проекта шагов слоя не называет: «Каналы» и «Голос» — только в части продукта', async () => {
    const root = await project();

    const lines = await check(root, 'project');

    expect(lines[0]).toStartWith('launch --check project: не готов');
    expect(lines.filter((line) => /«(Каналы|Голос)»/.test(line))).toEqual([]);
  });

  it('документы нового проекта со слоем проходят проверку: ссылки заготовок на листы пакета живы', async () => {
    const root = await project();
    // состояние собирает `docs gen` проекта; без него единственная ссылка в никуда — на него
    await put(root, 'docs/state/index.md', '# Состояние\n');

    const lines = await check(root, 'both');

    expect(
      lines.filter((line) => line.includes('документы не проходят')),
    ).toEqual([]);
  });

  it('пометки сняты — шаги слоя из «не хватает» уходят', async () => {
    const root = await project();
    await put(
      root,
      CHANNELS,
      read(root, CHANNELS).replace(
        /^> \*\*Заполнить:\*\*.*$/m,
        '- Канал один — страница: заявки на склад, для кладовщиков и мастеров цеха.',
      ),
    );
    await put(
      root,
      VOICE,
      read(root, VOICE).replace(
        /^> \*\*Заполнить:\*\*.*$/gm,
        '- Лица нет: говорит служба снабжения, безлично.',
      ),
    );

    const lines = await check(root);

    expect(lines.filter((line) => /шаг «(Каналы|Голос)»/.test(line))).toEqual(
      [],
    );
  });

  it('«Позже»: у листа голоса принимается, у листа каналов — нет', async () => {
    const root = await project();
    const later = '> **Позже:** ещё не решили — после первой работы';
    for (const path of [CHANNELS, VOICE])
      await put(
        root,
        path,
        read(root, path).replace(/^> \*\*Заполнить:\*\*.*$/gm, later),
      );

    const lines = await check(root);

    const from = lines.indexOf('Позже:');
    expect(from).toBeGreaterThan(0);
    expect(
      lines.slice(from).filter((line) => line.includes(`«Голос» — ${VOICE}`)),
    ).toHaveLength(3);
    expect(
      lines
        .slice(0, from)
        .filter(
          (line) =>
            line.includes(`«Каналы» — ${CHANNELS}`) &&
            line.includes('не принимается'),
        ),
    ).toHaveLength(1);
  });
});

describe('dmg-core launch — слой добавлен в providers после каркаса', () => {
  /** Проект `init` без слоя, затем `providers: ["dmg-ui"]` в настройке */
  const late = async (): Promise<string> => {
    const root = await empty();
    const init = await cli.init(root, [
      '--profile',
      'single',
      '--name',
      'sklad',
    ]);
    expect(init.ok).toBe(true);
    const config = JSON.parse(read(root, '.dmg/config.json'));
    await put(
      root,
      '.dmg/config.json',
      JSON.stringify({ ...config, providers: [DMG_UI] }),
    );
    return root;
  };

  it('план называет листы слоя, пункты channels и voice и строки «Впиши» в оглавления', async () => {
    const root = await late();

    const plan = await cli.launch(root);

    expect(plan.ok).toBe(true);
    expect(plan.messages).toContain(`  path-principles — ${CHANNELS}`);
    expect(plan.messages).toContain(`  voice-supplement — ${SUPPLEMENT}`);
    expect(plan.messages).toContain(`  voice — ${VOICE}`);
    expect(
      plan.messages.filter(
        (line) =>
          line.startsWith(`  ${CONTOUR}: `) ||
          line.startsWith('  docs/product/people/index.md: '),
      ),
    ).toHaveLength(2);
    expect(plan.messages.find((line) => line.startsWith('Пункты: '))).toEndWith(
      ', channels, voice',
    );
  });

  it('--write channels ставит только лист каналов; проверка называет строку для оглавления контура', async () => {
    const root = await late();

    const written = await cli.launch(root, ['--write', 'channels']);

    expect(written.ok).toBe(true);
    expect(read(root, CHANNELS)).toStartWith(
      '# Принципы пути — дополнение sklad\n',
    );
    expect(await Bun.file(join(root, VOICE)).exists()).toBe(false);
    const line = (sheet('path-principles').links?.[0]?.line ?? '').replace(
      '{{sheet:path-principles}}',
      './path-principles.md',
    );
    expect(await check(root)).toContain(
      `  шаг «Каналы» — ${CHANNELS} — вне дерева документов: впиши в ${CONTOUR} строку: ${line}; ${sheet('path-principles').risk}`,
    );
  });
});

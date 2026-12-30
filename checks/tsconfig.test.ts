import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

// Общий tsconfig не знает браузера: типы DOM подключает только пакет, который
// собирается под браузер, иначе они протекли бы в код сервера и каналов.
// DOM-клиент раннера web учебного проекта — своя программа с DOM; корневая
// его не видит.

const ROOT = resolve(import.meta.dir, '..');

type Config = {
  compilerOptions?: { lib?: string[]; types?: string[] };
  include?: string[];
  exclude?: string[];
};

const config = (path: string): Config =>
  JSON.parse(readFileSync(join(ROOT, path), 'utf8')) as Config;

const options = (): { lib?: string[]; types?: string[] } =>
  config('tsconfig.json').compilerOptions ?? {};

const WEB_RUNNER = 'packages/example/src/runners/web';
const EXAMPLE_WEB = `${WEB_RUNNER}/tsconfig.json`;
/** Программа web-приложения с DOM и файлами Svelte. */
const WEB_APP = 'packages/example/src/runners/web-app/tsconfig.json';
/** Адаптер Svelte: типы DOM и `.svelte` — только в программе web-приложения. */
const WEB_SVELTE = 'packages/web-svelte/src';
/** Браузерная часть web-приложения: клиент, общее видов и виды модулей. */
const APP_BROWSER = [
  'packages/example/src/runners/web-app/client',
  'packages/example/src/runners/web-app/page-kit',
  'packages/example/src/runners/web-app/smallest',
  'packages/example/src/runners/web-app/modules',
  // Реестр слов уведомлений тянет виды модулей.
  'packages/example/src/runners/web-app/web-app-notes*.ts',
  'packages/example/src/frontend/web-app-kit',
  'packages/example/src/frontend/*/web-app',
];
/** Код вкладки панели живого прогона (D-UI-214): своя программа с DOM. */
const LIVE_PAGE = 'packages/tg-bot/live/page';

describe('общий tsconfig.json — без типов браузера', () => {
  it('lib без DOM', () => {
    const lib = options().lib ?? [];

    expect(lib.length).toBeGreaterThan(0);
    expect(lib.filter((name) => /^dom/i.test(name))).toEqual([]);
  });

  it('types без dom', () => {
    const types = options().types ?? [];

    expect(types.length).toBeGreaterThan(0);
    expect(types.filter((name) => /dom/i.test(name))).toEqual([]);
  });
});

describe('tsconfig.json раннера web — программа клиента с DOM', () => {
  it('exclude пуст: унаследованный из общего скрыл бы клиент', () => {
    expect(config(EXAMPLE_WEB).exclude).toEqual([]);
  });

  it('include — клиент, DOM-помощники и общее, без сервера', () => {
    const include = config(EXAMPLE_WEB).include ?? [];

    expect(include).toContain('client');
    expect(include).toContain('view');
    expect(include).toContain('common');
    expect(include.filter((path) => path.includes('server'))).toEqual([]);
  });

  it('корневая программа исключает клиент раннера web, код вкладки панели живого прогона и web-svelte', () => {
    expect(config('tsconfig.json').exclude).toEqual([
      `${WEB_RUNNER}/client`,
      LIVE_PAGE,
      WEB_SVELTE,
      ...APP_BROWSER,
    ]);
  });
});

describe('tsconfig.json web-приложения — программа с DOM и Svelte', () => {
  const app = () =>
    config(WEB_APP) as Config & {
      compilerOptions?: { jsx?: string };
      contentMappers?: { package: string }[];
    };

  it('lib с DOM, типы svelte, jsx и разбор файлов .svelte', () => {
    expect(app().compilerOptions?.lib).toEqual([
      'ESNext',
      'DOM',
      'DOM.Iterable',
    ]);
    expect(app().compilerOptions?.types).toEqual(['bun', 'node', 'svelte']);
    expect(app().compilerOptions?.jsx).toBe('react-jsx');
    expect(app().contentMappers?.map((mapper) => mapper.package)).toEqual([
      '@sveltejs/ts-content-mapper',
    ]);
  });

  it('include берёт web-svelte, клиент и виды модулей, exclude пуст', () => {
    expect(app().include).toEqual([
      '../../../../web-svelte/src',
      'client',
      'page-kit',
      'smallest',
      'modules',
      'web-app-notes*.ts',
      '../../frontend/web-app-kit',
      '../../frontend/*/web-app',
    ]);
    expect(app().exclude).toEqual([]);
  });

  it('tslint проверяет программу с запуском разбора .svelte', () => {
    const scripts = (
      JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as {
        scripts: Record<string, string>;
      }
    ).scripts;

    expect(scripts.tslint).toContain(
      `tsc --noEmit --runExternalCode -p ${WEB_APP}`,
    );
  });
});

describe('tsconfig.json панели живого прогона — программа вкладки с DOM', () => {
  it('lib с DOM, include — весь каталог, exclude пуст', () => {
    const page = config(`${LIVE_PAGE}/tsconfig.json`);

    expect(page.compilerOptions?.lib).toContain('DOM');
    expect(page.include).toEqual(['.']);
    expect(page.exclude).toEqual([]);
  });

  it('tslint проверяет программу вкладки', () => {
    const scripts = (
      JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as {
        scripts: Record<string, string>;
      }
    ).scripts;

    expect(scripts.tslint).toContain(
      `tsc --noEmit -p ${LIVE_PAGE}/tsconfig.json`,
    );
  });
});

describe('общий tsconfig.json — браузерный клиент DevTools', () => {
  it('include содержит browser: клиент и раннер проверяются tsc', () => {
    expect(config('tsconfig.json').include ?? []).toContain('browser');
  });

  it('include по-прежнему содержит packages, checks и acceptance', () => {
    const include = config('tsconfig.json').include ?? [];

    for (const path of ['packages', 'checks', 'acceptance']) {
      expect(include).toContain(path);
    }
  });
});

import { describe, expect, it } from 'bun:test';
import { CoreImportScanner } from './core-import-scanner';
import { SourceFile } from './source-tree';

// Web-приложение учебного проекта: виды модулей (`frontend/<m>/web-app/`),
// общее видов (`frontend/web-app-kit/`) и раннер `web-app` едут в сборку для
// браузера; сервер (`server/`) — среда и компилятор видов.

const P = 'packages/example/src';
const APP = `${P}/runners/web-app`;
const VIEW = `${P}/frontend/todo/web-app/index.ts`;
const KIT = `${P}/frontend/web-app-kit/screen-model.ts`;
const CLIENT = `${APP}/client/web-app-client.ts`;
const MODULE = `${APP}/modules/faulty/index.ts`;
const SHELL = `${APP}/example-web-app.routes.ts`;
const SERVER = `${APP}/server/main.ts`;
const LEAVE = `${APP}/page-leave/leave-mark.ts`;
const BROWSER = [VIEW, KIT, CLIENT, MODULE, SHELL, LEAVE];

const scan = (text: string, path: string) =>
  CoreImportScanner.standard().scan([SourceFile.of(path, text)]);

describe('CoreImportScanner — web-приложение', () => {
  it('браузерная часть берёт вход страничного канала, адаптер и фреймворки', () => {
    const text = [
      "import { ModulePages } from 'dmg-ui/web-ui';",
      "import { svelteModule } from 'dmg-ui/web-svelte';",
      "import { mount } from 'svelte';",
      "import { createElement } from 'react';",
      "import { createRoot } from 'react-dom/client';",
    ].join('\n');

    for (const path of BROWSER) expect(scan(text, path)).toEqual([]);
  });

  it('браузерная часть не берёт среду и серверные входы', () => {
    for (const spec of [
      'node:fs',
      'bun:sqlite',
      'dmg-core/app',
      'dmg-ui/server',
      'svelte/compiler',
    ]) {
      for (const path of BROWSER) {
        expect(scan(`import { a } from '${spec}';`, path)).toHaveLength(1);
      }
    }
  });

  it('браузерная часть не берёт относительным путём сервер и чужие каналы', () => {
    expect(
      scan("import { a } from '../server/web-app-product';", CLIENT),
    ).toHaveLength(1);
    expect(
      scan("import { a } from '../../web/server/web-server';", CLIENT),
    ).toHaveLength(1);
    expect(scan("import { a } from '../../todo/chat';", VIEW)).toHaveLength(1);
  });

  it('папка входа берёт среду и valibot, но не сервер, клиент и пакет UI', () => {
    const SIGN_IN = `${APP}/sign-in/person-passes.ts`;

    expect(
      scan(
        "import { Database } from 'bun:sqlite';\nimport * as v from 'valibot';",
        SIGN_IN,
      ),
    ).toEqual([]);
    for (const spec of [
      '../server/page-server',
      '../client/main',
      'dmg-ui/web-ui',
      'svelte',
    ]) {
      expect(scan(`import { a } from '${spec}';`, SIGN_IN)).toHaveLength(1);
    }
  });

  it('браузерная часть не берёт папку входа', () => {
    expect(
      scan("import { a } from '../sign-in/person-passes';", CLIENT),
    ).toHaveLength(1);
  });

  it('сервер берёт среду и компилятор видов, но не клиента', () => {
    expect(
      scan(
        "import { join } from 'node:path';\nimport { compile } from 'svelte/compiler';",
        SERVER,
      ),
    ).toEqual([]);
    expect(scan("import { a } from '../client/main';", SERVER)).toHaveLength(1);
    expect(scan("import { a } from 'react';", SERVER)).toHaveLength(1);
  });
});

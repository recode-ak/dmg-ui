import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { PackageManifest } from './package-manifest';

const ROOT = resolve(import.meta.dir, '..');

const manifest = () => PackageManifest.read(ROOT);

describe('PackageManifest', () => {
  describe('корневой package.json', () => {
    it('ключи exports — вход, agent, chat-ui (и его testing), dmg-core (виды gen), example, graph, server, testing (и fixtures), text, tg-bot (его dev, live и testing), web-svelte, web-ui (его parts.css и testing)', () => {
      expect(Object.keys(manifest().exports()).sort()).toEqual([
        '.',
        './agent',
        './chat-ui',
        './chat-ui/testing',
        './dmg-core',
        './example',
        './graph',
        './server',
        './testing',
        './testing/fixtures',
        './text',
        './tg-bot',
        './tg-bot/dev',
        './tg-bot/live',
        './tg-bot/testing',
        './web-svelte',
        './web-ui',
        './web-ui/parts.css',
        './web-ui/testing',
      ]);
    });

    it('стили — вход пакета, и сборщик их не выбрасывает', () => {
      const { sideEffects } = JSON.parse(
        readFileSync(join(ROOT, 'package.json'), 'utf8'),
      ) as { sideEffects?: unknown };

      expect(manifest().exports()['./web-ui/parts.css']).toBe(
        './packages/web-ui/src/parts/parts.css',
      );
      expect(sideEffects).toEqual(['**/*.css']);
    });

    it('smoke-скрипт импортирует каждый вход из exports, кроме web-svelte и стилей, и ничего лишнего', () => {
      const script = readFileSync(
        join(ROOT, 'scripts/consumer-smoke.sh'),
        'utf8',
      );
      const imported = [
        ...script.matchAll(/^import \* as \w+ from '(dmg-ui[^']*)';$/gm),
      ]
        .map((match) => match[1])
        .sort();
      // `./web-svelte` — файлы `.svelte`: голый Bun скрипта их не исполняет,
      // без сборщика с компилятором вход не импортировать; `svelte` у
      // потребителя к тому же необязательна. Установку проверяет сборка
      // web-приложения продуктом. Стили не импортируются вовсе: скрипт смотрит,
      // что файл лёг в `node_modules`.
      const declared = Object.keys(manifest().exports())
        .filter((key) => key !== './web-svelte' && !key.endsWith('.css'))
        .map((key) => (key === '.' ? 'dmg-ui' : `dmg-ui/${key.slice(2)}`))
        .sort();

      expect(imported).toEqual(declared);
      for (const name of declared) {
        expect(script).toContain(`'${name}':`);
      }
    });

    it('состав входа dmg-ui/web-svelte — место модуля, адаптер и источник значением', () => {
      // Вход несёт `.svelte`, импортом под голым Bun его состав не снять.
      const index = readFileSync(
        join(ROOT, 'packages/web-svelte/src/index.ts'),
        'utf8',
      );
      const names = [...index.matchAll(/^export (?:type )?\{([^}]*)\}/gm)]
        .flatMap(([, list = '']) => list.split(','))
        .map((item) => item.trim().replace(/^default as /, ''))
        .filter((item) => item !== '');

      expect(names.sort()).toEqual([
        'MODULE_PLACE_LIMIT_MS',
        'MODULE_PLACE_TEXTS',
        'ModulePlace',
        'ModulePlaceProps',
        'ModulePlaceTexts',
        'ModuleViewProps',
        'sourceState',
        'svelteModule',
      ]);
    });

    it('smoke-скрипт собирает скрипт панели живого прогона: liveWalk и его начало', () => {
      const script = readFileSync(
        join(ROOT, 'scripts/consumer-smoke.sh'),
        'utf8',
      );

      expect(script).toContain('tgBotLive.liveWalk({');
      expect(script).toContain('// ../../testing/case/chat-label.ts');
    });

    it('состав входа dmg-ui — манифесты UI, места и вклады, адрес и адрес по данным выхода, проверка адреса кнопки-ссылки, логика, исполнитель экрана и действий уведомления, заметки экрана и уведомления', async () => {
      expect(Object.keys(await import('dmg-ui')).sort()).toEqual([
        'ActionInput',
        'Address',
        'AddressCodec',
        'AppCodeLoaders',
        'AppScreens',
        'Availability',
        'CodeLoader',
        'CodeLoaders',
        'DataPath',
        'DefText',
        'ExitAddress',
        'ExitTargets',
        'ExternalUrl',
        'FIELD_KINDS',
        'FIELD_LAYOUT_KEY',
        'FIELD_LONG_KEY',
        'FIELD_MARKED_KEY',
        'FIELD_SHOW_KEY',
        'FIELD_SKIP_KEY',
        'FIELD_SKIP_MAX',
        'FIELD_WHEN_KEY',
        'FORM_TEXTS',
        'FieldDate',
        'FieldDescription',
        'FieldInput',
        'HelpCards',
        'InputForm',
        'ModuleRegistries',
        'NotificationAction',
        'NotificationActions',
        'NotificationCode',
        'NotificationDef',
        'NotificationLink',
        'NotificationNote',
        'PlugAction',
        'PlugCode',
        'PlugDef',
        'PlugRefused',
        'PlugShow',
        'RefreshOn',
        'RefusalText',
        'ScreenAction',
        'ScreenCode',
        'ScreenDef',
        'ScreenExit',
        'ScreenHelp',
        'ScreenLocal',
        'ScreenLogic',
        'ScreenNote',
        'ScreenPreview',
        'ScreenRuntime',
        'SocketDef',
        'StoryDef',
        'StoryTree',
        'UiAppDef',
        'UiCompleteness',
        'UiIds',
        'UiModuleDef',
        'UiSetDef',
        'fieldLayout',
        'fieldLong',
        'fieldMarked',
        'fieldShow',
        'fieldSkip',
        'fieldWhen',
        'rowGroups',
      ]);
    });

    it('состав входа dmg-ui/dmg-core — поставщик видов gen с видами ui-module, story, screen, notification, socket и plug и листы запуска launch', async () => {
      const entry = await import('dmg-ui/dmg-core');

      expect(Object.keys(entry)).toEqual(['gen', 'launch']);
      expect(
        entry.launch.sheets.map((sheet) => [sheet.name, sheet.item]),
      ).toEqual([
        ['path-principles', 'channels'],
        ['voice-supplement', 'voice'],
        ['voice', 'voice'],
      ]);
      expect(entry.gen.kinds.map((kind) => kind.name)).toEqual([
        'ui-module',
        'story',
        'screen',
        'notification',
        'socket',
        'plug',
      ]);
    });

    it('состав входа dmg-ui/graph — поставщик графа и его виды', async () => {
      expect(Object.keys(await import('dmg-ui/graph'))).toEqual(
        expect.arrayContaining(['UiGraphProvider', 'UI_KINDS']),
      );
    });

    it('состав входа dmg-ui/server — сервер, уведомления, бэкенды вызова', async () => {
      expect(Object.keys(await import('dmg-ui/server'))).toEqual(
        expect.arrayContaining([
          'UiServer',
          'UiNotifier',
          'ApiAppDispatch',
          'ModuleApiDispatch',
          'RenderFlags',
          'RenderContexts',
        ]),
      );
    });

    it('поля dependencies нет', () => {
      expect(manifest().dependencies()).toEqual([]);
    });

    it('peerDependencies — ровно dmg-core, svelte и valibot', () => {
      expect([...manifest().peerDependencies()].sort()).toEqual([
        'dmg-core',
        'svelte',
        'valibot',
      ]);
    });

    it('необязательна только svelte: продукт без неё ставит пакет без предупреждения', () => {
      const { peerDependenciesMeta } = JSON.parse(
        readFileSync(join(ROOT, 'package.json'), 'utf8'),
      ) as { peerDependenciesMeta?: unknown };

      expect(peerDependenciesMeta).toEqual({ svelte: { optional: true } });
    });
  });

  describe('вход → каталог пакета', () => {
    const text = JSON.stringify({
      name: 'dmg-ui',
      exports: {
        '.': './packages/core/src/index.ts',
        './tg-bot': './packages/tg-bot/src/index.ts',
      },
    });

    it('имя входа собирается из имени пакета и ключа exports', () => {
      expect(PackageManifest.parse(text).entries()).toEqual({
        'dmg-ui': 'core',
        'dmg-ui/tg-bot': 'tg-bot',
      });
    });

    it('каталог цели входа — по exports', () => {
      expect(PackageManifest.parse(text).entryDirs()).toEqual({
        'dmg-ui': 'packages/core/src',
        'dmg-ui/tg-bot': 'packages/tg-bot/src',
      });
    });

    it('цель вне packages — исключение', () => {
      const bad = JSON.stringify({
        name: 'dmg-ui',
        exports: { '.': './src/index.ts' },
      });
      expect(() => PackageManifest.parse(bad).entries()).toThrow();
    });
  });
});

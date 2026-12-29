#!/usr/bin/env bash
# Проверка установки dmg-ui глазами потребителя: пустой проект, установка по
# спецификатору, состав `node_modules/dmg-ui` (поставка деревом выпуска,
# D-UI-170), импорт шестнадцати входов и сверка их с `exports`, запуск и tsc;
# поставщик `dmg-ui` в `providers`: `dmg-core gen` видит его шесть видов;
# страница на Svelte по разделу «Установка» гайда web-modules.md: tsc с content
# mapper проходит на верной пропе и называет неверную в своём `.svelte`.
# Сеть и ssh нужны, поэтому в `bun run check` скрипт не входит.
#
#   bun run smoke git+ssh://git@github.com/recode-ak/dmg-ui.git#v0.3.0
#   bun run smoke git+file:///путь/к/клону#v0.3.0
#
# Аргумент — спецификатор источника dmg-ui. dmg-core ставится той же командой
# (peer: Bun ищет его в npm и получает 404), тег — из devDependencies репо.
# Если спецификатор оканчивается на `#vX.Y.Z`, версия установленного dmg-ui
# обязана быть `X.Y.Z`: тег и `version` пакета не должны расходиться. Без такого
# тега (`#main`, `#v0.3.0-rc`, нет `#`) версия не сверяется — скрипт об этом пишет.
set -euo pipefail

if [ $# -ne 1 ]; then
  echo "usage: consumer-smoke.sh <спецификатор dmg-ui, например git+ssh://…#v0.3.0>" >&2
  exit 2
fi
SOURCE="$1"
EXPECTED_VERSION=""
if [[ "$SOURCE" =~ \#v([0-9]+\.[0-9]+\.[0-9]+)$ ]]; then
  EXPECTED_VERSION="${BASH_REMATCH[1]}"
else
  echo "smoke: версия не сверена (спецификатор без тега vX.Y.Z)"
fi
export EXPECTED_VERSION
PKG="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
CORE="$(jq -r '.devDependencies["dmg-core"]' "$PKG/package.json")"
case "$CORE" in
  git+*#v*) ;;
  *)
    echo "smoke: devDependencies.dmg-core не git-адрес с тегом: $CORE" >&2
    exit 1
    ;;
esac
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

echo "smoke: установка $SOURCE (dmg-core: $CORE)"
cd "$WORK"
cat >package.json <<'JSON'
{ "name": "consumer", "private": true, "type": "module" }
JSON
bun add valibot @valibot/to-json-schema "$CORE" "$SOURCE" >/dev/null
bun add -d typescript @types/bun >/dev/null

# Состав: Bun ставит из git всё дерево тега — тег стоит на коммите выпуска с
# деревом `bun pm pack` (D-132 `dmg-core`, D-UI-170). Теги до `v0.33.1` ставят
# всё дерево репо: на них проверка красная.
echo "smoke: состав node_modules/dmg-ui"
# `.bun-tag` — метка Bun у установки из git, не файл пакета.
TOP="$(cd node_modules/dmg-ui && find . -mindepth 1 -maxdepth 1 ! -name .bun-tag | sed 's|^\./||' | LC_ALL=C sort | paste -sd ' ')"
if [ "$TOP" != "CHANGELOG.md LICENSE README.md docs llms.txt package.json packages" ]; then
  echo "smoke: верхний уровень node_modules/dmg-ui — $TOP" >&2
  echo "smoke: ждали только поставку: CHANGELOG.md LICENSE README.md docs llms.txt package.json packages" >&2
  exit 1
fi
EXTRA="$(cd node_modules/dmg-ui && find packages -type f \( -name '*.test.ts' -o -path '*/__snapshots__/*' \) |
  grep -vE '^packages/example/|^packages/[^/]+/testing/[^/]+-story\.test\.ts$' || true)"
if [ -n "$EXTRA" ]; then
  echo "smoke: тесты вне учебного проекта и сценариев каналов в node_modules/dmg-ui:" >&2
  echo "$EXTRA" >&2
  exit 1
fi

cat >tsconfig.json <<'JSON'
{
  "compilerOptions": {
    "target": "ESNext",
    "module": "Preserve",
    "moduleResolution": "bundler",
    "allowImportingTsExtensions": true,
    "verbatimModuleSyntax": true,
    "noEmit": true,
    "strict": true,
    "skipLibCheck": false,
    "types": ["bun"]
  },
  "include": ["smoke.ts"]
}
JSON

cat >smoke.ts <<'TS'
import * as core from 'dmg-ui';
import * as agent from 'dmg-ui/agent';
import * as graph from 'dmg-ui/graph';
import * as server from 'dmg-ui/server';
import * as testing from 'dmg-ui/testing';
import * as text from 'dmg-ui/text';
import * as fixtures from 'dmg-ui/testing/fixtures';
import * as chatUi from 'dmg-ui/chat-ui';
import * as chatUiTesting from 'dmg-ui/chat-ui/testing';
import * as dmgCore from 'dmg-ui/dmg-core';
import * as example from 'dmg-ui/example';
import * as tgBot from 'dmg-ui/tg-bot';
import * as tgBotDev from 'dmg-ui/tg-bot/dev';
import * as tgBotLive from 'dmg-ui/tg-bot/live';
import * as tgBotTesting from 'dmg-ui/tg-bot/testing';
import * as webUi from 'dmg-ui/web-ui';
import * as webUiTesting from 'dmg-ui/web-ui/testing';

const entries: Record<string, object> = {
  'dmg-ui': core,
  'dmg-ui/agent': agent,
  'dmg-ui/graph': graph,
  'dmg-ui/server': server,
  'dmg-ui/testing': testing,
  'dmg-ui/text': text,
  'dmg-ui/testing/fixtures': fixtures,
  'dmg-ui/chat-ui': chatUi,
  'dmg-ui/chat-ui/testing': chatUiTesting,
  'dmg-ui/dmg-core': dmgCore,
  'dmg-ui/example': example,
  'dmg-ui/tg-bot': tgBot,
  'dmg-ui/tg-bot/dev': tgBotDev,
  'dmg-ui/tg-bot/live': tgBotLive,
  'dmg-ui/tg-bot/testing': tgBotTesting,
  'dmg-ui/web-ui': webUi,
  'dmg-ui/web-ui/testing': webUiTesting,
};
for (const [name, module] of Object.entries(entries)) {
  const count = Object.keys(module).length;
  if (count === 0) {
    console.error(`smoke: вход ${name} пуст`);
    process.exit(1);
  }
  console.log(`smoke: ${name} — ${count} экспортов`);
}

// Список выше держится руками: сверка с `exports` ловит вход, который пакет
// объявил, а smoke не проверяет, и наоборот.
const manifest = (await Bun.file('node_modules/dmg-ui/package.json').json()) as {
  version: string;
  exports: Record<string, unknown>;
};
// `./web-svelte` — файлы `.svelte`, голый Bun их не исполняет; стили не
// импортируются: у них проверяется только, что файл установлен.
const styles = Object.entries(manifest.exports).filter(([key]) => key.endsWith('.css'));
for (const [key, target] of styles) {
  if (!(await Bun.file(`node_modules/dmg-ui/${String(target).slice(2)}`).exists())) {
    console.error(`smoke: файла входа ${key} нет в node_modules/dmg-ui`);
    process.exit(1);
  }
}
const declared = Object.keys(manifest.exports)
  .filter((key) => key !== './web-svelte' && !key.endsWith('.css'))
  .map((key) => (key === '.' ? 'dmg-ui' : `dmg-ui/${key.slice(2)}`))
  .sort();
const checked = Object.keys(entries).sort();
if (declared.join() !== checked.join()) {
  console.error(`smoke: входы пакета [${declared.join(', ')}] ≠ проверяемым [${checked.join(', ')}]`);
  process.exit(1);
}
console.log(`smoke: установлен dmg-ui ${manifest.version}, входов ${checked.length}`);

// Скрипт панели живого прогона читает исходники кода вкладки из установленного
// пакета и переводит их транспилятором Bun: пропавший файл в `files` — здесь.
const script = tgBotLive.liveWalk({
  title: 'smoke',
  version: 1,
  steps: [{ who: 'anna', say: '/start' }],
});
const scriptHead = "(() => {\n'use strict';\n// ../../testing/case/chat-label.ts\n";
if (
  !script.startsWith(scriptHead) ||
  !script.includes('// ../../testing/case/chat-step-label.ts') ||
  !script.includes('// ./live-panel.ts')
) {
  console.error('smoke: liveWalk собрал не тот скрипт панели');
  process.exit(1);
}
console.log(`smoke: dmg-ui/tg-bot/live — скрипт панели ${script.length} знаков`);
const expected = process.env.EXPECTED_VERSION ?? '';
if (expected !== '' && manifest.version !== expected) {
  console.error(`smoke: версия установленного dmg-ui ${manifest.version} ≠ тегу ${expected}`);
  process.exit(1);
}
TS

echo "smoke: dmg-core gen (виды поставщика)"
mkdir -p .dmg
cat >.dmg/config.json <<'JSON'
{ "providers": ["dmg-ui"] }
JSON
# Без вида `gen` печатает список видов и выходит с кодом 1 — список и нужен.
kinds="$(bunx dmg-core gen 2>&1 </dev/null || true)"
for kind in ui-module story screen notification socket plug; do
  if ! grep -qE "^  $kind .* — dmg-ui$" <<<"$kinds"; then
    echo "smoke: dmg-core gen не видит вид $kind поставщика dmg-ui" >&2
    echo "$kinds" >&2
    exit 1
  fi
done

echo "smoke: bun run"
bun run smoke.ts
echo "smoke: tsc --noEmit"
bunx tsc --noEmit

echo "smoke: tsc --noEmit --runExternalCode (Svelte)"
# После проверок без Svelte: продукту без него ни `svelte`, ни mapper не нужны.
bun add svelte >/dev/null
bun add -d @sveltejs/ts-content-mapper >/dev/null
mkdir page
# Настройка из гайда; у mapper без `include` — иначе файлы пакета не покрыты.
cat >tsconfig.page.json <<'JSON'
{
  "compilerOptions": {
    "lib": ["ESNext", "DOM", "DOM.Iterable"],
    "target": "ESNext",
    "module": "Preserve",
    "moduleResolution": "bundler",
    "allowImportingTsExtensions": true,
    "verbatimModuleSyntax": true,
    "noEmit": true,
    "strict": true,
    "types": ["bun"]
  },
  "contentMappers": [{ "package": "@sveltejs/ts-content-mapper" }],
  "include": ["page"]
}
JSON
cat >page/Badge.svelte <<'SVELTE'
<script lang="ts">
  let { count }: { count: number } = $props();
</script>

<p>{count}</p>
SVELTE
cat >page/View.svelte <<'SVELTE'
<script lang="ts">
  import Badge from './Badge.svelte';
</script>

<Badge count={1} />
SVELTE
cat >page/module.ts <<'TS'
import { svelteModule } from 'dmg-ui/web-svelte';
import View from './View.svelte';

export const pageModule = svelteModule(View);
TS
bunx tsc -p tsconfig.page.json --noEmit --runExternalCode

# Проверка должна уметь падать: строка в числовую пропу своего `.svelte`.
sed -i 's|<Badge count={1} />|<Badge count="one" />|' page/View.svelte
if wrong="$(bunx tsc -p tsconfig.page.json --noEmit --runExternalCode 2>&1 </dev/null)"; then
  echo "smoke: tsc пропустил неверную пропу в page/View.svelte" >&2
  exit 1
fi
# Место — имя пропы (строка 5, колонка 8), и других ошибок нет.
EXPECTED_ERROR="page/View.svelte(5,8): error TS2322: Type 'string' is not assignable to type 'number'."
if [ "$wrong" != "$EXPECTED_ERROR" ]; then
  echo "smoke: ждали только ошибку о пропе count: $EXPECTED_ERROR" >&2
  echo "$wrong" >&2
  exit 1
fi
echo "smoke: ok"

# Страница из модулей — сборка и выкатка

**Назначение:** готовая сборка клиента страницы и порядок выкатки с ней: команды, откат и уборка старых сборок; сервер — [шаг 7](./web-modules-server.md#7-сервер).

---

## 8. Сборка

Из корня проекта, на закоммиченном коде:

```sh
bun src/runners/web-app/server/page.ts dist/page
```

Выйдет `dist/page/<коммит>.json`, его и читает `main.ts` без `--dev`. `dist/` впиши в `.gitignore`, а `"!!dist"` — в `files.includes` файла `biome.json`, иначе `bun run lint` краснеет на сборке: `init` ни того, ни другого не пишет.

- **Один файл на версию.** Первая строка — SHA-256 остального: обрезанный или правленый файл — отказ старта. Пишется атомарно.
- **Версия — коммит.** Он покрывает код, слова, цвета и lock-файл. Незакоммиченная правка в имя не попадает, поэтому при разработке — `--dev`.
- **Версия в имени** не даёт сборке нового выпуска затереть прежнюю: старый процесс может перезапуститься, а откат — вернуться.
- **Собирай и запускай из корня копии:** имена файлов страницы зависят от пути исходников относительно каталога запуска.

**Что внутри.** `pageAssets`: `Bun.build` с кусками по `import()`, `.svelte` — плагином `svelte-build.ts` в режиме рун, стили — `parts.css`, `sheets` (сначала `page.css`, затем `app.css`) и стили компонентов. Импорт `node:` или `bun:` в клиенте — отказ: сборка для браузера сама на нём не падает. На Vite путь не проверен.

## Выкатка

Сборка идёт до остановки, в отдельной копии: не удалась — прежний процесс работает дальше. Так же при неизвестном теге и правках в копии. Скрипт запускают из каталога приложения с тегом: `sh deploy.sh v1.2.0`. Имя процесса `library`, порт 3000 и pm2 — замени на свои.

Скрипт перезапускает уже заведённый процесс. Впервые собери страницу и заведи его из каталога приложения. С `--interpreter bun` pm2 не запускает `main.ts` с `await` верхнего уровня — заведённый так процесс сначала удали (`pm2 delete library`):

```sh
bun src/runners/web-app/server/page.ts dist/page &&
  pm2 start bun --name library --interpreter none --kill-timeout 15000 \
    -- src/runners/web-app/server/main.ts && pm2 save
```

```sh
#!/bin/sh
set -eu
TAG=$1
APP=$PWD
PAGE_TS=src/runners/web-app/server/page.ts
TMP=$(mktemp -d) # вне каталога приложения
STAGE=$TMP/stage
down= # непусто — процесс остановлен и ещё не поднят
cleanup() {
  git -C "$APP" worktree remove --force "$STAGE" 2>/dev/null || true
  rm -rf "$TMP"
  if [ -n "$down" ]; then
    echo "library остановлен. Повтори: sh $0 $TAG (прежнее: sh $0 $OLD)" >&2
  fi
}
trap cleanup EXIT
trap 'exit 1' HUP INT TERM

# Всё, что может упасть, — до pm2 stop: пока процесс работает.
git fetch --tags
git rev-parse --verify --quiet "$TAG^{commit}" >/dev/null || {
  echo "нет тега $TAG: опечатка или он не отправлен" >&2
  exit 1
}
dirty=$(git status --porcelain --untracked-files=no)
if [ -n "$dirty" ]; then
  printf 'в копии правки:\n%s\n' "$dirty" >&2
  exit 1
fi
git read-tree -n -m -u HEAD "$TAG" # неотслеживаемый файл на пути checkout
pm2 describe library >/dev/null   # процесс заведён
OLD=$(git rev-parse HEAD)
page= # на теге без page.ts (откат) сборки и ожидания /health нет
if git cat-file -e "$TAG:$PAGE_TS" 2>/dev/null; then
  page=1
  git worktree add --detach "$STAGE" "$TAG"
  (cd "$STAGE" && bun install --frozen-lockfile && bun "$PAGE_TS" "$APP/dist/page")
fi

down=1
pm2 stop library
git checkout --detach "$TAG"
bun install --frozen-lockfile
pm2 start library
down=

if [ -n "$page" ]; then
  curl -fsS --max-time 3 --retry 30 --retry-delay 1 --retry-connrefused \
    http://127.0.0.1:3000/health
  # Старые сборки — только после 200: остаются нынешняя и прежняя.
  NEW=$(git rev-parse HEAD)
  if [ "$OLD" != "$NEW" ]; then
    find dist/page -type f ! -name "$NEW.json" ! -name "$OLD.json" -delete
  fi
fi
```

- **Первый выпуск со страницей** идёт прежним скриптом выкатки, а он о сборке не знает: возьми скрипт из нового тега (`git fetch --tags && git show v1.2.0:deploy.sh > /tmp/deploy.sh && sh /tmp/deploy.sh v1.2.0`) или собери отдельным шагом до выкатки. После отката на тег без `deploy.sh` — так же.
- **`dist/` в `.gitignore` — до первой выкатки со страницей:** иначе после сорванной выкатки или отката копия приложения «не чистая».
- **`/health` не ответил** — скрипт кончается с ошибкой, старые сборки целы: откат — тем же скриптом с прежним тегом.

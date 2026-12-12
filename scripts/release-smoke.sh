#!/usr/bin/env bash
# smoke по коммиту выпуска из закоммиченного HEAD — до тега (D-UI-170):
# `dmg-core release-tree` строит коммит с деревом `bun pm pack`, он уходит
# тегом `v<version>` во временный голый репо, smoke ставит его по
# `git+file://…#v<version>` — состав, входы, версия против тега. Ветки и теги
# репо пакета не трогаются; правка до коммита здесь не видна.
#
#   bun run smoke:release
set -euo pipefail

PKG="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
# Версия — из HEAD, как и дерево выпуска: незакоммиченный подъём не в счёт.
VERSION="$(git -C "$PKG" show HEAD:package.json | jq -r .version)"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

cd "$PKG"
RELEASE="$(bunx dmg-core release-tree </dev/null)"
bunx dmg-core release-tree --verify "$RELEASE" </dev/null >/dev/null
echo "smoke:release: коммит выпуска ${RELEASE:0:12} из HEAD $(git rev-parse --short HEAD), тег v$VERSION — во временном репо"
git init -q --bare "$WORK/release.git"
git push -q "$WORK/release.git" "$RELEASE:refs/tags/v$VERSION"
bash "$PKG/scripts/consumer-smoke.sh" "git+file://$WORK/release.git#v$VERSION"

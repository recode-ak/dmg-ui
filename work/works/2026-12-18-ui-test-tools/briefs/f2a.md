# Бриф Ф2а — примеры вклада и превью на экране сервиса (R-54 п. 1, DISC-UI-82)

Комната работы (Opus): tech-lead `core`, platform-architect, test-designer, security-auditor. План — [plan.md](../plan.md) «Ф2а»; проверка плана — находки 9, 16.

## 1. Цель и режим

У вклада есть примеры, как у экрана. Превью экрана сервиса с примером вклада показывает настоящий вклад: тексты по данным примера, кнопки вариантов с доступностью кода вклада. Режим — новое поведение, TDD, по одному; новая форма объявления — каркас целиком.

## 2. Границы

- Def и граф: `core/src/manifest/plug-def.ts`, `plug-def.types.ts`; `core/src/graph/ui-nodes.ts`, `ui-props.ts`, `ui-props.types.ts` (имена примеров у узла вклада); `core/src/graph/rules/examples-by-schema.rule.ts` (UI-20).
- Превью: `core/src/runtime/plug-unit.ts` (показ по частям примера без `load`), `screen-unit.ts` (кадр примера с подменёнными данными), `screen-preview.ts`, `screen-preview.types.ts`; запись по пути — новое рядом с `DataPath` (`core/src/manifest/data-path.ts`): у `DataPath` есть чтение и схема пути, записи нет; `core/testing/preview/example-preview.ts` — `screen`.
- Учебный проект: примеры у `TasksSectionPlugDef`, `AccountSectionPlugDef`; снимки — `example-dialog-views.test.ts`.
- Места правки: `grep -rn "\.examples\b" packages --include=*.ts | grep -v test`.
- Не трогаем: уведомление, CH-01 (Ф2б); `load` вклада; `ReadStub.answerShow`; страницу (тот же вид); UI-26.

## 3. Было → станет

| Было | Станет |
|---|---|
| примеров у вклада нет | `examples?`; у Def — `{}`; в графе — `examples` у узла вклада всегда |
| в примере сервиса — литерал условного вклада без кнопок | показ настоящего вклада на пути `at`, кнопки — действия набора |

## 4. Что уже есть

- `ScreenPreview.screen` (`screen-preview.ts:61`), `ScreenUnit.exampleFrame` (`screen-unit.ts:231`), `ExampleCheck.find`/`value`.
- `PlugUnit.show` — `PlugShow.of(def, parts, judge)` после `load`; `PlugUnit.availability(action, ctx, readOnly)` (`plug-unit.ts:126`, `:196`). Новый метод рядом берёт части из примера: копии сборки нет.
- `SocketAt` — `def.sockets` `{ socket, at }`; `DataPath.schema(схема, путь)` — узел JSON Schema по пути (решает «список или одно»).
- Проба (журнал): показ `tasksSection` в примере `profileSummary` даёт действия его вариантов.

## 5. Контракты

```ts
/** Пример вклада: `given` и `take` — по схемам места, `data` — по схеме вклада. */
type PlugExampleSpec = {
  readonly label: string;
  readonly description: string;
  readonly given: unknown;
  readonly data: unknown;
  readonly take?: unknown;
};
// PlugSpec.examples?; PlugDef.examples: Readonly<Record<string, PlugExampleSpec>>
// NormalizedPlug.examples, UiPlugProps.examples: readonly string[]
type PlugSample = { readonly plug: AnyPlugDef; readonly example: string }; // вход `dmg-ui`
ScreenPreview.screen(def, example, context, plug?: PlugSample): Promise<InstanceView>
ExamplePreview.screen(def, example, plug?: PlugSample): Promise<string>
```

**Путь места** (находка 9):

- узел схемы данных хозяина по `at` — массив, значение на пути — `[показ]`: только этот вклад, литералы других вкладов уходят;
- иначе — `показ`;
- путь в примере отсутствует, родитель — объект: ставится;
- родителя нет — `CodeDefect` «пример <х> экрана <э>: нет пути <at>».

Итог сверяется схемой данных хозяина, как пример (`ExampleCheck`).

**Показ:** `PlugShow.of` по частям примера (сверены: `given` — `socket.given`, `data` — `plug.data`, `take` — `socket.take`), доступность — `PlugUnit.availability` с контекстом рендера превью и его `readOnly`.

| Неверное объявление | Отказ |
|---|---|
| `data`/`given`/`take` примера не по схеме; `take` у места без `take` | UI-20 `<id вклада>: пример <имя> не по схеме <data\|given\|take>: …`; превью — `CodeDefect` с вкладом и примером |
| у хозяина нет места вклада | `CodeDefect` «Экран <э>: нет места <м> вклада <в>» |
| нет примера вклада | `CodeDefect` (`ExampleCheck.find`) |
| вклад не из набора превью | бросок загрузчика кода |

## 6. Сохраняемое поведение

Превью без `plug` — прежнее, снимки репо не меняются; литерал условного вклада в примере сервиса законен.

## 7. Случаи

`ScreenPreview` (учебные `profileSummary`, `tasksSection`; сцены `UiScene` — для одиночного поля и чужих видов вариантов):

1. Список (`sections`) — показ один, тексты по данным примера; в виде — действия вариантов.
2. Доступность — из кода вклада: на пределе открытых задач `add` отключён (`withinOpenLimit`).
3. Контекст `readOnly` — решения вклада отключены текстом ядра.
4. Варианты `link` (ссылка по данным) и `go` — в показе по `PlugShow.variant`; `go` без адреса не зовётся.
5. Поле места одиночное — значением; путь отсутствует у примера — ставится; родителя нет — бросок.
6. Два вклада одного места в наборе — в превью только названный.
7. Хозяин без места вклада; пример не по схеме — бросок с именами.
8. Доступность кода вклада, читающая субъекта, при контексте без субъекта — как у экрана: то, что вернёт код (бросок кода — `CodeDefect` превью).

Def (`plug-def.test.ts`): `examples` по умолчанию `{}`; нормализация — имена. UI-20 (`examples-by-schema.rule.test.ts`): `data`, `given`, `take` — по нарушению; `take` у места без `take` — нарушение; по схеме — нет.

Снимок учебного проекта (`example-dialog-views.test.ts`): `profileSummary` × каждый пример `tasksSection`, `accountSection` — ожидаемый вид: «📋 Мои задачи», «Открытых задач: N», кнопки «✅ Выполнить все», «➕ Добавить задачу».

Не повторяем `PlugShow.of` и доступность кода (их тесты). **Мутации:** да.

## 8. Критерии приёмки фазы

- Случаи 1–8, Def, UI-20 — красные до кода, зелёные после.
- Снимки учебного проекта новые, старые не меняются.
- `bun run check` зелёный.
- `dmg-core docs gen --check`: состояние учебного проекта меняется только `examples` у вкладов.
- Проба на копии школы (`tsc`) — без новых ошибок.

## 9. Документы

Поиск: `grep -rn "условн.* вклад\|пример.* вклад\|examples" docs --include=*.md`.

- `guides/service-module.md` § 5 — пример вклада и превью на хозяине вместо литерала.
- `reference/testing.md` — строки «Код вклада», «Примеры и снимки»; `story-screen-notification-run.md` — «Примеры».
- Каталог правил — UI-20 (вклад).
- D-UI-205 «Примеры вклада и превью на хозяине» — одним коммитом с кодом.
- DISC-UI-82 — закрыть.
- CHANGELOG.

## 10. Данные, Доступ

- **Данные** — нет.
- **Доступ** (security-auditor): в граф — только имена примеров; чувствительное в превью — то, что дал автор примера, как у экрана; подстановку держит UI-44. Нового входа нет.

## 11–12. Платформа, комнаты

Не покрыто — нет. Эта комната, по одному: Def → UI-20 → путь → показ → превью → учебный проект → документы.

## 13. Решено без человека

- Хозяина называет тест, перебора хозяев в превью нет — platform-architect; перебор — в CH-01 (Ф2б).
- Список на пути — только этот вклад (без литералов соседей) — platform-architect: снимок — один вклад. Переиграть — дописывать в конец.

## 14. Сдача

(до ревью; «Отступления:» и «Пробелы:» обязательны — DOC-16)

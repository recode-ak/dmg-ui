# Агент в боте

**Назначение:** как подключить разговор с агентом `dmg-core/agent` к боту: объявление `AgentUi.define`, вход `/agent`, реестры кода и представлений, тексты и что увидит человек.

Образец целиком — пример с агентом: [набор](../../packages/example/src/platform/ui/example-agent-ui.set.ts), [приложение UI](../../packages/example/src/runners/tg-agent/example-agent.ui-app.ts), [реестры](../../packages/example/src/runners/tg-agent/example-agent-views.ts) и [сквозной тест](../../packages/example/src/runners/tg-agent/agent-world.test.ts). Пример идёт на поддельной модели и живого запуска не имеет.

---

## 1. Домен

| Откуда | Что |
|---|---|
| `dmg-core/agent` | `AgentManifest`, `AgentModuleDef`, `AgentProvider` |
| `dmg-core/agent/app` | `createAgentModule`, `OperationTools`, `TalkMemoryRepo`, `QuestionJsonRepo`, порты `AgentModel`, `TalkRepo`, `QuestionRepo`, `ToolSet` |
| `dmg-ui/agent` | `AgentUi`, `agentCodes`, `agentChatViews` |
| `dmg-core/app` | `ModuleFactory`; `User` в коде ниже — тип пользователя проекта, `this` — его сборка с полем `api` |

```ts
export const Manifest = AgentManifest.define({
  operations: [ListTasksUcDef],
  places: { tasks: 'Список задач' },
});
```

Паспорт называет, что агенту открыть и куда ведут ответы. `AgentModuleDef` — в `AppDef.modules`, исполнение — фабрикой модуля в сборке приложения:

```ts
const operations = new OperationTools<User>({
  app: ProjectAppDef,
  manifest: Manifest,
  api: () => this.api,
});
const agent: ModuleFactory<User> = {
  def: AgentModuleDef,
  create: (deps) =>
    createAgentModule<User>({
      ...deps,
      model,
      prompt: 'Ты помощник по задачам. Отвечай коротко.',
      manifest: Manifest,
      sets: [operations],
      asker: () => ({ timeZone: 'Asia/Almaty' }),
      limits: { perMonth: 1000, timeZone: 'Asia/Almaty' },
      talks: new TalkMemoryRepo(),
      questions: new QuestionJsonRepo(join(dataDir, 'agent-questions.json')),
    }),
};
```

- **`sets` с `OperationTools`.** Паспорт сам операций не открывает: без набора всё собирается, а агент отвечает без данных. Поля выхода с меткой `F.sensitive` модель получает как `[redacted]`.
- **`model`** — адаптер к модели (`AgentModel`); в тестах `ScriptedAgentModel` из `dmg-core/testing`.
- **`prompt`** — роль и манера агента словами продукта; пустой — отказ сборки.
- **`asker`** — кто спрашивает: пояс и, по желанию, имя; они уходят модели.
- **`limits`** — расход в месяц на всех (`perMonth`, в единицах `cost` модели) и пояс суток; `perDay` и `history` — по желанию.
- **`talks`** — где лежат разговоры: `TalkMemoryRepo` забывает их при перезапуске.
- **`questions`** — журнал вопросов без текстов: исход и цена.

**Граф.** В поставщики входа графа — `new AgentProvider(ProjectAppDef, Manifest)`: без него связей агента с операциями и правила `AGT-02` в графе нет, а `arch:check` остаётся зелёным.

Образец сборки — учебное приложение `dmg-core/testing/example-agent`.

## 2. Объявление

```ts
export const Agent = AgentUi.define({
  agent: Manifest,
  places: {
    tasks: {
      label: 'Мои задачи',
      story: () => PlanTasksStoryDef,
      address: () => TaskListScreenDef.at({ page: 0 }),
    },
  },
});
```

Из объявления выходят UI-модуль `agent` (`Agent.module`), сторис «Спросить агента» (`Agent.story`), вход (`Agent.entry`) и экран разговора.

- **Места** — ровно те, что в паспорте: лишнее и недостающее — ошибка типа и бросок `define`. В паспорте называй только места, которые есть во всех приложениях с агентом: иначе ответ посоветует экран, которого нет. `label` — подпись кнопки, `address` — старт сторис `story` с параметрами. Оба — функции: меню продукта само может вести к агенту.
- **Тексты** — `texts: { invitation?, failed?, changed? }` поверх текстов пакета; пустой текст — бросок. `failed` показывают и пределы расхода, и перерыв.
- **Один `AgentUi` на набор.** Все приложения набора берут один объект: два объявления в наборе — `UiIds: повтор id`.
- **`suppliedBy: 'dmg-ui'`** стоит у модуля сам: файлов модуля в проекте нет, и `docs gen` их не ищет.

## 3. Приложение и бот

| Куда | Что |
|---|---|
| `UiSetDef.modules` | `Agent.module` |
| `UiAppDef.stories` | `Agent.story` |
| `UiAppDef.entries` | `agent: Agent.entry` |
| точки входа | `{ entry: 'agent', via: TELEGRAM_VIA.menu, key: 'agent' }` — команда `/agent` с текстом ([Telegram](./telegram.md#5-точки-входа-и-меню)) |
| `AppCodeLoaders` | `agentCodes(Agent)` |
| `AppChatViews` | `agentChatViews(Agent)` |

- **Граф.** Та же точка входа — в `ChatGraphProvider` (`apps[].entryPoints`): без неё `arch:check` даёт CH-02.
- **Приём без ожидания.** Ответ модели долог: апдейт отдают в `receive`, не дожидаясь обещания ([подача апдейтов](./telegram.md#3-подача-апдейтов-и-подлинность)).

**Приложение без сторис места.** Экрана места в приложении нет — кнопки места нет: под ответом только «Выйти». Сам ответ не меняется, поэтому модель может сослаться на то, чего человеку не открыть.

**Страничного канала у агента нет.** Представлений страницы модуль не поставляет: `AppPageViews.ofSet` на наборе с агентом не собрать (UI-06). `AppPageViews.of(app, …)` приложения без сторис агента собирается.

## 4. Что видит человек

| Ситуация | Что видит |
|---|---|
| `/agent вопрос` | ответ новым сообщением и «Выйти» |
| `/agent` | приглашение и «Выйти»; следующий текст — вопрос |
| следующий текст | новый ответ; прежний остаётся без кнопок |
| агент назвал место | кнопка места и «Выйти»; по кнопке — экран места с «Назад» обратно к ответу |
| «Выйти» или `/cancel` | начало бота; разговор забыт |
| `/start` и другие команды входов | их экран; текст агенту не идёт |
| `/help` | справка со строкой `/cancel`; агент слушает дальше |
| модель не ответила | текст неудачи и «Выйти»; неудачный обмен в разговор не входит |
| разговор изменился, пока шёл ответ | просьба спросить ещё раз |
| вопрос длиннее 2000 знаков | замечание о длине; агент слушает дальше |
| ответ длиннее предела канала | обрезан (в Telegram — 4096) |
| человека нет в приложении | «Вызов не разрешён»; модель не зовётся |

## 5. Что сказать человеку и чего ждать

- **Переписка остаётся в чате.** «Выйти» забывает разговор у агента, а не сообщения в Telegram.
- **После «Выйти» текст берёт экран бота.** Вопрос, набранный вдогонку, уйдёт не агенту: в учебном примере из него получится задача.
- **Где вопроса и ответа нет:** в снимках бесед, записях наблюдателя и логе приложения — это держит сквозной тест. Разговор хранит домен (`TalkRepo`).

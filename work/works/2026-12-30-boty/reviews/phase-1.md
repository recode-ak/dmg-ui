# Ревью фазы 1: отметка начатого дела в снимке

Комната-проверка, 2026-12-30. Предмет — `6ffc06bf`, `af8e8bca` от `ecfb9587`. Шляпы: reviewer, platform-architect. Запуски — в отдельных копиях.

## Вердикт: принять с правками

Главное держится на настоящем `kill -9`: одиночное нажатие и повтор того же апдейта второго дела не дают ни на экране, ни на шаге, ни в уведомлении. Блокирующих находок нет.

| Специалист | Вердикт |
|---|---|
| **reviewer** | принять с правками — Н1, Н2 (решение), Н3, Н4 |
| **platform-architect** | согласен: порт внутренний, ключи снимка необязательные, версия прежняя; откат проверен кодом `v0.66.1` |

## Находки

Пути без каталога — в `packages/chat-ui/src/conversation/`.

### Н1. warning — «✅ Отправить» нажато дважды до падения: повтор второго апдейта исполняет дело
`conversation-outcomes.ts`, `conflict`; `conversation-input.ts`, шаг `send`. У экрана кнопки прежнего показа после проверки дела не исполняют (`checked.to`), у шага такой защиты нет.
**Воспроизведение** (сцена `conversation-deed-mark.test.ts`): `filled()`, падение посреди `send`, подъём, затем `send` с `id: 'a'` и та же ссылка с `id: 'b'`. После `a` дел 0 и слова о записи, после `b` дел 1. Одинаково при дошедшем и потерянном показе. Человек, не дождавшись ответа, жмёт второй раз — случай обычный; оба апдейта мессенджер пришлёт снова.
Ключ запроса прежний, поэтому хранилище повторов, пережившее перезапуск, второе дело отсечёт; хранилище в памяти — нет.
**Правка:** после слов о записи ссылки прежнего шага ведут к шагу, а не к отправке; исполняет только кнопка нового показа. Тест — этот сценарий.

### Н2. warning — то же у кнопки уведомления
`conversation-notices.ts:131-138`. Первый повтор говорит «Записалось ли, неизвестно…» и снимает отметку, второй исполняет: в сценарии с `kill -9` вызовов 2. Слов человек перед вторым нажатием не видел. Spec («следующее нажатие исполняет») этого случая не различает, поэтому решает tech-lead.
**Правка, на выбор:** вместе со словами перевыпустить ссылку кнопки правкой сообщения; или принять и назвать в D-UI-267, «Цена».

### Н3. warning — документы спорят с решением
- `docs/roadmap/debt.md`, DEBT-UI-18: «действие может исполниться дважды» падение посреди дела описывает как открытое. Сузить до остатка: сорвавшаяся запись снимка и Н1, Н2.
- `docs/decisions.md`, D-UI-245: «Признак в снимок не пишется» — без «Уточнено: D-UI-267» (у D-UI-266 оно есть).

### Н4. warning — тесты К1 без зуба
- `conversation-deed-mark.test.ts`, `test.each` с «Назад», отменой, текстом и номером: на экране `start` нет ни строк, ни «Назад»-дела. Мутанты «номер мимо `actual`» и «`pressLive` мимо `actual`» его не роняют: их ловят только прежние тесты о несвежем виде и сомнении, без подъёма из снимка. Правка: экран со строкой-делом, `back` с `uc` и `endAction`.
- `conversation-screens.ts`, `during`: мутант «бросок снимает сомнение» (`try/finally`) выжил, 1589 pass. Автор пробел назвал; нужен тест — это утверждение D-UI-267.

### Н5. nit
- `conversation-outcomes.ts`: `calls()` вставлен между JSDoc метода `isLink` и самим методом.
- `conversation-screens.ts`, `LiveScreen.doubt`: «в снимок не идёт» — уже идёт.
- `conversations.ts`, док узла: «Снимок пишется после сигнала…» — без записи до дела.
- `conflict`: действия в свежем виде уже нет — шаг без слов о записи, а сомнение снято; исход известен (`unsure: false`) — слова всё равно «неизвестно». Прочитано, не запускалось.
- Экран перечитан, пока пишется отметка: дела нет, «Экран обновился.», нужно нажать ещё раз. Безопасно; окно равно времени записи снимка. Запущено с перечитыванием, вызванным из порта `begun`.
- `phase-1.md`: из 50 мутантов названы 46 и 3; пятидесятый — «отсеяно типами».

## Падение `kill -9` (вопрос 3)

Два процесса на одних файлах, `kill -9` по своему pid, пока дело не ответило. Два варианта: до исполнения и после. Число — вызовы дела всего, первый — у упавшего процесса.

| Место | Повтор того же апдейта | Затем прежняя кнопка |
|---|---|---|
| экран | 1, проверка | 1, проверка (и третий раз) |
| кнопка строки | 1, проверка | 1, проверка |
| шаг ввода из одного поля | 1, слова о записи и шаг | не нажималась: ввод текстом; отмена показывает список, запись видна |
| уведомление | 1, слова о записи | 2 — так и задумано |
| уведомление, два разных апдейта | 1, слова о записи | 2 — Н2 |

На `v0.66.1` повтор того же апдейта давал 2 на экране, строке, шаге и в уведомлении (вариант «до исполнения»).

## Откат на `v0.66.1` (вопрос 4)

Старый код запущен на снимках нового после того же падения. Снимок читается, ошибок в логе нет. Экран, строка, шаг: дела нет — «Экран обновился.» или «Данные изменились…» и шаг; держит пустой `shown`. Уведомление исполняет второй раз, как и раньше. Совпадает со строкой «Откат» D-UI-267.

## Остальные вопросы

- **Порядок записи.** Отметка пишется до вызова, мимо очереди; мутанты «без записи» на экране и в уведомлении убиты.
- **Снятие отметки.** Ответ возвращает прежнее сомнение, бросок оставляет.
- **`id` вне снимка.** Повтор локального, вопроса, текста, `/start`, входа и `/back` — сам по себе и ждущим за делом: каждый действует один раз, лишнего дела нет.
- **Новые ожидания прежних тестов** (`conversation-silent-press`, `conversation-wizard-outcomes`) — следствие сохранённого сомнения и spec, не подгонка.

## Проверено

- **Запуском:** `bun run check` на `af8e8bca` — код 0, 10908 тестов; таблицы выше; Н1, Н2; двойное нажатие на экране, разговоре, шаге с выходом и «Да» — второго дела нет; пять ручных мутантов.
- **Чтением:** остальной код фазы, документы, `calls` против условий ядра.
- **Не проверено:** живой Telegram; «Да» вопроса внутри ввода после падения; зависшее хранилище.

## Дефекты до правки

Н1 и Н2 — остаток прежнего: `v0.66.1` исполнял второй раз уже на первом повторе. Новых дефектов, не связанных с фазой, не найдено.

## Повторная проверка

2026-12-30, коммит `c61690de`, круг — только он. **Принято; П1 — внести или назвать остатком, П2 — по желанию.**

### П1. warning — перезапуск после первого повтора снова даёт прежней кнопке дело
`conversation-screens.ts`, `resent`: в снимок не идёт, а сомнение первый повтор уже снял.
**Воспроизведение** (`kill -9` посреди «✅ Отправить», мастер «Запланировать»): новый процесс получил первый повтор — вызовов 1, слова о записи, снимок записан; ещё один процесс получил второй повтор той же кнопки — вызовов 2, задача создана снова. Так же в сцене теста у «Да» вопроса ввода. Второе падение не обязательно: хватит обычного перезапуска, если прежняя кнопка осталась в чате или её апдейт ещё не принят. Упал до записи снимка первого повтора — защита держится.
**Правка:** необязательный `resent` в `LiveScreenJson` рядом с `doubt`: схема, `toJSON` (живой и не поднятый экран), `wake`. Примерено: около 8 строк, вызовов 1, `packages/chat-ui` и `packages/tg-bot` — 4178 pass, `tsc` чист. Слова тогда «Экран обновился.»; чтобы остались слова о записи, хранить и `unsure`. Не чинить — назвать в «Цене» D-UI-267.

### П2. nit — слова в `conflict`
Обе ветки верны. Пропавшее действие: слова о записи, затем шаг (запущено с подменённым видом). Известный исход: «Данные изменились…» (прочитано); при живом вводе почти недостижим — `executed` ввод отбрасывает. Тест нужен один, на пропавшее действие: дело само убирает его из вида, случай обычный.

### Что держится
| Проверка | Итог |
|---|---|
| «Отправить» и «Да», четыре повтора прежней кнопки, показ дошёл и потерян | дел 0 |
| То же с `kill -9`, три повтора подряд, до и после исполнения | вызов 1; кнопка нового показа — с первого раза |
| Показ первого повтора не дошёл | прежняя кнопка — 0, новая — 1 |
| Кнопка нового показа сразу после ещё одного подъёма | исполняет один раз |
| Правка поля после проверки | шаги идут, отправка — один раз |
| Отказ «неизвестно» без падения | человек не заперт: и прежняя, и новая кнопка повторяют отправку, как на `v0.66.1` |

- **`distrusts`** не ослаблен: `revision` без `screen` есть только у новой записи `wizard`, а до правки её ревизии не было; `action`, `local`, `row`, `confirm` несут оба ключа. Прочитано.
- **Откат.** `v0.66.1` читает снимок с `revision` у записи `wizard`, ошибок в логе нет. Первый повтор — «Данные изменились…» и шаг, второй исполняет дело, как там и было.
- **Н2–Н5** внесены по сути; остаток Н2 назван в D-UI-267 и DEBT-UI-18.
- **Проще — нет.** Примерил сравнение ревизии кнопки с ревизией ввода, без `resent`: на 5 строк меньше и перезапуск переживает, но падает «проверка переводит черновик: «Отправить» срабатывает с первого раза» — меняет принятое поведение.

Не проверено: живой Telegram; полный `bun run check` не повторялся.

## Приложение: сценарий с `kill -9`

Узел кладётся в `packages/chat-ui/src/conversation/zz-kill-node.ts`, запускающий — куда угодно: `bun kill-run.ts <копия> [<копия второго процесса>]`.

```ts
// Узел бесед в отдельном процессе: хранилище, чат, задачи и счётчик дел — в файлах <dir>.
// bun zz-kill-node.ts <dir> '<шаги JSON>'; шаг {hang:'before'|'after'} — следующее дело не отвечает.
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { Trace, UseCaseDef } from 'dmg-core';
import { AwaitingBus, MemoryLogger, testUuid } from 'dmg-core/testing';
import { CreateTaskUcDef, ExampleApp, TaskEvents } from 'dmg-core/testing/example';
import { UiAppDef } from 'dmg-ui';
import { ExampleDialogUiAppDef, ExampleUiSetDef, exampleCodes, exampleDialogViews, TaskCardScreenDef, TaskListScreenDef } from 'dmg-ui/example';
import { ApiAppDispatch, UiServer } from 'dmg-ui/server';
import { MemoryUiObserver } from 'dmg-ui/testing';
import { T0 } from 'dmg-ui/testing/fixtures';
import { MemoryMessenger } from '../../testing';
import { PlainText } from '../message/plain-text';
import { Conversations } from './conversations';

const [dir, raw] = process.argv.slice(2) as [string, string];
mkdirSync(`${dir}/data`, { recursive: true });
const A = testUuid(1);
const DEEDS = ['completeTask', 'createTask', 'completeTasks'];
const say = (x: object) => process.stdout.write(`${JSON.stringify(x)}\n`);
const bus = new AwaitingBus();
const example = new ExampleApp({ mode: 'test', dataDir: `${dir}/data`, users: [A] } as never, { bus, logger: new MemoryLogger(), clock: () => T0 } as never);
const inner = new ApiAppDispatch(example.api);
let hang: string | undefined;
let counting = false;
const dispatch = { dispatch: async (request: any) => {
  const deed = counting && DEEDS.includes(request.uc.name);
  if (!deed) return inner.dispatch(request);
  appendFileSync(`${dir}/deeds.log`, `${request.uc.name} ${request.trace?.requestId ?? ''}\n`);
  const how = hang; hang = undefined;
  if (how === undefined) return inner.dispatch(request);
  if (how === 'after') { const r = await inner.dispatch(request); if (!r.ok) say({ inner: r }); }
  say({ hung: how });
  return new Promise<never>(() => {});
} };
const server = new UiServer({ set: ExampleUiSetDef, dispatch: dispatch as never, context: { bus, logger: new MemoryLogger() } });
let taskId: string;
if (existsSync(`${dir}/task`)) taskId = readFileSync(`${dir}/task`, 'utf8');
else {
  const trace = Trace.fromRequest({ requestId: 'r-api-1' });
  const caller = await example.callers.resolve(A, trace);
  if (!caller.ok) throw new Error('caller');
  const c = await example.api.dispatchByName('todo', UseCaseDef.commandOf(CreateTaskUcDef, { title: 'Хлеб' }), caller.value, trace);
  if (!c.ok) throw new Error(JSON.stringify(c));
  taskId = (c.value as any).taskId;
  await bus.delivered();
  writeFileSync(`${dir}/task`, taskId);
}
const app = UiAppDef.define({ name: 'exampleDialogCard', label: 'П', description: 'П.', set: ExampleUiSetDef, channel: ExampleDialogUiAppDef.channel, stories: [], entries: {
  start: { label: 'Мои задачи', description: 'С.', address: TaskListScreenDef.at({ page: 0 }) },
  card: { label: 'Задача', description: 'К.', address: TaskCardScreenDef.at({ taskId }) },
} });
const messenger = MemoryMessenger.editing() as any;
const chat = `${dir}/chat.json`;
if (existsSync(chat)) for (const e of JSON.parse(readFileSync(chat, 'utf8'))) {
  messenger.journal.push(e);
  if (e.op === 'sent') { messenger.shown += 1; messenger.owners.set(e.handle, e.peer); }
}
const push = messenger.journal.push.bind(messenger.journal);
messenger.journal.push = (...x: unknown[]) => { const n = push(...x); writeFileSync(chat, JSON.stringify(messenger.journal)); return n; };
const file = `${dir}/peer.json`;
const store = {
  load: async () => existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : undefined,
  save: async (_: string, s: unknown) => { writeFileSync(`${file}.tmp`, JSON.stringify(s)); renameSync(`${file}.tmp`, file); },
};
const logger = new MemoryLogger();
const run = existsSync(`${dir}/run`) ? Number(readFileSync(`${dir}/run`, 'utf8')) + 1 : 1;
writeFileSync(`${dir}/run`, String(run));
let epoch = 0;
const node = new Conversations({ app, codes: exampleCodes({}, app), server, views: exampleDialogViews(app), observer: new MemoryUiObserver(), messenger, store, logger,
  people: async () => A, peers: async () => 'p', callers: example.callers,
  places: { place: async () => ({ locale: 'ru-RU', timeZone: 'Asia/Oral' }) }, epochs: () => `e${run}${String(++epoch).padStart(3, '0')}` } as never);
const refOf = (label: string) => {
  for (const l of [...messenger.chat('p')].reverse()) { const o = l.message.options.find((x: any) => x.label.includes(label)); if (o && !l.retired) return o.ref; }
  throw new Error(`нет «${label}»: ${JSON.stringify(messenger.chat('p').at(-1))}`);
};
const refs: Record<string, string> = existsSync(`${dir}/refs`) ? JSON.parse(readFileSync(`${dir}/refs`, 'utf8')) : {};
let n = 0;
const deeds = () => existsSync(`${dir}/deeds.log`) ? readFileSync(`${dir}/deeds.log`, 'utf8').trim().split('\n').length : 0;
counting = true;
for (const step of JSON.parse(raw)) {
  if (step.hang) { hang = step.hang; continue; }
  if (step.notify) { say({ notify: await node.deliver({ notification: 'exampleUi/todo/taskAssigned', recipient: A, data: { title: 'Хлеб' }, links: [], actions: [{ name: 'complete', input: { taskId }, reply: 'Задача «Хлеб» выполнена.' }], cause: { event: TaskEvents.assigned.name, eventId: 'e-1' }, trace: Trace.fromEvent({ eventId: 'e-1', correlationId: 'r' }).toJSON() } as never) }); continue; }
  const id = step.id ?? `u${run}-${++n}`;
  const from = messenger.journal.length;
  let body: any;
  if (step.press) { const ref = refs[step.as ?? ''] ?? refOf(step.press); if (step.as) { refs[step.as] = ref; writeFileSync(`${dir}/refs`, JSON.stringify(refs)); } body = { kind: 'press', ref, press: `q${run}-${n}` }; }
  else if (step.enter) body = { kind: 'enter', entry: step.enter };
  else if (step.text) body = { kind: 'text', text: step.text };
  else body = { kind: step.kind };
  await node.receive({ id, peer: 'p', sender: 's', ...body } as never);
  await node.settled();
  say({ step: JSON.stringify(step), deeds: deeds(), said: messenger.journal.slice(from).flatMap((e: any) => e.op === 'answered' ? (e.text ? [`>${e.text}`] : []) : e.op === 'sent' || e.op === 'edited' ? [`${PlainText.of(e.message.text)} [${e.message.options.map((o: any) => o.label).join('|')}]`] : []) });
}
const bad = logger.records.filter((r: any) => r.level === 'error' || r.level === 'warn').map((r: any) => r.message);
say({ end: true, bad });
process.exit(0);
```

```ts
// bun kill-run.ts <node-dir нового кода> [<node-dir второго процесса>]
import { mkdtempSync, existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
const [first, second = first] = process.argv.slice(2) as [string, string?] as string[];
const P = 'packages/chat-ui/src/conversation/zz-kill-node.ts';
const play = async (root: string, dir: string, steps: unknown[]) => {
  const p = Bun.spawn(['bun', P, dir, JSON.stringify(steps)], { cwd: root, stdin: 'ignore', stdout: 'pipe', stderr: 'pipe' });
  let buf = '';
  const guard = setTimeout(() => p.kill(9), 20000);
  for await (const c of p.stdout) {
    buf += new TextDecoder().decode(c);
    if (buf.includes('"hung"')) { process.kill(p.pid, 'SIGKILL'); await p.exited; console.log(`  -- kill -9 ${p.pid}: signal ${p.signalCode}`); break; }
  }
  clearTimeout(guard);
  if (p.signalCode === null) { await p.exited; const e = await new Response(p.stderr).text(); if (p.exitCode !== 0) console.log('  EXIT', p.exitCode, e.slice(0, 600)); }
  for (const l of buf.trim().split('\n')) if (l) { const o = JSON.parse(l); console.log('  ', o.step ? `${o.step} дел=${o.deeds} ${JSON.stringify(o.said)}` : l); }
};
const CASES: [string, unknown[], (how: string) => [unknown[], unknown[]]][] = [
  ['экран', [], (h) => [[{ enter: 'card' }, { hang: h }, { press: 'Выполнить', as: 'd', id: 'dead' }], [{ press: 'x', as: 'd', id: 'dead' }, { press: 'x', as: 'd' }, { press: 'x', as: 'd' }, { enter: 'card' }]]],
  ['номер строки/строка', [], (h) => [[{ enter: 'start' }, { hang: h }, { press: '✅', as: 'd', id: 'dead' }], [{ press: 'x', as: 'd', id: 'dead' }, { press: 'x', as: 'd' }]]],
  ['шаг', [], (h) => [[{ enter: 'start' }, { press: 'Создать' }, { hang: h }, { text: 'Молоко', id: 'dead' }], [{ text: 'Молоко', id: 'dead' }, { kind: 'cancel' }]]],
  ['уведомление', [], (h) => [[{ enter: 'start' }, { notify: 1 }, { hang: h }, { press: 'Выполнить', as: 'd', id: 'dead' }], [{ press: 'x', as: 'd', id: 'dead' }, { press: 'x', as: 'd' }]]],
  ['уведомление: два нажатия до падения, оба повторены', [], (h) => [[{ enter: 'start' }, { notify: 1 }, { hang: h }, { press: 'Выполнить', as: 'd', id: 'dead' }], [{ press: 'x', as: 'd', id: 'dead' }, { press: 'x', as: 'd', id: 'dead2' }]]],
];
for (const how of ['before', 'after']) for (const [name, , of] of CASES) {
  const dir = mkdtempSync(`${process.env.OUT ?? tmpdir()}/k-`);
  const [a, b] = of(how);
  console.log(`=== ${name}, падение ${how === 'before' ? 'до исполнения' : 'после исполнения'} дела`);
  await play(first, dir, a);
  const s = existsSync(`${dir}/peer.json`) ? JSON.parse(readFileSync(`${dir}/peer.json`, 'utf8')) : {};
  console.log('   снимок: doubt', JSON.stringify(s.screen?.doubt), 'begun', s.refs?.filter((r: any) => r.begun).length, 'dead в seen', s.seen?.includes('dead'), 'ввод', s.draft !== undefined);
  await play(second, dir, b);
}
```

# Страница из модулей — вход через Telegram

**Назначение:** настоящий вход на странице на `page-server.ts`: что скопировать, как пройти вход на подставном Telegram, что сделать до выкатки; начало — [Страница из модулей](./web-modules.md), сервер — [шаг 7](./web-modules-server.md#7-сервер), выход — [Вход и выход](./web-modules-leave.md).

---

Человек нажал «Войти», подтвердил в Telegram и вернулся туда, где был; не вышло — страница говорит почему и что нажать. Пропуск живёт 90 дней после последнего открытия, «Выйти» удаляет его и закрывает соединения.

## 1. Что взять

Вдобавок к [шагу 7](./web-modules-server.md#7-сервер). Свои в этих папках — слова (`sign-in/sign-in-words.const.ts`) и `page-leave/leave-paths.const.ts`, прочее не правь.

```sh
FROM=node_modules/dmg-ui/packages/example/src
cp -r $FROM/runners/web-app/{sign-in,sign-in-stand,page-leave} src/runners/web-app/
rm src/runners/web-app/{sign-in,sign-in-stand,page-leave}/*.test.ts
```

`page-leave` нужна клиенту с «Выйти» — [Вход и выход](./web-modules-leave.md). `sign-in-stand` — подставной Telegram.

## 2. Сервер и кнопка

Настоящий Telegram `http://localhost` не принимает, поэтому разрабатывают на подставном. Добавь в `main.ts` из шага 7 (на своём домене так нельзя — раздел 4):

```ts
import { mkdirSync } from 'node:fs';
import { PersonPasses } from '../sign-in/person-passes';
import { SIGN_IN_WORDS } from '../sign-in/sign-in-words.const';
import { PERSON, startStand } from '../sign-in-stand/telegram-stand';

// до `servePage`; `known` — id в Telegram → uuid человека приложения
const known = new Map([[PERSON.id, '00000000-0000-4000-8000-000000000001']]);
const users = new Set(known.values());
const client = { id: '42', secret: 'stand-secret' };
const stand = await startStand({ ...client, redirect: [] });
mkdirSync(resolve('passes'), { recursive: true }); // впиши в `.gitignore`
const personPasses = PersonPasses.open(resolve('passes/person-passes.db'));

// поле `servePage`
signIn: {
  clientId: client.id,
  clientSecret: client.secret,
  passes: personPasses,
  words: SIGN_IN_WORDS,
  telegram: stand.origin,
  person: async ({ id }) => {
    const uuid = known.get(id);
    return uuid === undefined ? { kind: 'unknown' } : { kind: 'known', uuid };
  },
},

// после `servePage`: порт известен только теперь
stand.redirect = server.origins.map((origin) => `${origin}/_enter/back`);
```

`callers.resolve` теперь различает вошедшего и гостя: пропуск из `passes` — гость, `ok(users.has(uuid) ? new UserCaller<AppUser>({ uuid, hasRole: () => false }) : new GuestCaller<AppUser>())`.

Кнопка — обычная форма `POST /_enter`: страница уходит в Telegram целиком. Для пробы — в `header` файла `client/Shell.svelte`, слово — `telegram: 'Войти через Telegram'` в `shell-texts.const.ts` (и `'telegram'` в тип у `satisfies`):

```svelte
<form method="post" action="/_enter">
  <button type="submit" class="dmg-alt">{SHELL_WORDS.telegram}</button>
</form>
```

**Проверка.** Запусти сервер, открой `http://localhost:3000`, нажми кнопку, на странице подставного — «Войти как Анна Тестова». Вернулся на то же место; в консоли строка `sign-in: вход` с `"why":"done"`, а `/_me` отвечает `"who":"user"`. Имя в шапке, «Выйти» и кнопку под «Войди, чтобы открыть» даёт клиент из [Входа и выхода](./web-modules-leave.md); образец — [Shell.svelte](../../packages/example/src/runners/web-app/client/Shell.svelte). Точка входа `client/main-telegram.ts` — только учебного приложения, где рядом есть вход учебными кнопками.

**Ссылка из сообщения Telegram** открывается во встроенном браузере Telegram, и вход оттуда не возвращается (D-UI-285; отказ видели на iPhone, на Android не проверено). `Shell.svelte` учебного приложения гостю там вместо кнопки даёт ссылку в обычный браузер. Свой каркас берёт образец из `page-kit`; слова — свои (`openSafari`, `openBrowser`, `inBrowser`, `outsideHow`):

```ts
const exit = new TelegramExit(window);
exit.way; // пусто — обычный браузер; 'safari', 'browser' — ссылка; 'menu' — только словами
exit.address(); // `href` ссылки; читай заново при нажатии, без `target`
```

Адреса для iPhone и Android прочитаны в исходниках Telegram, на телефоне не проверены. Локальный http — всегда `'menu'`.

## 3. Что за приложением

Типы — [sign-in.types.ts](../../packages/example/src/runners/web-app/sign-in/sign-in.types.ts).

- **`person`** получает `id`, `name` (до 256 знаков) и `username` (`null` — ника нет, поля нет — не прислан). Ответ: `known` с `uuid` (нового человека заводи здесь же), `unknown` — не пускаем, `busy` — сервис людей молчит. Дольше 10 с — тоже `busy`, бросок — «ошибка у нас».
- **Слова** правь **в файле** `sign-in-words.const.ts`: строку «Откроется Telegram…» клиент берёт оттуда, а не из `signIn.words`. `unknown` замени на свои; «Читать можно и без входа» в `busy` закрытое приложение убирает.
- **У исхода `unknown`** кнопки «Войти ещё раз» нет намеренно: тот же аккаунт получит тот же ответ. Выход со страницы — «Открыть приложение».
- **Пропуска** — SQLite-файл `0600`, самого пропуска в нём нет; каталог должен существовать. Держи отдельным каталогом и **не в бэкап**: старый снимок вернёт пропуска, закрытые выходом. Рядом бывает `-journal`. Чужой замок файл ждёт 1 с.
- **Отозвать** (человека исключили, телефон потерян): сначала свои данные, потом `personPasses.forgetPerson(uuid)`, потом `server.recheck()`. `recheck` спрашивает пропуска, а не `person`, и закрывает соединения без пропуска; зови в процессе сервера. Снимаются все устройства человека.
- **Вход поверх живого входа** снимает прежний пропуск сразу, а его соединения закрываются через 2 с: другие вкладки успевают прийти с новым.
- **Отзыв посреди входа** (`forgetPerson`, пока `person` отвечает) пропуска не выдаёт — исход `busy`; отзыв из другого процесса вход не видит.
- **«Назад» после входа** и повторный ответ в Telegram ведут на «Вход уже закончен…», кнопка открывает корень, а не прежнее место.
- **Отказ.** Настоящий Telegram при отказе не возвращает: человек остаётся на его странице. Кнопка «Отказаться» — только у подставного.
- **Старт отказывает:** `telegram` вместе с `origin` или не на петле; пустые `clientId` или `clientSecret`; под HTTPS имя cookie пропуска без `__Host-`.
- **Лог** — исход, шаг, статус, код OAuth и миллисекунды; имени, кода и токенов в нём нет.

## 4. До выкатки

`sign-in-stand/` и `main.ts` выше — не образец для выкатки: подставной впускает любого, кто нажал.

**BotFather.** Открой его мини-приложение (кнопка **Open**), выбери бота: **Login Widget** → **Switch to OpenID Connect Login** → в **Redirect URIs** добавь `https://<домен>/_enter/back`, совпадение точное; **Trusted Origins** оставь пустым. Там же — Client ID и Client Secret: читай их из окружения.

**Сервер.** Убери `telegram` и подставной; `servePage({ origin: 'https://<домен>', … })`, имя cookie — с `__Host-`. Часы — по NTP: токен живёт 30 с.

**Повторённое нажатие.** Отсев повторов ядра (`AppContext.replay`) в каркасе живёт в памяти: после перезапуска или выкатки нажатие, повторённое с тем же `requestId`, исполнится второй раз. Нужен свой `ReplayStore` на диске: у каждого процесса свой каталог, в бэкап он не идёт. Проба на стенде 2026-12-30: перезапуск с памятью — две записи, с файловым хранилищем — одна. Порт — `node_modules/dmg-core/docs/reference/transport.md`, «Отсев повторов».

**Прокси** (сервер слушает только `127.0.0.1`). Действующие настройки живого nginx прочитаны, строки по этому списку на нём ещё не запускались.

- В журнале доступа нет строки запроса `/_enter/back` **и `Referer`**: в адресе одноразовый код, а при исходе «уже закончен» и на отказе самого прокси он не погашен. Все ответы обработчика этого адреса несут `Referrer-Policy: no-referrer` (400, 413 и 431 от самого Bun и другой путь сюда не входят), но если ответил прокси (429, 502), заголовка нет: браузер остаётся на адресе с кодом и может послать его в `Referer` следующих запросов.
- `error_log`: nginx пишет адрес целиком, в том числе когда срабатывает предел, — этому месту `crit` или закрытый файл.
- Свои отказы прокси уводит с адреса с кодом на слова приложения, код в `Location` не переносит: у `/_enter/back` 429 → `303` на `/_enter/out?why=busy`, 502 и 504 → `303` на `/_enter/out?why=ours`; у `POST /_enter` 429 → тоже на `busy`. На `/_enter/out` предела нет.
- Предел частоты по адресу на `/_enter`, `/_enter/back`, `/_guest` с запасом на класс за одним адресом: в nginx — `burst` вместе с `nodelay`, без него запросы встают в очередь. 5 в секунду и `burst` 40 — оценка, не замер.
- У `/_guest` счётчик свой: его зовёт каждое открытие страницы. Отказ первому гостю даёт «Сейчас недоступно» с кнопкой «Повторить», сама страница не повторяет; клиенту из `smallest` так отвечает любой отказ, не только первому.
- От 50 одновременных возвратов предел частоты защищает слабо: нужен ещё предел одновременных на `/_enter/back` с одного адреса (`limit_conn`, 30 — оценка). От нескольких адресов сразу это не спасает.
- Ответа `/_enter/back` ждать дольше 30 с.
- `/_socket` — отдельным местом со сроком молчания от 120 с: сервер шлёт ping после тишины (замер на Bun при `idleTimeout: 60` — через 44 с).
- HTTPS с HSTS для поддоменов; поддомены — только свои.

Несколько процессов сервера: каждый знает только свои соединения и обмены — выход закрывает свои, `recheck()` зови в каждом.

## Чего не знаем

- Настоящий Telegram пройден пробой, а не этим кодом; Firefox, Safari, HTTPS на своём домене и nginx вживую — не проверено.
- Пройдено пробой 2027-01-01 по HTTPS: вход из Chrome на Android и на iPhone 16 Pro (iOS 26.6.2) со значка «Домой» — Telegram вернул в приложение. Другие модели, версии iOS и браузер по умолчанию не Safari — не проверены: вернёт в другой браузер — человек увидит «начат в другом браузере».
- «Открыть в Safari» из браузера Telegram на iPhone нажать было не на чем: iPhone для проверок больше нет. Не сработает — остаются слова про меню на том же экране.
- Что присылает Telegram без ника, даёт ли он после выхода выбрать другой аккаунт, сколько живёт код.

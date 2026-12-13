import { describe, expect, test } from 'bun:test';
import { testUuid, useTempDir } from 'dmg-core/testing';
import { FORM_TEXTS } from 'dmg-ui';
import type { PageViewState } from 'dmg-ui/web-ui';
import type {
  FormModel,
  RegionModel,
  RowBlockModel,
} from '../../../frontend/web-kit/region-model.types';
import { HELP_TEXTS } from '../../../frontend/web-kit/view-texts.const';
import {
  ASSIGNED_ID,
  CARD_ID,
  FollowAssignedStoryDef,
  LIST_ID,
  MainMenuScreenDef,
  TaskListScreenDef,
} from '../../../platform/ui';
import { ExamplePagesUiAppDef } from '../example-pages.ui-app';
import {
  exampleWorld,
  openTab,
  personOf,
  settle,
  TOKEN_ANNA,
  TOKEN_BORIS,
  taskIdOf,
} from '../testing/example-world';
import { RegionFrame } from './region-frame';

// Модель области — то, что видит человек: пометки, приглушение, строки,
// формы, «держать прежний показ при переходе». Чистая функция состояния
// области (`RegionFrame.next`), без DOM. Состояния — настоящего клиента над
// сервером в памяти; варианты (перечитывание, обрыв, ожидаемый итог) —
// копии состояния с нужным полем, как их выдаёт клиент.

const tmp = useTempDir('example-web-region-');

const OFFLINE = 'Нет связи — переподключаемся';
const EXPECTING = 'Ждём ответа…';
const REFRESHING = 'Обновляется…';
const LOADING = 'Загрузка…';

/** Признаки «включено» кнопок блоков строк. */
const blocksOf = (blocks: readonly RowBlockModel[]): boolean[] =>
  blocks.flatMap((block) =>
    block.rows.flatMap((row) => row.map((button) => button.enabled)),
  );

/** Все признаки «управление включено» тела: строки и их кнопки, перетаскивание, зона, действия, формы, блоки строк. */
const controls = (model: RegionModel): boolean[] => {
  const body = model.body;
  if (body === undefined) return [];
  switch (body.kind) {
    case 'list':
      return [
        ...body.rows.flatMap((row) => [
          row.openable,
          row.selectable,
          ...row.buttons.map((button) => button.enabled),
        ]),
        ...body.actions.map((action) => action.enabled),
        ...body.forms.flatMap((form) => [form.enabled, form.available]),
        ...blocksOf(body.blocks),
      ];
    case 'card':
      return [
        body.draggable,
        body.dropEnabled,
        ...body.actions.map((action) => action.enabled),
        ...body.forms.flatMap((form) => [form.enabled, form.available]),
        ...blocksOf(body.blocks),
      ];
    case 'assigned':
      return [
        ...body.rows.flatMap((row) => [
          row.openable,
          row.selectable,
          ...row.buttons.map((button) => button.enabled),
        ]),
        ...body.actions.map((action) => action.enabled),
      ];
    case 'profile':
      return body.sections.flatMap((section) => [
        ...section.actions.map((action) => action.enabled),
        ...section.forms.flatMap((form) => [form.enabled, form.available]),
      ]);
    case 'menu':
      return [
        ...body.actions.map((action) => action.enabled),
        ...body.forms.flatMap((form) => [form.enabled, form.available]),
        ...blocksOf(body.blocks),
      ];
    case 'user':
      return [];
  }
};

/** Anna с задачами `titles` (по умолчанию три) и открытой карточкой «Хлеб»; кадры списка и карточки. */
const world = async (titles = ['Хлеб', 'Молоко', 'Сыр']) => {
  const w = exampleWorld(tmp().path);
  const a = await openTab(w, TOKEN_ANNA, 'a');
  await a.client.route('/');
  for (const title of titles) {
    await a.client.submit('main', 'create', { title });
  }
  await a.client.submit('main', 'open', { taskId: taskIdOf(a, 'Хлеб') });
  await settle(w, a);
  return { w, a, frame: new RegionFrame() };
};

const empty: PageViewState = { status: 'empty', refreshing: false, issues: [] };

describe('RegionFrame — пустая область и первая загрузка', () => {
  test('пустая область: пометок нет, тела нет, не приглушена', () => {
    const model = new RegionFrame().next(empty);

    expect(model).toMatchObject({ status: 'empty', marks: [], busy: false });
    expect(model.body).toBeUndefined();
    expect(model.retry).toBe(false);
  });

  test('пустая область с заметкой — только заметка', () => {
    const model = new RegionFrame().next({
      ...empty,
      note: 'Страница не найдена',
    });

    expect(model.note).toBe('Страница не найдена');
    expect(model.body).toBeUndefined();
    expect(model.marks).toEqual([]);
  });

  test('первая загрузка: одна пометка «Загрузка…», тела нет, экран — по адресу цели', () => {
    const model = new RegionFrame().next({
      status: 'loading',
      address: { screen: LIST_ID, params: { page: 0 } },
      refreshing: false,
      issues: [],
    });

    expect(model).toMatchObject({
      status: 'loading',
      screen: LIST_ID,
      marks: [LOADING],
    });
    expect(model.body).toBeUndefined();
  });
});

describe('RegionFrame — готовый вид', () => {
  test('список: тело, ревизия, подпись экрана; пометок нет, не приглушена', async () => {
    const { a, frame } = await world();
    const state = a.client.region('main');

    const model = frame.next(state);

    expect(model).toMatchObject({
      status: 'ready',
      screen: LIST_ID,
      title: 'Мои задачи',
      marks: [],
      busy: false,
      revision: state.view?.revision,
    });
    expect(model.body?.kind).toBe('list');
    expect(controls(model).some(Boolean)).toBe(true);
  });

  test('карточка в соседней области: тело карточки', async () => {
    const { a, frame } = await world();

    const model = frame.next(a.client.region('side'));

    expect(model).toMatchObject({ status: 'ready', screen: CARD_ID });
    expect(model.body?.kind).toBe('card');
  });

  test('«Назначенные мне» — тело assigned', async () => {
    const { w, a, frame } = await world();
    const b = await openTab(w, TOKEN_BORIS, 'b');
    await b.client.route('/assigned');
    await settle(w, a, b);

    const model = frame.next(b.client.region('main'));

    expect(model).toMatchObject({
      screen: ASSIGNED_ID,
      title: 'Назначенные мне',
    });
    expect(model.body?.kind).toBe('assigned');
  });

  test('модель — данные JSON: круг через JSON ничего не меняет', async () => {
    const { a, frame } = await world();

    for (const region of ['main', 'side'] as const) {
      const model = frame.next(a.client.region(region));

      expect(JSON.parse(JSON.stringify(model))).toEqual(model);
    }
  });

  test('следующая модель не меняет прежнюю', async () => {
    const { a, frame } = await world();
    const first = frame.next(a.client.region('main'));
    const snapshot = JSON.stringify(first);

    frame.next({ ...a.client.region('main'), stale: 'offline' });

    expect(JSON.stringify(first)).toBe(snapshot);
  });
});

describe('RegionFrame — пометки и приглушение', () => {
  test('перечитывание: «Обновляется…», вид прежний, управление включено', async () => {
    const { a, frame } = await world();
    const ready = frame.next(a.client.region('main'));

    const model = frame.next({ ...a.client.region('main'), refreshing: true });

    expect(model.marks).toEqual([REFRESHING]);
    expect(model.busy).toBe(false);
    expect(model.body).toEqual(ready.body);
  });

  test('нет связи: пометка, область приглушена, всё управление и перетаскивание отключены', async () => {
    const { a, frame } = await world();

    for (const region of ['main', 'side'] as const) {
      const model = frame.next({
        ...a.client.region(region),
        stale: 'offline',
      });

      expect(model.marks).toEqual([OFFLINE]);
      expect(model.busy).toBe(true);
      expect(controls(model).length).toBeGreaterThan(0);
      expect(controls(model).every((enabled) => !enabled)).toBe(true);
    }
  });

  test('устарел по ревизии — не обрыв: пометки нет', async () => {
    const { a, frame } = await world();

    const model = frame.next({ ...a.client.region('main'), stale: 'revision' });

    expect(model.marks).not.toContain(OFFLINE);
  });

  test('ожидаемый итог: «Ждём ответа…», приглушена, данные — итог, управление отключено', async () => {
    const { a, frame } = await world();
    const state = a.client.region('side');
    const view = state.view;
    if (view === undefined) throw new Error('нет вида карточки');
    const done = { ...(view.data as object), status: 'done' };

    const model = frame.next({
      ...state,
      expected: true,
      view: { ...view, data: done },
    });

    expect(model.marks).toEqual([EXPECTING]);
    expect(model.busy).toBe(true);
    expect(model.body).toMatchObject({ kind: 'card', done: true });
    expect(controls(model).every((enabled) => !enabled)).toBe(true);
  });
});

describe('RegionFrame — ссылка тела (D-UI-168)', () => {
  const USER_ID = 'exampleUi/users/userCard';

  test('нет связи и ожидание итога: тело приглушено, ссылка остаётся с адресом — на сервер она не идёт', async () => {
    const { w, a, frame } = await world();
    const anna = personOf('anna').uuid;
    await a.client.openLink({ screen: USER_ID, params: { userId: anna } });
    await settle(w, a);
    const state = a.client.region('side');
    const links = [
      {
        label: 'Страница пользователя',
        href: `https://example.org/users/${anna}`,
      },
    ];

    expect(frame.next(state).body).toMatchObject({ kind: 'user', links });
    for (const marks of [{ stale: 'offline' }, { expected: true }] as const) {
      const model = frame.next({ ...state, ...marks });

      expect(model.busy).toBe(true);
      expect(model.body).toMatchObject({ kind: 'user', links });
    }
  });

  test('загрузка другого экрана: прежнее тело приглушено, его ссылка остаётся с адресом', async () => {
    const { w, a, frame } = await world();
    const anna = personOf('anna').uuid;
    await a.client.openLink({ screen: USER_ID, params: { userId: anna } });
    await settle(w, a);
    frame.next(a.client.region('side'));

    const model = frame.next({
      status: 'loading',
      address: { screen: CARD_ID, params: { taskId: testUuid(5) } },
      refreshing: false,
      issues: [],
    });

    expect(model.marks).toEqual([LOADING]);
    expect(model.busy).toBe(true);
    expect(model.body).toMatchObject({
      kind: 'user',
      links: [
        {
          label: 'Страница пользователя',
          href: `https://example.org/users/${anna}`,
        },
      ],
    });
  });
});

describe('RegionFrame — отказ', () => {
  const missing = { screen: CARD_ID, params: { taskId: testUuid(9) } };

  test('экран не открылся: текст отказа и «Повторить», тела нет', async () => {
    const { a, frame } = await world();
    await a.client.openLink(missing);
    const state = a.client.region('side');

    const model = frame.next(state);

    expect(state.view?.status).toBe('refused');
    expect(model.status).toBe('refused');
    expect(model.retry).toBe(true);
    expect(model.refusal).toBe(state.view?.refusal?.text);
    expect(model.refusal).toBeTruthy();
    expect(model.body).toBeUndefined();
  });

  test('«Повторить» есть только у отказа', async () => {
    const { a, frame } = await world();

    expect(frame.next(a.client.region('main')).retry).toBe(false);
    expect(frame.next(empty).retry).toBe(false);
  });
});

describe('RegionFrame — переход: держать прежний показ', () => {
  const toCard = (id: string): PageViewState => ({
    status: 'loading',
    address: { screen: CARD_ID, params: { taskId: id } },
    refreshing: false,
    issues: [],
  });

  test('готовый вид → загрузка другого экрана: прежнее тело сохранено, приглушено, пометка «Загрузка…», экран — по адресу цели', async () => {
    const { a, frame } = await world();
    const before = frame.next(a.client.region('main'));

    const model = frame.next(toCard(testUuid(5)));

    expect(model.status).toBe('loading');
    expect(model.screen).toBe(CARD_ID);
    expect(model.marks).toEqual([LOADING]);
    expect(model.busy).toBe(true);
    expect(model.body?.kind).toBe('list');
    if (model.body?.kind === 'list' && before.body?.kind === 'list') {
      expect(model.body.rows.map((row) => row.uuid)).toEqual(
        before.body.rows.map((row) => row.uuid),
      );
    }
  });

  test('прежнее тело в загрузке — без управления: жест не уйдёт по виду экрана, которого уже нет', async () => {
    const { a, frame } = await world();
    frame.next(a.client.region('main'));

    const model = frame.next(toCard(testUuid(5)));

    expect(controls(model).length).toBeGreaterThan(0);
    expect(controls(model).every((enabled) => !enabled)).toBe(true);
  });

  test('загрузка после пустой области — прежнего тела нет', async () => {
    const { a, frame } = await world();
    frame.next(a.client.region('main'));
    frame.next(empty);

    const model = frame.next(toCard(testUuid(5)));

    expect(model.marks).toEqual([LOADING]);
    expect(model.body).toBeUndefined();
  });

  test('пустая область сбрасывает прежний показ', async () => {
    const { a, frame } = await world();
    frame.next(a.client.region('side'));

    expect(frame.next(empty).body).toBeUndefined();
  });

  test('новый готовый вид заменяет прежнее тело и снимает пометку', async () => {
    const { a, frame } = await world();
    frame.next(a.client.region('main'));
    frame.next(toCard(testUuid(5)));

    const model = frame.next(a.client.region('side'));

    expect(model.marks).toEqual([]);
    expect(model.busy).toBe(false);
    expect(model.body?.kind).toBe('card');
  });

  test('у каждой области свой кадр: загрузка в одной не держит показ другой', async () => {
    const { a } = await world();
    const main = new RegionFrame();
    const side = new RegionFrame();
    main.next(a.client.region('main'));

    const model = side.next(toCard(testUuid(5)));

    expect(model.body).toBeUndefined();
  });
});

describe('RegionFrame — что переносится из состояния', () => {
  test('подтверждение: действие, подпись и описание', async () => {
    const { a, frame } = await world();
    await a.client.local('main', 'toggle', { taskId: taskIdOf(a, 'Хлеб') });
    await a.client.submit('main', 'completeSelected', {});
    const state = a.client.region('main');

    const model = frame.next(state);

    expect(state.confirm).toBeDefined();
    expect(model.confirm).toEqual(state.confirm);
  });

  test('заметка области переносится', async () => {
    const { a, frame } = await world();

    expect(
      frame.next({ ...a.client.region('main'), note: 'Задача создана' }).note,
    ).toBe('Задача создана');
  });
});

/** Модель формы `name` в теле списка или карточки; нет — бросок теста. */
const formIn = (model: RegionModel, name: string): FormModel => {
  const body = model.body;
  const forms =
    body?.kind === 'list' || body?.kind === 'card' ? body.forms : [];
  const found = forms.find((form) => form.name === name);
  if (found === undefined) throw new Error(`нет формы ${name} в теле`);
  return found;
};

/** Ключ черновика живой формы `name`: по нему видно, та же это отправка или новая. */
const requestIdOf = (frame: RegionFrame, name: string): string | undefined =>
  frame.pageOf(name)?.form?.toJSON().requestId;

/** Живая форма ядра `name` из последнего кадра; нет — бросок теста. */
const liveOf = (frame: RegionFrame, name: string) => {
  const live = frame.pageOf(name)?.form;
  if (live === undefined) throw new Error(`нет живой формы ${name}`);
  return live;
};

/** Форма области `name` из последнего кадра; нет — бросок теста. */
const pageOf = (frame: RegionFrame, name: string) => {
  const page = frame.pageOf(name);
  if (page === undefined) throw new Error(`нет формы ${name} в кадре`);
  return page;
};

/** Тот же вид с ожидающим подтверждением действия `action` — как их даёт клиент. */
const confirming = (state: PageViewState, action: string): PageViewState => ({
  ...state,
  confirm: {
    action,
    label: 'Напомнить?',
    description: 'Напоминание уйдёт сразу.',
  },
});

/** Тот же экран с другими параметрами адреса: смена адреса области без смены вида. */
const atPage = (state: PageViewState, page: number): PageViewState => {
  const view = state.view;
  if (view === undefined) throw new Error('нет вида');
  const address = { ...view.address, params: { page } };
  return { ...state, address, view: { ...view, address } };
};

/** Список Анны с одной задачей («Создать задачу» доступна), кадр списка уже построен. */
const listed = async () => {
  const { w, a, frame } = await world(['Хлеб']);
  const state = a.client.region('main');
  frame.next(state);
  return { w, a, frame, state };
};

/** Карточка «Хлеб» в `side` и её кадр: формы «Назначить» и «Напомнить». */
const carded = async () => {
  const { w, a } = await world(['Хлеб']);
  const frame = new RegionFrame();
  const state = a.client.region('side');
  frame.next(state);
  return { w, a, frame, state };
};

describe('RegionFrame — живые формы области', () => {
  test('после кадра у действия с полями есть живая форма ядра, у действия без полей её нет; чужого имени нет', async () => {
    const { frame } = await listed();

    expect(frame.pageOf('create')?.form).toBeDefined();
    expect(frame.pageOf('jumpTo')?.form).toBeDefined();
    expect(frame.pageOf('next')).toBeDefined();
    expect(frame.pageOf('next')?.form).toBeUndefined();
    expect(frame.pageOf('нет такой')).toBeUndefined();
  });

  test('до первого кадра форм нет', () => {
    expect(new RegionFrame().pageOf('create')).toBeUndefined();
  });

  test('введённое живёт между кадрами: перерисовка того же вида значение не стирает', async () => {
    const { frame, state } = await listed();
    liveOf(frame, 'create').bind('title').onInput('Сыр');

    const model = frame.next(state);

    expect(formIn(model, 'create').fields[0]?.value).toBe('Сыр');
  });

  test('formOf(имя) — модель одной формы по живой: после ввода значение и готовность новые, чужого имени нет', async () => {
    const { frame } = await listed();
    expect(frame.formOf('jumpTo')?.enabled).toBe(false);

    liveOf(frame, 'jumpTo').bind('part').onInput('2');

    const model = frame.formOf('jumpTo');
    expect(model?.enabled).toBe(true);
    expect(model?.fields[0]?.value).toBe('2');
    expect(frame.formOf('нет такой')).toBeUndefined();
  });

  test('пустая область забывает формы: после неё ввод начинается заново', async () => {
    const { frame, state } = await listed();
    liveOf(frame, 'create').bind('title').onInput('Сыр');

    frame.next(empty);
    const model = frame.next(state);

    expect(frame.pageOf('create')).toBeDefined();
    expect(formIn(model, 'create').fields[0]?.value).toBe('Новая задача');
  });

  test('другой экран в области (смена адреса) забывает ввод прежнего', async () => {
    const { a, frame, state } = await listed();
    liveOf(frame, 'create').bind('title').onInput('Сыр');

    frame.next(a.client.region('side'));
    const model = frame.next(state);

    expect(formIn(model, 'create').fields[0]?.value).toBe('Новая задача');
  });

  test('условие шагового режима проходит в модель формы: stepAfter из второго параметра кадра', async () => {
    const { a } = await world(['Хлеб']);
    const state = a.client.region('main');

    const plain = new RegionFrame().next(state);
    const stepped = new RegionFrame(ExamplePagesUiAppDef, {
      stepAfter: 0,
    }).next(state);

    expect(formIn(plain, 'create')).not.toHaveProperty('stepper');
    expect(formIn(stepped, 'create').stepper?.current).toBe('title');
  });
});

describe('RegionFrame — шаговый режим форм учебного набора', () => {
  test('скрытое reason порог считает, а шагом не показывает: шагов шесть, после «Высокий» — семь', async () => {
    const { frame, state } = await listed();
    const before = formIn(frame.next(state), 'plan').stepper;

    liveOf(frame, 'plan').bind('priority').onInput('high');
    const after = formIn(frame.next(state), 'plan').stepper;

    expect(before?.chips.map((chip) => chip.name)).not.toContain('reason');
    expect(before?.chips).toHaveLength(6);
    expect(after?.chips).toHaveLength(7);
    expect(after?.chips.map((chip) => chip.name)).toContain('reason');
  });
});

describe('RegionFrame.press — нажатие «Отправить»', () => {
  test('действие недоступно по виду: ничего — замечания не раскрыты, ввод цел', async () => {
    const { a, frame } = await listed();
    frame.next({ ...a.client.region('main'), stale: 'offline' });
    liveOf(frame, 'jumpTo').bind('part').onInput('0');

    const press = frame.press('jumpTo');

    expect(press).toEqual({ kind: 'idle' });
    expect(liveOf(frame, 'jumpTo').snapshot().shown).toEqual([]);
  });

  test('неизвестная форма и действие без полей — ничего', async () => {
    const { frame } = await listed();

    expect(frame.press('нет такой')).toEqual({ kind: 'idle' });
    expect(frame.press('next')).toEqual({ kind: 'idle' });
  });

  test('форма не готова: на провод ничего, замечания всех видимых полей раскрыты, фокус — первое поле с замечанием', async () => {
    const { frame } = await carded();

    const press = frame.press('remind');

    expect(press).toEqual({ kind: 'blocked', focus: 'field:remind:urgent' });
    const model = frame.formOf('remind');
    expect(model?.fields.map((field) => field.issues.length > 0)).toEqual([
      true,
      true,
    ]);
    expect(model?.fields[0]?.issues[0]).toBe(`${FORM_TEXTS.required}: Срочно`);
  });

  test('не готово только второе поле: фокус — в него, у первого замечаний нет', async () => {
    const { frame } = await carded();
    liveOf(frame, 'remind').bind('urgent').onInput(true);

    const press = frame.press('remind');

    expect(press).toEqual({ kind: 'blocked', focus: 'field:remind:remindOn' });
    expect(frame.formOf('remind')?.fields[0]?.issues).toEqual([]);
  });

  test('отказ схемы при отправке (поле не проходит проверку): blocked, замечание схемы у поля, введённое цело', async () => {
    const { frame } = await listed();
    liveOf(frame, 'jumpTo').bind('part').onInput('0');

    const press = frame.press('jumpTo');

    expect(press).toEqual({ kind: 'blocked', focus: 'field:jumpTo:part' });
    const field = frame.formOf('jumpTo')?.fields[0];
    expect(field?.value).toBe('0');
    expect(field?.issues).toContain('Части начинаются с первой');
  });

  test('форма готова: send с готовым входом и ключом повтора; повторное нажатие — тот же ключ', async () => {
    const { frame } = await listed();

    const first = frame.press('create');
    const again = frame.press('create');

    expect(first).toMatchObject({
      kind: 'send',
      submission: { input: { title: 'Новая задача' } },
    });
    if (first.kind !== 'send' || again.kind !== 'send') {
      throw new Error('ожидалась отправка');
    }
    expect(requestIdOf(frame, 'create')).toBe(first.submission.requestId);
    expect(again.submission.requestId).toBe(first.submission.requestId);
  });

  test('число — числом, не строкой: вход формы приведён ядром', async () => {
    const { frame } = await listed();
    liveOf(frame, 'jumpTo').bind('part').onInput('2');

    const press = frame.press('jumpTo');

    expect(press).toMatchObject({
      kind: 'send',
      submission: { input: { part: 2 } },
    });
  });
});

describe('RegionFrame.settle — исход действия в форме области', () => {
  /** Отправка готовой формы `create` на сервер: исход и ключ, с которым ушла. */
  const sent = async (
    a: Awaited<ReturnType<typeof listed>>['a'],
    frame: RegionFrame,
  ) => {
    const press = frame.press('create');
    if (press.kind !== 'send') throw new Error('ожидалась отправка');
    const { requestId, input } = press.submission;
    const outcome = await a.client.submit(
      'main',
      'create',
      input,
      a.client.region('main').view?.revision,
      { requestId },
    );
    return { outcome, requestId, page: press.page };
  };

  test('успех: форма забыта — следующая новая, другой ключ повтора и начальные значения', async () => {
    const { a, frame } = await listed();
    liveOf(frame, 'create').bind('title').onInput('Сыр');
    const { outcome, requestId, page } = await sent(a, frame);

    frame.settle(page, outcome);
    const model = frame.next(a.client.region('main'));

    expect(outcome).toMatchObject({ kind: 'exited', exit: 'created' });
    expect(requestIdOf(frame, 'create')).not.toBe(requestId);
    expect(formIn(model, 'create').fields[0]?.value).toBe('Новая задача');
  });

  test('отказ схемы сервера (rejected): форма цела, замечание у поля, введённое и ключ прежние', async () => {
    const { a, frame } = await listed();
    liveOf(frame, 'create').bind('title').onInput('');
    const before = requestIdOf(frame, 'create');
    const outcome = await a.client.submit('main', 'create', { title: '' });

    frame.settle(pageOf(frame, 'create'), outcome);
    const field = frame.formOf('create')?.fields[0];

    expect(outcome).toMatchObject({ kind: 'rejected' });
    expect(field?.value).toBe('');
    expect(field?.issues).toContain('Название не может быть пустым');
    expect(requestIdOf(frame, 'create')).toBe(before);
  });

  test('замечание сервера без поля — у формы (FormModel.issues), поля чисты', async () => {
    const { frame } = await listed();

    frame.settle(pageOf(frame, 'create'), {
      kind: 'rejected',
      issues: [{ text: 'Что-то не так' }],
    });

    const model = frame.formOf('create');
    expect(model?.issues).toEqual(['Что-то не так']);
    expect(model?.fields[0]?.issues).toEqual([]);
  });

  test('отказ действия с полем (refusal.field): текст отказа — замечание у поля, форма цела', async () => {
    const { frame } = await listed();
    const before = requestIdOf(frame, 'create');

    const focus = frame.settle(pageOf(frame, 'create'), {
      kind: 'refused',
      refusal: {
        code: 'TASK_LIMIT',
        text: 'Название занято',
        caught: true,
        field: 'title',
      },
    });

    expect(frame.formOf('create')?.fields[0]?.issues).toContain(
      'Название занято',
    );
    expect(focus).toEqual({ kind: 'issues', focus: 'field:create:title' });
    expect(requestIdOf(frame, 'create')).toBe(before);
  });

  test('отказ без поля, недоступно, устарело: форма цела — ввод и ключ прежние, замечаний у полей нет', async () => {
    const { frame } = await listed();
    liveOf(frame, 'create').bind('title').onInput('Сыр');
    const before = requestIdOf(frame, 'create');

    frame.settle(pageOf(frame, 'create'), {
      kind: 'refused',
      refusal: { code: 'X', text: 'Нельзя', caught: false },
    });
    frame.settle(pageOf(frame, 'create'), {
      kind: 'unavailable',
      reason: 'disabled',
    });
    frame.settle(pageOf(frame, 'create'), { kind: 'stale', revision: 9 });

    const field = frame.formOf('create')?.fields[0];
    expect(field?.value).toBe('Сыр');
    expect(field?.issues).toEqual([]);
    expect(requestIdOf(frame, 'create')).toBe(before);
  });

  test('исход формы другого кадра — ничего, без броска', async () => {
    const { frame } = await listed();
    const stranger = new RegionFrame();
    stranger.next((await listed()).state);

    expect(() =>
      frame.settle(pageOf(stranger, 'create'), {
        kind: 'stayed',
        revision: 1,
      }),
    ).not.toThrow();
    expect(frame.formOf('create')?.issues).toEqual([]);
  });

  test('rejected в шаговой форме: шаг идёт к полю с замечанием, кадр отдаёт ключ фокуса', async () => {
    const { state } = await carded();
    const frame = new RegionFrame(ExamplePagesUiAppDef, { stepAfter: 0 });
    frame.next(state);
    liveOf(frame, 'remind').bind('urgent').onInput(true);

    const focus = frame.settle(pageOf(frame, 'remind'), {
      kind: 'rejected',
      issues: [{ field: 'remindOn', text: 'Слишком поздно' }],
    });

    expect(frame.formOf('remind')?.stepper?.current).toBe('remindOn');
    expect(focus).toEqual({ kind: 'issues', focus: 'field:remind:remindOn' });
  });
});

describe('RegionFrame — «Да» подтверждения доходит до формы', () => {
  test('«Да» → stayed: форма забыта — следующая новая, ключ повтора другой', async () => {
    const { frame, state } = await carded();
    const asked = confirming(state, 'remind');
    frame.next(asked);
    const before = requestIdOf(frame, 'remind');

    const settled = frame.settle(pageOf(frame, 'remind'), {
      kind: 'stayed',
      revision: 2,
    });
    frame.next(asked);

    expect(before).toBeDefined();
    expect(settled).toMatchObject({ kind: 'forgotten' });
    expect(requestIdOf(frame, 'remind')).not.toBe(before);
  });

  test('«Да» → rejected: замечание сервера — у поля формы, фокус — в него', async () => {
    const { frame, state } = await carded();
    frame.next(confirming(state, 'remind'));

    const settled = frame.settle(pageOf(frame, 'remind'), {
      kind: 'rejected',
      issues: [{ field: 'remindOn', text: 'Слишком поздно' }],
    });

    const field = frame
      .formOf('remind')
      ?.fields.find((each) => each.name === 'remindOn');
    expect(field?.issues).toContain('Слишком поздно');
    expect(settled).toEqual({ kind: 'issues', focus: 'field:remind:remindOn' });
  });

  test('смена адреса во время отправки: исход прежней формы на новую не ложится', async () => {
    const { frame, state } = await listed();
    const page = pageOf(frame, 'create');
    frame.next(atPage(state, 7));
    const before = requestIdOf(frame, 'create');

    const settled = frame.settle(page, {
      kind: 'rejected',
      issues: [{ field: 'title', text: 'Название занято' }],
    });

    expect(settled).toEqual({ kind: 'kept' });
    expect(frame.formOf('create')?.fields[0]?.issues).toEqual([]);
    expect(requestIdOf(frame, 'create')).toBe(before);
  });
});

/** Анна с открытой «Хлеб», назначенной себе; «Назначенные мне» в окне, строка отмечена — действие доступно. */
const assignedWorld = async () => {
  const { w, a, frame } = await world(['Хлеб']);
  await a.client.submit('side', 'assign', {
    assigneeId: personOf('anna').uuid,
  });
  await settle(w, a);
  await a.client.openLink({ screen: ASSIGNED_ID, params: {} });
  await a.client.local('modal', 'toggle', {
    taskId: taskIdOf(a, 'Хлеб', 'modal'),
  });
  await settle(w, a);
  return { w, a, frame };
};

describe('RegionFrame — «Назначенные мне»: действия под приглушением', () => {
  /** Действие `completeSelected` тела «Назначенные мне»; нет — бросок. */
  const completeSelected = (model: RegionModel) => {
    if (model.body?.kind !== 'assigned') throw new Error('нужно тело assigned');
    const found = model.body.actions.find((x) => x.name === 'completeSelected');
    if (found === undefined) throw new Error('нет completeSelected');
    return found;
  };

  const states = [
    ['нет связи', { stale: 'offline' }],
    ['ожидаемый итог', { expected: true }],
  ] as const;

  test('в готовом виде действие выбранного доступно: управление не пустое', async () => {
    const { a, frame } = await assignedWorld();

    const model = frame.next(a.client.region('modal'));

    expect(model.body?.kind).toBe('assigned');
    expect(completeSelected(model).enabled).toBe(true);
  });

  for (const [name, mark] of states) {
    test(`${name}: строки и все действия «Назначенные мне» выключены, включая «Выполнить выбранные»`, async () => {
      const { a, frame } = await assignedWorld();

      const model = frame.next({ ...a.client.region('modal'), ...mark });

      expect(model.busy).toBe(true);
      expect(completeSelected(model).enabled).toBe(false);
      expect(controls(model).every((enabled) => !enabled)).toBe(true);
    });
  }

  test('загрузка другого экрана: прежние «Назначенные мне» без управления, действия тоже', async () => {
    const { a, frame } = await assignedWorld();
    frame.next(a.client.region('modal'));

    const model = frame.next({
      status: 'loading',
      address: { screen: CARD_ID, params: { taskId: testUuid(5) } },
      refreshing: false,
      issues: [],
    });

    expect(model.body?.kind).toBe('assigned');
    expect(completeSelected(model).enabled).toBe(false);
    expect(controls(model).every((enabled) => !enabled)).toBe(true);
  });
});

describe('RegionFrame — приглушённая область хранит причины вида', () => {
  const listBody = (model: RegionModel) => {
    if (model.body?.kind !== 'list') throw new Error('ожидалось тело list');
    return model.body;
  };

  test('нет связи: серые «Дальше» и «Назад» сохраняют reason, «Закрыть» причины не получает', async () => {
    const { a, frame } = await world(['Хлеб', 'Молоко']);

    const model = frame.next({ ...a.client.region('main'), stale: 'offline' });
    const { actions } = listBody(model);
    const named = (name: string) => actions.find((x) => x.name === name);

    expect(named('next')).toMatchObject({
      enabled: false,
      reason: 'Дальше задач нет',
    });
    expect(named('prev')).toMatchObject({
      enabled: false,
      reason: 'Это первая страница',
    });
    expect(named('close')?.enabled).toBe(false);
    expect(named('close')).not.toHaveProperty('reason');
  });

  test('ожидаемый итог: форма, отключённая видом, сохраняет reason', async () => {
    const { a, frame } = await world();
    const state = a.client.region('main');

    const model = frame.next({ ...state, expected: true });
    const create = listBody(model).forms.find((x) => x.name === 'create');

    expect(create).toMatchObject({
      enabled: false,
      reason: 'Слишком много открытых задач',
    });
  });

  test('загрузка: прежнее тело держит reason отключённых', async () => {
    const { a, frame } = await world();
    frame.next(a.client.region('main'));

    const model = frame.next({
      status: 'loading',
      address: { screen: CARD_ID, params: { taskId: testUuid(5) } },
      refreshing: false,
      issues: [],
    });
    const create = listBody(model).forms.find((x) => x.name === 'create');

    expect(create).toMatchObject({
      enabled: false,
      reason: 'Слишком много открытых задач',
    });
  });

  test('приглушённое доступное — enabled false, причины нет', async () => {
    const { a, frame } = await world(['Хлеб', 'Молоко']);

    const model = frame.next({ ...a.client.region('main'), stale: 'offline' });
    const create = listBody(model).forms.find((x) => x.name === 'create');

    expect(create?.enabled).toBe(false);
    expect(create).not.toHaveProperty('reason');
  });
});

describe('RegionFrame — справка области', () => {
  const missing = { screen: CARD_ID, params: { taskId: testUuid(9) } };
  const toCard = (id: string): PageViewState => ({
    status: 'loading',
    address: { screen: CARD_ID, params: { taskId: id } },
    refreshing: false,
    issues: [],
  });
  /** Строки раздела `heading` справки; раздела нет — пусто. */
  const linesOf = (model: RegionModel, heading: string): readonly string[] =>
    model.help?.sections.find((section) => section.heading === heading)
      ?.lines ?? [];

  test('готовый вид: справка закрыта, заголовок — подпись экрана, подсказка — из Def, разделы не пусты', async () => {
    const { a, frame } = await world();

    const model = frame.next(a.client.region('main'));

    expect(model.help).toMatchObject({
      open: false,
      title: TaskListScreenDef.label,
      hint: TaskListScreenDef.hint!,
    });
    expect(model.help?.sections.length).toBeGreaterThan(0);
  });

  test('справка называет отключённое с причиной из вида; подписи — из Def', async () => {
    const { a, frame } = await world();
    const { actions } = TaskListScreenDef;

    const model = frame.next(a.client.region('main'));

    const lines = linesOf(model, HELP_TEXTS.items);
    expect(lines).toContain(
      `${actions.completeSelected.label} (${HELP_TEXTS.unavailable}: Отметь открытые задачи)`,
    );
    expect(lines).toContain(
      `${actions.prev.label} (${HELP_TEXTS.unavailable}: Это первая страница)`,
    );
    expect(lines).toContain(`${actions.jumpTo.label} — ${actions.jumpTo.hint}`);
  });

  test('справка меню: двери по подписям Def, подсказка «Назначенные мне» — из сторис; у «Мои задачи» (две сторис) подсказки нет', async () => {
    const { a, frame } = await world();
    await a.client.route('/menu');
    const { actions } = MainMenuScreenDef;

    const model = frame.next(a.client.region('main'));

    expect(model.help?.title).toBe(MainMenuScreenDef.label);
    const leads = linesOf(model, HELP_TEXTS.leads);
    expect(leads).toContain(
      `${actions.assigned.label} — ${FollowAssignedStoryDef.hint}`,
    );
    expect(leads).toContain(actions.tasks.label);
    expect(linesOf(model, HELP_TEXTS.items)).toEqual([actions.close.label]);
  });

  test('справки нет у пустой области и у отказа', async () => {
    const { a, frame } = await world();
    await a.client.openLink(missing);

    expect(frame.next(empty).help).toBeUndefined();
    expect(frame.next(a.client.region('side')).status).toBe('refused');
    expect(frame.next(a.client.region('side')).help).toBeUndefined();
  });

  test('первая загрузка — справки нет; загрузка с удерживаемым телом — прежняя справка той же области', async () => {
    const { a, frame } = await world();
    expect(frame.next(toCard(testUuid(5))).help).toBeUndefined();
    const before = frame.next(a.client.region('main'));

    const model = frame.next(toCard(testUuid(5)));

    expect(model.status).toBe('loading');
    expect(model.help?.title).toBe(before.help?.title);
    expect(model.help?.sections).toEqual(before.help?.sections ?? []);
  });

  test('toggleHelp открывает справку и закрывает её повторно', async () => {
    const { a, frame } = await world();
    const state = a.client.region('main');
    frame.next(state);

    frame.toggleHelp();
    expect(frame.next(state).help?.open).toBe(true);

    frame.toggleHelp();
    expect(frame.next(state).help?.open).toBe(false);
  });

  test('открытая справка остаётся открытой, а разделы прежними при перерисовке того же экрана: перечитывание, новая ревизия, нет связи, ожидаемый итог', async () => {
    const { a, frame } = await world();
    const ready = frame.next(a.client.region('main'));
    frame.toggleHelp();

    const refreshed = frame.next({
      ...a.client.region('main'),
      refreshing: true,
    });
    await a.client.local('main', 'toggle', { taskId: taskIdOf(a, 'Хлеб') });
    const changed = frame.next(a.client.region('main'));
    const offline = frame.next({
      ...a.client.region('main'),
      stale: 'offline',
    });
    const expecting = frame.next({
      ...a.client.region('main'),
      expected: true,
    });

    for (const model of [refreshed, changed, offline, expecting]) {
      expect(model.help?.open).toBe(true);
    }
    expect(refreshed.help?.sections).toEqual(ready.help?.sections ?? []);
    expect(offline.help?.sections).toEqual(changed.help?.sections ?? []);
    expect(expecting.help?.sections).toEqual(changed.help?.sections ?? []);
    expect(offline.busy).toBe(true);
    expect(expecting.busy).toBe(true);
  });

  test('открытая справка закрывается при смене экрана области; новый экран открывается закрытым', async () => {
    const { a, frame } = await world();
    frame.next(a.client.region('main'));
    frame.toggleHelp();
    expect(frame.next(a.client.region('main')).help?.open).toBe(true);

    const next = frame.next(a.client.region('side'));

    expect(next.screen).toBe(CARD_ID);
    expect(next.help?.open).toBe(false);
    expect(frame.next(a.client.region('main')).help?.open).toBe(false);
  });

  test('toggleHelp до первого состояния — ничего не ломает', async () => {
    const { a } = await world();
    const frame = new RegionFrame();

    frame.toggleHelp();

    expect(frame.next(a.client.region('main')).help?.open).toBe(false);
  });

  test('у каждой области свой кадр: открытая справка одной не открывает справку другой', async () => {
    const { a } = await world();
    const main = new RegionFrame();
    const side = new RegionFrame();
    main.next(a.client.region('main'));
    side.next(a.client.region('side'));

    main.toggleHelp();

    expect(main.next(a.client.region('main')).help?.open).toBe(true);
    expect(side.next(a.client.region('side')).help?.open).toBe(false);
  });
});

describe('RegionFrame — начальный фокус экрана', () => {
  const TITLE_FOCUS = 'field:create:title';

  test('первый готовый кадр списка с доступной основной формой — фокус на её первом поле', async () => {
    const { a, frame } = await world(['Хлеб']);

    expect(frame.next(a.client.region('main')).focus).toBe(TITLE_FOCUS);
  });

  test('тот же экран повторно — ключа focus нет', async () => {
    const { a, frame } = await world(['Хлеб']);
    frame.next(a.client.region('main'));

    expect(frame.next(a.client.region('main'))).not.toHaveProperty('focus');
  });

  test('основная форма отключена (предел открытых задач) — ключа focus нет', async () => {
    const { a, frame } = await world();

    expect(frame.next(a.client.region('main'))).not.toHaveProperty('focus');
  });

  test('экран без основной формы (карточка) — ключа focus нет', async () => {
    const { a, frame } = await world(['Хлеб']);

    expect(frame.next(a.client.region('side'))).not.toHaveProperty('focus');
  });

  test('приглушённый кадр не решает: фокус — на первом неприглушённом', async () => {
    const { a, frame } = await world(['Хлеб']);
    const state = a.client.region('main');

    const offline = frame.next({ ...state, stale: 'offline' });

    expect(offline).not.toHaveProperty('focus');
    expect(frame.next(state).focus).toBe(TITLE_FOCUS);
  });

  test('после пустой области тот же экран снова получает фокус', async () => {
    const { a, frame } = await world(['Хлеб']);
    frame.next(a.client.region('main'));
    frame.next(empty);

    expect(frame.next(a.client.region('main')).focus).toBe(TITLE_FOCUS);
  });

  test('основная форма не готова к отправке (в поле ничего нет), но доступна — фокус всё равно в её первом поле', async () => {
    const { a, frame } = await world(['Хлеб']);
    const state = a.client.region('main');
    const view = state.view;
    if (view === undefined) throw new Error('нет вида');
    const bare = {
      ...state,
      view: {
        ...view,
        actions: view.actions.map((action) =>
          action.name === 'create'
            ? {
                ...action,
                fields: [
                  {
                    name: 'title',
                    label: 'Название',
                    kind: 'string' as const,
                    optional: false,
                  },
                ],
              }
            : action,
        ),
      },
    };

    const model = frame.next(bare);

    expect(formIn(model, 'create')).toMatchObject({
      available: true,
      enabled: false,
    });
    expect(model.focus).toBe(TITLE_FOCUS);
  });
});

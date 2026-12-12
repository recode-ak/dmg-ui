import { afterEach, describe, expect, test } from 'bun:test';
import { useTempDir } from 'dmg-core/testing';
import { Browser } from './browser';
import type { BrowserPage } from './browser-page';
import { ExampleWebFixture } from './example-web.fixture';
import {
  attr,
  focused,
  issuesOf,
  RECORD_SENDS,
  regionHas,
  sends,
  setValue,
} from './example-web.probes';

// Вид поля на странице в настоящем Chrome на четырёх формах учебного набора
// (`create`, `jumpTo`, `assign`, `remind`): виджет — по ключу реестра (число,
// дата, чекбокс, выбор людей, строка), подсказка, пример и пределы — видимым
// текстом, связанным с полем через `aria-describedby` (дерево доступности).
// Числовой ввод не перехватывает проверка браузера: замечание — текст ядра
// формы или схемы. Замечание поля — при выходе из него, не раньше. Новые
// виджеты (флажки набора, длинный текст, секрет, шаги) в браузере проверяет
// Ф6 вместе с набором. Ожидание — `waitFor` и `waitUntil`, таймеров нет.
// Запускается только `bun run browser`.

const SECONDS = 30_000;
const tmp = useTempDir('example-web-fields-browser-');
const stops: Array<() => Promise<void>> = [];

afterEach(async () => {
  await Promise.all(stops.splice(0).map((stop) => stop()));
});

/** Начало причины неготовой формы («Заполни: Поле»): текст ядра формы, как его видит человек. */
const REQUIRED = 'Заполни';
const CHOOSE = '— выбери —';
const PEOPLE = [
  { name: 'Анна', uuid: '00000000-0000-4000-8000-000000000001' },
  { name: 'Борис', uuid: '00000000-0000-4000-8000-000000000002' },
];
const PART = '.region-main input[name="part"]';
const TITLE = '.region-main input[name="title"]';
/** «Срочно» — радио «Да/Нет»: первая кнопка — «Да», вторая — «Нет». */
const URGENT = '.region-side input[name="urgent"]';
const URGENT_NO = '.region-side input[name="urgent"][value="1"]';
// Группа «Срочно» — из формы «Напомнить»: в области есть и «Приоритет»
// из «Править» (`data-focus-key` кнопки отправки называет форму).
const URGENT_GROUP =
  '.region-side form:has([data-focus-key="submit:remind"]) [role="radiogroup"]';
const REMIND_ON = '.region-side input[name="remindOn"]';
const ASSIGNEE = '.region-side select[name="assigneeId"]';
const CREATE_SUBMIT = '.region-main button[data-focus-key="submit:create"]';
const JUMP_SUBMIT = '.region-main button[data-focus-key="submit:jumpTo"]';
const REMIND_SUBMIT = '.region-side button[data-focus-key="submit:remind"]';
const ASSIGN_SUBMIT = '.region-side button[data-focus-key="submit:assign"]';
const COMPLETE_ALL =
  '.region-main button[data-focus-key="action:completeSelected"]';

/** Анна вошла, список «Мои задачи» загружен: форма «Создать задачу» на странице. */
const started = async (): Promise<BrowserPage> => {
  const fixture = await ExampleWebFixture.start(tmp().path);
  stops.push(() => fixture.stop());
  const browser = await Browser.launch();
  stops.push(() => browser.close());
  const page = await browser.newPage();
  await fixture.enterAs(page, 'anna');
  await page.waitFor(CREATE_SUBMIT);
  return page;
};

/** Анна создала задачу кнопкой «Создать задачу». */
const withTask = async (page: BrowserPage) => {
  await page.clickText('Создать задачу', '.region-main');
  await page.waitFor('.region-main .rows li');
};

/** Задача создана и открыта: карточка в соседней области. */
const onCard = async (): Promise<BrowserPage> => {
  const page = await started();
  await withTask(page);
  await page.clickText('Открыть', '.region-main');
  await page.waitFor('.region-side .card-head');
  return page;
};

/** Ставит дату в поле «Когда» как ввод человека. */
const typeDate = (page: BrowserPage, value: string) =>
  setValue(page, REMIND_ON, value);

describe('число и строка в форме списка', () => {
  test(
    'jumpTo.part: type=number, min=1, max=99, step=1 из пределов схемы',
    async () => {
      const page = await started();

      expect({
        type: await attr(page, PART, 'type'),
        min: await attr(page, PART, 'min'),
        max: await attr(page, PART, 'max'),
        step: await attr(page, PART, 'step'),
      }).toEqual({ type: 'number', min: '1', max: '99', step: '1' });
    },
    SECONDS,
  );

  test(
    'jumpTo.part: имя «Часть», описание — подсказка, пример и пределы одной строкой',
    async () => {
      const page = await started();

      const node = await page.accessibility(PART);

      expect(node.name).toBe('Часть');
      expect(node.description).toBe(
        'Номер части списка, с первой; Пример: 2; Пределы: от 1 до 99, целое',
      );
    },
    SECONDS,
  );

  test(
    'форма с числом: novalidate — проверку выхода за предел делает схема, а не пузырь браузера',
    async () => {
      const page = await started();

      expect(
        await page.evaluate<boolean>(
          `document.querySelector(${JSON.stringify(PART)}).form.noValidate`,
        ),
      ).toBe(true);
    },
    SECONDS,
  );

  test(
    'create.title: type=text, описание — подсказка и пределы (пример скрыт по умолчанию, D-UI-160)',
    async () => {
      const page = await started();

      const node = await page.accessibility(TITLE);

      expect(await attr(page, TITLE, 'type')).toBe('text');
      expect(node.name).toBe('Название задачи');
      expect(node.description).toBe(
        'Коротко: что нужно сделать; Пределы: не пустое',
      );
    },
    SECONDS,
  );
});

describe('замечание поля — при выходе из него', () => {
  test(
    'create.title: очистили — до выхода из поля замечания нет, после Tab — «Заполни: Название задачи»',
    async () => {
      const page = await started();
      await page.waitUntil(focused(TITLE));

      await setValue(page, TITLE, '');

      expect(await issuesOf(page, TITLE)).toEqual([]);
      await page.press('Tab');
      await page.waitUntil(regionHas('main', `${REQUIRED}: Название задачи`));
      expect((await issuesOf(page, TITLE))[0]).toBe(
        `${REQUIRED}: Название задачи`,
      );
    },
    SECONDS,
  );

  test(
    'нетронутое поле при уходе фокуса замечаний не получает: «Часть» пуста, но замечания нет',
    async () => {
      const page = await started();
      await page.waitUntil(focused(TITLE));

      await page.tabTo(PART);
      await page.press('Tab');

      expect(await issuesOf(page, PART)).toEqual([]);
    },
    SECONDS,
  );

  test(
    'ввод в поле не пересобирает форму: набранное в «Часть» остаётся при вводе в «Название»',
    async () => {
      const page = await started();
      await setValue(page, PART, '7');

      await setValue(page, TITLE, 'Хлеб');
      await setValue(page, TITLE, 'Хлеб и молоко');

      expect(
        await page.evaluate<string>(
          `document.querySelector(${JSON.stringify(PART)}).value`,
        ),
      ).toBe('7');
    },
    SECONDS,
  );
});

describe('число с пределами: замечание схемы', () => {
  test(
    'jumpTo.part = 0: нажатие «К части» — замечание текстом схемы у поля, на провод ничего, введённое на месте',
    async () => {
      const page = await started();
      await page.evaluate(RECORD_SENDS);
      await setValue(page, PART, '0');
      const before = await sends(page);

      await page.click(JUMP_SUBMIT);
      await page.waitUntil(regionHas('main', 'Части начинаются с первой'));

      expect(await sends(page)).toBe(before);
      expect(
        await page.evaluate<string>(
          `document.querySelector(${JSON.stringify(PART)}).value`,
        ),
      ).toBe('0');
      expect(await issuesOf(page, PART)).toContain('Части начинаются с первой');
    },
    SECONDS,
  );

  test(
    'jumpTo.part = 2: форма готова, «К части» уходит на провод; вызов один',
    async () => {
      const page = await started();
      await page.evaluate(RECORD_SENDS);
      await setValue(page, PART, '2');
      const before = await sends(page);

      await page.click(JUMP_SUBMIT);

      await page.waitUntil(`window.__sends > ${before}`);
    },
    SECONDS,
  );
});

describe('карточка: «Напомнить» — булево и дата', () => {
  test(
    'urgent — радио «Да/Нет» без начального значения: группа с именем «Срочно» и подсказкой, обе кнопки не выбраны; примера у логического поля нет',
    async () => {
      const page = await onCard();

      const group = await page.accessibility(URGENT_GROUP);

      expect(await attr(page, URGENT, 'type')).toBe('radio');
      expect(await attr(page, URGENT_NO, 'type')).toBe('radio');
      expect(await attr(page, URGENT, 'name')).toBe('urgent');
      expect(await attr(page, URGENT_NO, 'name')).toBe('urgent');
      expect(group.name).toBe('Срочно');
      expect(group.description).toBe('Срочное напоминание придёт сразу');
      expect(
        await page.evaluate<boolean>(
          `[...document.querySelectorAll(${JSON.stringify(URGENT)})].every((radio) => !radio.checked)`,
        ),
      ).toBe(true);
    },
    SECONDS,
  );

  test(
    'remindOn — поле даты с именем «Когда», описание «День напоминания; Пример: 2026-12-31»',
    async () => {
      const page = await onCard();

      const node = await page.accessibility(REMIND_ON);

      expect(await attr(page, REMIND_ON, 'type')).toBe('date');
      expect(node.name).toBe('Когда');
      expect(node.description).toBe('День напоминания; Пример: 2026-12-31');
    },
    SECONDS,
  );

  test(
    '«Да» без даты: «Напомнить» — замечание «Заполни: Когда» у поля remindOn, фокус там же, выбор остался',
    async () => {
      const page = await onCard();
      await page.click(URGENT);

      await page.click(REMIND_SUBMIT);
      await page.waitUntil(regionHas('side', `${REQUIRED}: Когда`));

      expect((await issuesOf(page, REMIND_ON))[0]).toBe(`${REQUIRED}: Когда`);
      expect(await issuesOf(page, URGENT)).toEqual([]);
      await page.waitUntil(focused(REMIND_ON));
      expect(
        await page.evaluate<boolean>(
          `document.querySelector(${JSON.stringify(URGENT)}).checked`,
        ),
      ).toBe(true);
    },
    SECONDS,
  );

  test(
    'обязательное «Да/Нет»: не тронуто — «Заполни: Срочно»; выбрали «Нет» — ответ принят, форма готова',
    async () => {
      const page = await onCard();
      await typeDate(page, '2026-12-31');
      await page.waitUntil(
        `document.querySelector(${JSON.stringify(REMIND_SUBMIT)}).getAttribute('title') === ${JSON.stringify(`${REQUIRED}: Срочно`)}`,
      );
      expect(await attr(page, REMIND_SUBMIT, 'aria-disabled')).toBe('true');

      await page.click(URGENT_NO);

      await page.waitUntil(
        `!document.querySelector(${JSON.stringify(REMIND_SUBMIT)}).hasAttribute('aria-disabled')`,
      );
      expect(
        await page.evaluate<boolean>(
          `document.querySelector(${JSON.stringify(URGENT_NO)}).checked`,
        ),
      ).toBe(true);
    },
    SECONDS,
  );

  test(
    'верная дата: отправка без замечания, форма сброшена — выбора «Да/Нет» и даты нет',
    async () => {
      const page = await onCard();
      await page.click(URGENT);
      await typeDate(page, '2026-12-31');

      await page.clickText('Напомнить', '.region-side');

      await page.waitUntil(`(() => {
        const side = document.querySelector('.region-side');
        return side.querySelector('input[name="remindOn"]').value === ''
          && [...side.querySelectorAll('input[name="urgent"]')].every((radio) => !radio.checked);
      })()`);
      expect(
        await page.evaluate<boolean>(
          `document.querySelectorAll('.region-side .issues li').length === 0`,
        ),
      ).toBe(true);
    },
    SECONDS,
  );

  test(
    'assign.assigneeId: выбор людей (select), варианты — люди примера, значение — uuid; пока не выбран — «Назначить» неготова, после выбора — готова',
    async () => {
      const page = await onCard();
      const options = await page.evaluate<{ text: string; value: string }[]>(
        `[...document.querySelector(${JSON.stringify(ASSIGNEE)}).options].map((option) => ({ text: option.text, value: option.value }))`,
      );
      expect(options).toEqual([
        { text: CHOOSE, value: '' },
        ...PEOPLE.map((person) => ({ text: person.name, value: person.uuid })),
      ]);
      expect(await attr(page, ASSIGN_SUBMIT, 'aria-disabled')).toBe('true');

      await page.evaluate(`(() => {
        const select = document.querySelector(${JSON.stringify(ASSIGNEE)});
        select.value = ${JSON.stringify(PEOPLE[0]?.uuid)};
        select.dispatchEvent(new Event('change', { bubbles: true }));
      })()`);

      await page.waitUntil(
        `!document.querySelector(${JSON.stringify(ASSIGN_SUBMIT)}).hasAttribute('aria-disabled')`,
      );
    },
    SECONDS,
  );

  test(
    'вид поля — по ключу реестра: data-widget у полей четырёх форм набора',
    async () => {
      const page = await onCard();

      const widgets = await page.evaluate<Record<string, string | null>>(`
        Object.fromEntries(
          ['.region-main [name="title"]', '.region-main [name="part"]', '.region-side [name="assigneeId"]', '.region-side [name="urgent"]', '.region-side [name="remindOn"]']
            .map((selector) => [selector, document.querySelector(selector)?.getAttribute('data-widget') ?? null]),
        )`);

      expect(widgets).toEqual({
        '.region-main [name="title"]': 'text',
        '.region-main [name="part"]': 'number',
        '.region-side [name="assigneeId"]': 'person',
        '.region-side [name="urgent"]': 'radio',
        '.region-side [name="remindOn"]': 'date',
      });
    },
    SECONDS,
  );
});

describe('«Назначенные мне»: выбор и выполнение своего поручения', () => {
  /** Анна создала задачу, открыла карточку и назначила её себе; затем открыла «Назначенные мне». */
  const assignedToSelf = async (): Promise<BrowserPage> => {
    const page = await onCard();
    await page.evaluate(`(() => {
      const select = document.querySelector('.region-side select[name="assigneeId"]');
      select.value = [...select.options].find((option) => option.text === 'Анна').value;
      select.dispatchEvent(new Event('change', { bubbles: true }));
    })()`);
    await page.clickText('Назначить', '.region-side');
    // Успешное назначение сбрасывает форму: выбор вернулся к пустому, а область
    // снова не ждёт ответа (приглушённая область держит прежнее тело).
    await page.waitUntil(
      `document.querySelector('.region-side select[name="assigneeId"]').value === ''
        && document.querySelector('.region-side').getAttribute('aria-busy') === 'false'`,
    );
    await page.click('a[href="/assigned"]');
    // Заголовок нового экрана виден уже при загрузке над прежним, приглушённым
    // списком: однозначный признак готовности — область не приглушена и в ней
    // доступная галочка нового экрана.
    await page.waitUntil(
      `${regionHas('main', 'Назначенные мне')}
        && document.querySelector('.region-main').getAttribute('aria-busy') === 'false'
        && document.querySelector('.region-main .rows input[type="checkbox"]:not(:disabled)') !== null`,
    );
    return page;
  };

  test(
    'до галочки «Выполнить выбранные» серая с причиной, после — доступна; «Подтвердить» — строка «выполнена»',
    async () => {
      const page = await assignedToSelf();

      expect(await attr(page, COMPLETE_ALL, 'aria-disabled')).toBe('true');
      expect(await attr(page, COMPLETE_ALL, 'title')).toBe(
        'Отметь открытые задачи',
      );

      await page.click('.region-main .rows input[type="checkbox"]');
      await page.waitUntil(
        `!document.querySelector(${JSON.stringify(COMPLETE_ALL)}).hasAttribute('aria-disabled')`,
      );
      await page.clickText('Выполнить выбранные', '.region-main');
      await page.waitFor('.region-main .confirm');
      await page.clickText('Подтвердить', '.region-main');

      await page.waitUntil(
        `document.querySelector('.region-main .rows').innerText.includes('выполнена')`,
      );
    },
    SECONDS,
  );
});

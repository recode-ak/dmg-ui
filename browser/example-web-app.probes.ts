import type { BrowserPage } from './browser-page';

// Разделы ищутся по `data-region`, `data-module-status` и `data-screen`, а не
// по словам: слова и вид разметки сменятся.

export const region = (name: 'main' | 'side') => `[data-region="${name}"]`;

export const shown = (name: 'main' | 'side', screen: string) =>
  `${region(name)} [data-module-status="shown"] section[data-screen$="/${screen}"]`;

export const failure = (name: 'main' | 'side', reason: string) =>
  `${region(name)} [data-module-status="failed"] [data-module-failure="${reason}"]`;

export const RETRY = `${region('main')} [data-module-failure] ~ button`;

/** Пути загруженных страницей скриптов. */
export const scripts = (page: BrowserPage) =>
  page.evaluate<string[]>(
    `performance.getEntriesByType('resource').map((entry) => new URL(entry.name).pathname).filter((path) => path.endsWith('.js'))`,
  );

/** Щелчок по ссылке меню. */
export const follow = (page: BrowserPage, path: string) =>
  page.click(`nav a[href="${path}"]`);

// Главный экран задач: дело, «Потом», «Сделано» и свёрнутая «Новая задача».

/** «Выполнить» у дела. */
export const DEAL = `${region('main')} .app-deal .dmg-go`;

/** Открытых задач на главном экране: дело и «Потом». */
export const OPEN_TASKS = `document.querySelectorAll('${region('main')} .app-deal h1, ${region('main')} .app-head + .dmg-rows > li').length`;

/** Строк сделанных задач. */
export const DONE_TASKS = `[...document.querySelectorAll('${region('main')} section li small')].filter((line) => line.textContent.startsWith('Сделана')).length`;

/** Названия сделанных задач. */
export const DONE_TITLES = `[...document.querySelectorAll('${region('main')} section li p')].filter((line) => line.querySelector('small')?.textContent.startsWith('Сделана')).map((line) => [...line.childNodes].filter((node) => node.nodeName !== 'SMALL').map((node) => node.textContent).join('').trim())`;

/** Раскрыть «Новую задачу», если она свёрнута. */
export const unfoldNew = (page: BrowserPage) =>
  page.evaluate(
    `document.querySelector('${region('main')} .app-new:not([open]) > summary')?.click()`,
  );

/** Переход по адресу без пункта меню: ссылкой, добавленной на страницу. */
export const openByAddress = async (page: BrowserPage, path: string) => {
  // Каркас уже отрисован: без него ссылка увела бы браузер целиком.
  await page.waitFor('.app-menu a');
  await page.evaluate(`(() => {
    const link = document.createElement('a');
    link.href = ${JSON.stringify(path)};
    document.body.append(link);
    link.click();
    link.remove();
  })()`);
};

/**
 * Фокус встал на элемент. Смена фокуса разметку не меняет, поэтому не
 * `waitUntil`, а взгляд каждый кадр.
 */
export const focused = (page: BrowserPage, selector: string) =>
  page.evaluate<boolean>(`new Promise((done) => {
    let frames = 0;
    const look = () => {
      if (document.activeElement?.matches('${selector}')) done(true);
      else if (++frames > 300) done(false);
      else requestAnimationFrame(look);
    };
    look();
  })`);

/**
 * «Выйти» в листе под именем `page`; ждёт перезагрузки и своей вкладки, и
 * соседних `others` — те узнают о выходе сами.
 */
export const leaveApp = (
  page: BrowserPage,
  ...others: readonly BrowserPage[]
): Promise<void> => {
  const press = () => page.clickToLoad('.app-me form[action="/_leave"] button');
  return others.reduce(
    (action, other) => () => other.untilLoaded(action),
    press,
  )();
};

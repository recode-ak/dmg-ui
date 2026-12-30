import type { AddressJson } from 'dmg-ui';
import type { ModuleShell, PageNotice, PageRegionName } from 'dmg-ui/web-ui';

// Фокус и журнал каркаса примера: знают его разметку — `.app`, область
// `data-region` и заголовок `h1` в ней.

/** Строка журнала о сбое: имя раздела — не личное, остальное не пишем. */
export const faultLine = (module?: string): string =>
  module ? `Сбой раздела ${module}` : 'Сбой страницы';

/** Приставки постоянных текстов обрыва: в них код закрытия и имя операции. */
const BREAKS = ['PageSocketEnd: ', 'WirePorts: '];

/** Строка журнала об обрыве; чужая ошибка — `undefined`: в ней могут быть данные. */
export const breakLine = (error: unknown): string | undefined =>
  error instanceof Error &&
  BREAKS.some((prefix) => error.message.startsWith(prefix))
    ? `Связь прервалась: ${error.message}`
    : undefined;

/** Фокус — на заголовок области; скрытое место его не берёт — берёт видный. */
const toHeading = (
  app: Element | null | undefined,
  region: PageRegionName,
  options?: FocusOptions,
): void => {
  app
    ?.querySelectorAll<HTMLElement>(`[data-region="${region}"] h1`)
    .forEach((heading) => {
      heading.focus(options);
    });
};

/**
 * «Закрыть» у соседней области: кнопка исчезает вместе с ней, фокус — на
 * заголовок `main`, когда та нарисована.
 */
export const closeToMain = async (
  shell: Pick<ModuleShell<HTMLElement>, 'close'>,
  region: PageRegionName,
  from: Element,
  drawn: () => Promise<unknown>,
): Promise<void> => {
  const app = from.closest('.app');
  shell.close(region);
  await drawn();
  toHeading(app, 'main');
};

/** Сколько кадров ждать заголовок — около пяти секунд. */
const HEADING_FRAMES = 300;

/**
 * «Повторить»: кнопка исчезает вместе с местом, которое держала. После чтения
 * фокус, если пропал, — на заголовок той же области (`awaitHeading`).
 */
export const retryToHeading = async (
  shell: Pick<ModuleShell<HTMLElement>, 'retry'>,
  region: PageRegionName,
  from: Element,
  drawn: () => Promise<unknown>,
): Promise<void> => {
  // Кнопка к концу чтения уже снята: страницу и каркас взять до него.
  const app = from.closest('.app');
  const page = from.ownerDocument;
  // Ушёл на другой экран, пока ждал, — фокус там его.
  if (!(await shell.retry(region))) return;
  await awaitHeading(app, page, region, drawn);
};

/**
 * Фокус, если пропал, — на заголовок области. Раздел рисует экран не сразу
 * (код приезжает, React рисует по-своему), поэтому `drawn` — кадр, и
 * заголовок ждётся несколько кадров.
 */
const awaitHeading = async (
  app: Element | null,
  page: Document,
  region: PageRegionName,
  drawn: () => Promise<unknown>,
  options?: FocusOptions,
): Promise<void> => {
  for (let frame = 0; frame < HEADING_FRAMES; frame += 1) {
    await drawn();
    // Свой фокус человека или уже взятый заголовок.
    const active = page.activeElement;
    if (active !== null && active !== page.body) return;
    toHeading(app, region, options);
  }
};

/** Строка несделанного в полосе каркаса. */
type LeftAct = PageNotice['leftActs'][number];

/**
 * «Открыть» в полосе: кнопка исчезает вместе со строкой, фокус — на заголовок
 * области действия, когда экран нарисован.
 */
export const openToHeading = async (
  shell: Pick<ModuleShell<HTMLElement>, 'openLeft'>,
  act: LeftAct,
  from: Element,
  drawn: () => Promise<unknown>,
): Promise<void> => {
  const app = from.closest('.app');
  const page = from.ownerDocument;
  await shell.openLeft(act);
  await awaitHeading(app, page, act.region, drawn);
};

/** «Скрыть» в полосе: фокус — на заголовок области, что впереди. */
export const hideToHeading = async (
  shell: Pick<ModuleShell<HTMLElement>, 'forgetLeft'>,
  act: LeftAct,
  front: PageRegionName,
  from: Element,
  drawn: () => Promise<unknown>,
): Promise<void> => {
  const app = from.closest('.app');
  shell.forgetLeft(act);
  await drawn();
  toHeading(app, front);
};

/**
 * «Открыть» уведомления: фокус — на заголовок области, что встала впереди.
 * Кнопка строки остаётся под следующее уведомление, поэтому фокус с неё снят;
 * ушёл человек с неё сам — фокус его. Без связи (`offline`) открытие кончится
 * только с нею: заголовок берут сразу.
 */
export const openNote = async (
  shell: Pick<ModuleShell<HTMLElement>, 'openNote'>,
  key: string,
  address: AddressJson,
  from: Element,
  drawn: () => Promise<unknown>,
  offline = false,
): Promise<void> => {
  const app = from.closest('.app');
  const page = from.ownerDocument;
  const opening = shell.openNote(key, address);
  if (!offline) await opening;
  await drawn();
  // `blur` есть не у всякого `Element`, а нажатая кнопка — `HTMLElement`.
  if (page.activeElement === from) (from as HTMLElement).blur();
  const front = app
    ?.querySelector('[data-front]')
    ?.getAttribute('data-front') as PageRegionName | null | undefined;
  await awaitHeading(app, page, front ?? 'main', drawn);
};

/**
 * «Скрыть» уведомления: фокус, если пропал, — на заголовок области впереди.
 * Страница при этом не прокручивается: человек остаётся там, где был.
 */
export const hideNote = async (
  shell: Pick<ModuleShell<HTMLElement>, 'forgetNote'>,
  keys: readonly string[],
  front: PageRegionName,
  from: Element,
  drawn: () => Promise<unknown>,
): Promise<void> => {
  const app = from.closest('.app');
  const page = from.ownerDocument;
  for (const key of keys) shell.forgetNote(key);
  await drawn();
  // Осталось следующее — остаться в списке, а не уйти к заголовку.
  if (page.activeElement === page.body)
    app
      ?.querySelector<HTMLElement>('[data-note="more"]')
      ?.focus({ preventScroll: true });
  await awaitHeading(app, page, front, drawn, { preventScroll: true });
};

import type { ModuleShell, PageRegionName } from 'dmg-ui/web-ui';

// Фокус и журнал каркаса примера: знают его разметку — `.app`, область
// `data-region` и заголовок `h1` в ней.

/** Строка журнала о сбое: имя раздела — не личное, остальное не пишем. */
export const faultLine = (module?: string): string =>
  module ? `Сбой раздела ${module}` : 'Сбой страницы';

/** Фокус — на заголовок области; скрытое место его не берёт — берёт видный. */
const toHeading = (
  app: Element | null | undefined,
  region: PageRegionName,
): void => {
  app
    ?.querySelectorAll<HTMLElement>(`[data-region="${region}"] h1`)
    .forEach((heading) => {
      heading.focus();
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

/** Сколько кадров после «Повторить» ждать заголовок — около пяти секунд. */
const HEADING_FRAMES = 300;

/**
 * «Повторить»: кнопка исчезает вместе с местом, которое держала. После чтения
 * фокус, если пропал, — на заголовок той же области. Раздел рисует экран не
 * сразу (код приезжает, React рисует по-своему), поэтому `drawn` — кадр, и
 * заголовок ждётся несколько кадров.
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
  for (let frame = 0; frame < HEADING_FRAMES; frame += 1) {
    await drawn();
    // Свой фокус человека или уже взятый заголовок.
    const active = page.activeElement;
    if (active !== null && active !== page.body) return;
    toHeading(app, region);
  }
};

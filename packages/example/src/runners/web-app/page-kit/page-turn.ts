import type { AddressJson } from 'dmg-ui';
import type { ModuleShell, PageRegionName } from 'dmg-ui/web-ui';

// Поворот — сменилось, что впереди: вкладка называется по экрану, фокус идёт
// на его заголовок. Знает разметку каркаса: область `data-region` и `h1` в ней.

/** Где фокус — набранное человека: уводить нельзя. */
const FIELD =
  'input:not([type="checkbox"], [type="radio"], [type="submit"], [type="button"]), textarea, select, [contenteditable]';
/** Сколько ждать заголовок. */
const WAIT_MS = 5_000;
/** Сколько держать: раздел сменяет заголовок каркаса своим. */
const HELD_MS = 500;
/** Самое большее за кадр: скрытая вкладка кадров не даёт и ожидания не тратит. */
const STEP_MS = 100;

type PageTurnsSpec = {
  readonly browser: Window;
  readonly shell: Pick<ModuleShell<HTMLElement>, 'watch'>;
  address(region: PageRegionName): AddressJson | undefined;
  /** Название экрана для вкладки; не текст `h1`: он остаётся в истории. */
  label(address: AddressJson): string | undefined;
};

const seen = (node: Element): boolean =>
  node.checkVisibility({ visibilityProperty: true });

/**
 * Следить за поворотами; вернуть отписку.
 * @see ./page-turn.test.ts
 */
export const watchTurns = ({
  browser,
  shell,
  address,
  label,
}: PageTurnsSpec): (() => void) => {
  const page = browser.document;
  const name = page.title;
  let place: string | undefined;
  let waited = false;
  let turn = 0;
  /** Был «Назад» или «Вперёд»: место прокрутки возвращает браузер. */
  let back = false;
  const popped = () => {
    back = true;
  };
  // Нажал после «Назад», не сменившего экран, — это уже новый переход.
  const pressed = () => {
    back = false;
  };
  // Захват: раньше слушателя клиента, вставшего при его создании.
  browser.addEventListener('popstate', popped, true);
  browser.addEventListener('click', pressed, true);

  /**
   * `lost` — экран тот же, дождались связи: фокус берётся, только если пропал
   * или был на заголовке.
   */
  const toHeading = async (
    region: PageRegionName,
    mine: number,
    options: FocusOptions,
    lost: boolean,
  ): Promise<void> => {
    const from = page.activeElement;
    let given: HTMLElement | undefined;
    let held = 0;
    let spent = 0;
    let last: number | undefined;
    // Время, а не число кадров: частота экрана у всех разная.
    while (spent < WAIT_MS && held < HELD_MS) {
      const time = await new Promise<number>((done) =>
        browser.requestAnimationFrame(done),
      );
      if (mine !== turn) return;
      const step = last === undefined ? 0 : Math.min(STEP_MS, time - last);
      last = time;
      spent += step;
      const active = page.activeElement as HTMLElement | null;
      const idle = active === null || active === page.body;
      if (given !== undefined) {
        // Фокус на другом узле или снят с живого заголовка — увёл человек.
        if (!idle && active !== given) return;
        if (given.isConnected && seen(given)) {
          if (idle) return;
          held += step;
          continue;
        }
      } else if (!idle) {
        if (active !== from || active.matches(FIELD)) return;
        const own = active.closest(`[data-region="${region}"]`) !== null;
        if (active.tagName !== 'H1' && (own || lost)) return;
      }
      const heading = [
        ...page.querySelectorAll<HTMLElement>(`[data-region="${region}"] h1`),
      ].find(seen);
      if (heading === undefined) continue;
      // Без `tabindex` заголовок фокуса не берёт.
      if (!heading.hasAttribute('tabindex')) heading.tabIndex = -1;
      // Тот же узел под новым адресом: без `blur` программа чтения промолчит.
      if (page.activeElement === heading) heading.blur();
      heading.focus(options);
      given = heading;
      held = 0;
    }
  };

  const stop = shell.watch((bars) => {
    const bar = bars.find((each) => each.front);
    if (bar === undefined || bar.place.kind === 'loading') return;
    const at = address(bar.region);
    // «Нет такой» на адресе чужого экрана его именем вкладку не зовёт.
    const screen =
      at === undefined || bar.place.kind === 'absent' ? undefined : label(at);
    page.title = screen === undefined ? name : `${screen} — ${name}`;
    const next = `${bar.region} ${JSON.stringify(at)}`;
    // Ожидание кончилось любым видом: и отказу нужен фокус на заголовке.
    const arrived = next === place && waited && bar.place.kind !== 'waiting';
    waited = bar.place.kind === 'waiting';
    if (next === place && !arrived) return;
    const first = place === undefined;
    place = next;
    const options = { preventScroll: back };
    back = false;
    turn += 1;
    if (!first) void toHeading(bar.region, turn, options, arrived);
  });

  return () => {
    stop();
    turn += 1;
    browser.removeEventListener('popstate', popped, true);
    browser.removeEventListener('click', pressed, true);
  };
};

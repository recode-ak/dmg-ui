import { describe, expect, it } from 'bun:test';
import { LOST_PAUSES, LostPage } from './lost-page';

const turn = () => new Promise<void>((resolve) => setTimeout(resolve));

/** Страница «Нет связи»: `timers` — ждущие пробы, `answers` — ответы сервера. */
const lost = (ask: () => Promise<boolean> = async () => false) => {
  const timers: { run: () => void; ms: number; off: boolean }[] = [];
  const seen: string[] = [];
  const spec = {
    ask: () => {
      seen.push('ask');
      return ask();
    },
    open: async () => {
      seen.push('open');
    },
    later: (run: () => void, ms: number) => {
      const timer = { run, ms, off: false };
      timers.push(timer);
      return () => {
        timer.off = true;
      };
    },
  };
  const waiting = () => timers.filter((timer) => !timer.off);
  /** Подошёл срок последней ждущей пробы. */
  const tick = async () => {
    const timer = waiting().at(-1);
    if (timer === undefined) throw new Error('пробы не ждут');
    timer.off = true;
    timer.run();
    await turn();
  };
  return { page: new LostPage(spec), spec, timers, seen, waiting, tick };
};

describe('LostPage', () => {
  it('паузы по порядку, дальше по 30 с; первая проба — не сразу', async () => {
    const { page, timers, seen, tick } = lost();

    page.start();
    expect(seen).toEqual([]);
    for (let i = 0; i < 7; i += 1) await tick();

    expect(timers.map(({ ms }) => ms)).toEqual([
      1_000, 2_000, 4_000, 8_000, 16_000, 30_000, 30_000, 30_000,
    ]);
    expect(LOST_PAUSES).toHaveLength(6);
    expect(seen).not.toContain('open');
  });

  it('сервер ответил — страница открывается, проб больше нет', async () => {
    const { page, seen, waiting, tick } = lost(async () => true);

    page.start();
    await tick();

    expect(seen).toEqual(['ask', 'open']);
    expect(waiting()).toEqual([]);
    await page.now();
    expect(seen).toEqual(['ask', 'open']);
  });

  it('«Повторить» отменяет ждущую пробу и ставит одну новую', async () => {
    const { page, timers, waiting } = lost();

    page.start();
    await page.now();

    expect(timers).toHaveLength(2);
    expect(waiting().map(({ ms }) => ms)).toEqual([2_000]);
  });

  it('две пробы разом не идут', async () => {
    const answer = Promise.withResolvers<boolean>();
    const { page, seen } = lost(() => answer.promise);

    page.start();
    const first = page.now();
    await page.now();

    expect(seen).toEqual(['ask']);
    answer.resolve(false);
    await first;
  });

  it('отказ пробы — следующая пауза', async () => {
    const { page, waiting, tick } = lost(() =>
      Promise.reject(new Error('сети нет')),
    );

    page.start();
    await tick();

    expect(waiting().map(({ ms }) => ms)).toEqual([2_000]);
  });

  it('открыть не вышло — пробы идут дальше', async () => {
    const { spec, waiting } = lost(async () => true);
    const page = new LostPage({
      ...spec,
      open: () => Promise.reject(new Error('не открылось')),
    });

    await page.now();

    expect(waiting()).toHaveLength(1);
  });

  it('открыли, а страница та же — «Повторить» открывает снова', async () => {
    const { page, seen, waiting, tick } = lost(async () => true);

    page.start();
    await tick();
    await page.now(true);
    await page.now(true);

    expect(seen).toEqual(['ask', 'open', 'ask', 'open', 'ask', 'open']);
    expect(waiting()).toEqual([]);
  });

  it('после открытия сеть и возврат к вкладке молчат', async () => {
    const { page, seen } = lost(async () => true);

    await page.now();
    await page.now();

    expect(seen).toEqual(['ask', 'open']);
  });

  it('после открытия нажатие без ответа таймер не ставит', async () => {
    let answers = true;
    const { page, seen, waiting } = lost(async () => answers);

    await page.now();
    answers = false;
    await page.now(true);

    expect(seen).toEqual(['ask', 'open', 'ask']);
    expect(waiting()).toEqual([]);
  });
});

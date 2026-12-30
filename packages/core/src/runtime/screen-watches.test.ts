import { describe, expect, test } from 'bun:test';
import { StubRefreshPort } from '../../testing/ui-runtime.fixture';
import { ScreenWatches } from './screen-watches';

// Подписки экземпляра: ключ вклада — `id` и JSON `given`; снимает их только
// принятая загрузка или закрытие.

const HOST = { screen: 'watchUi/host/host', params: {} };
const PLUG = 'watchUi/consumer/first';

const setup = () => {
  const port = new StubRefreshPort();
  return { port, watches: new ScreenWatches(port, HOST, () => {}) };
};

/** Две загрузки подряд с разным `given`; журнал порта — только второй. */
const twice = (first: unknown, second: unknown): string[] => {
  const { port, watches } = setup();
  watches.begin()(PLUG, first);
  watches.settle();
  port.plugLog.length = 0;
  watches.begin()(PLUG, second);
  watches.settle();
  return port.plugLog.map((line) => line.slice(0, 1));
};

describe('ScreenWatches — ключ вклада', () => {
  test('поле-объект с тем же содержимым — подписка прежняя', () => {
    expect(twice({ who: { id: 1 } }, { who: { id: 1 } })).toEqual([]);
  });

  test('поле undefined и нет поля — одно и то же', () => {
    expect(twice({ id: 1, more: undefined }, { id: 1 })).toEqual([]);
  });

  test('другой порядок полей — новая подписка раньше снятия старой', () => {
    expect(twice({ a: 1, b: 2 }, { b: 2, a: 1 })).toEqual(['+', '-']);
  });
});

describe('ScreenWatches — чья загрузка спросила', () => {
  test('спросили из принятой загрузки, из прошлой и после закрытия — порт не зван', () => {
    const { port, watches } = setup();
    const accepted = watches.begin();
    watches.settle();
    accepted(PLUG, {});
    const stale = watches.begin();
    const last = watches.begin();
    stale(PLUG, {});
    watches.close();
    last(PLUG, {});

    expect(port.plugLog).toEqual([]);
    expect(port.watching()).toEqual([]);
    expect(watches.open).toBe(false);
  });

  test('загрузка, начатая после закрытия, подписки не ставит', () => {
    const { port, watches } = setup();
    watches.close();

    watches.begin()(PLUG, {});

    expect(port.watchingPlugs()).toEqual([]);
  });

  test('загрузка не принята — живут и прежние, и новые; следующая принятая снимает лишнее', () => {
    const { port, watches } = setup();
    watches.begin()(PLUG, { id: 1 });
    watches.settle();
    watches.begin()(PLUG, { id: 2 });
    expect(port.watchingPlugs()).toHaveLength(2);

    watches.begin()(PLUG, { id: 3 });
    watches.settle();

    expect(port.watchingPlugs().map((w) => w.given)).toEqual([{ id: 3 }]);
  });

  test('приём без загрузки подписки не трогает', () => {
    const { port, watches } = setup();
    watches.begin()(PLUG, {});
    watches.settle();
    watches.settle();
    expect(port.watchingPlugs()).toHaveLength(1);
  });
});

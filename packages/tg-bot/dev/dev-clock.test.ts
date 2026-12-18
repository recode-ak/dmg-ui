import { describe, expect, test } from 'bun:test';
import type { Timestamp } from 'dmg-core';
import { MemoryLogger } from 'dmg-core/testing';
import { DevClock, devClockCommand } from './dev-clock';

// Часы dev-режима (D-UI-213): `/clock` в трёх формах по зоне продукта, только
// вперёд, колбэк сдвига продукту. Зона `Asia/Oral` — UTC+5 без перехода на
// летнее время; системные часы — момент теста.

const ZONE = 'Asia/Oral';
const HOUR = 60 * 60 * 1000;
/** 18.12.2026 10:00 по зоне. */
const NOW = Date.UTC(2026, 11, 18, 5, 0);
const FORMS =
  'Формы: /clock +30m, +3h, +2d — вперёд на срок; /clock 09:00 — ближайшие 09:00; /clock 25.12 09:00 или 25.12.2026 09:00 — момент. Назад нельзя.';
const STATUS_NOW = 'Часы: сдвига нет, сейчас 18.12.2026 10:00 (Asia/Oral).';

const setup = (
  onShift: (before: Timestamp) => void | Promise<void> = () => {},
  { now = NOW, zone = ZONE }: { now?: Timestamp; zone?: string } = {},
) => {
  const shifts: Timestamp[] = [];
  const logger = new MemoryLogger();
  const clock = new DevClock({
    zone,
    logger,
    now: () => now,
    onShift: async (before) => {
      shifts.push(before);
      await onShift(before);
    },
  });
  const command = (text: string) => devClockCommand(clock, text);
  return { clock, command, shifts, logger };
};

describe('DevClock — сдвиг вперёд', () => {
  test('+2d, затем +1h: часы сдвинуты на сумму, колбэк — с прежним моментом каждый раз, ответ — состояние', async () => {
    const { clock, command, shifts } = setup();

    const reply = await command('/clock +2d');
    await command('/clock +1h');

    expect(reply).toBe(
      'Часы: сдвиг +2 д, сейчас 20.12.2026 10:00 (Asia/Oral).',
    );
    expect(clock.clock()).toBe(NOW + 49 * HOUR);
    expect(shifts).toEqual([NOW, NOW + 48 * HOUR]);
  });

  test('чч:мм — ближайшие по зоне: раньше текущего — завтра, позже — сегодня', async () => {
    const earlier = setup();
    const later = setup();

    await earlier.command('/clock 09:00');
    await later.command('/clock 11:30');

    expect(earlier.clock.clock()).toBe(Date.UTC(2026, 11, 19, 4, 0));
    expect(later.clock.clock()).toBe(Date.UTC(2026, 11, 18, 6, 30));
  });

  test('дд.мм чч:мм и дд.мм.гггг чч:мм — момент по зоне; год по умолчанию — текущий', async () => {
    const short = setup();
    const full = setup();

    await short.command('/clock 25.12 09:00');
    await full.command('/clock 01.01.2027 09:00');

    expect(short.clock.clock()).toBe(Date.UTC(2026, 11, 25, 4, 0));
    expect(full.clock.clock()).toBe(Date.UTC(2027, 0, 1, 4, 0));
  });
});

describe('DevClock — отказы и ответы', () => {
  test.each(['17.12 09:00', '18.12.2026 10:00'])(
    '%s — не позже текущего: «Назад нельзя» с текущим временем; часы и колбэк не тронуты',
    async (arg) => {
      const { clock, command, shifts } = setup();

      const reply = await command(`/clock ${arg}`);

      expect(reply).toBe(`${arg} — уже прошло. Назад нельзя.\n${STATUS_NOW}`);
      expect(clock.clock()).toBe(NOW);
      expect(shifts).toEqual([]);
    },
  );

  test.each([
    '+0m',
    '-1d',
    '+2w',
    '31.02 10:00',
    '25:00',
    '18.12',
    'завтра',
    '01.01 10:00 лишнее',
    '+100000000d',
  ])(
    '%s — мимо формы или за пределами Date: «Не понял», формы и текущее время; часы целы',
    async (arg) => {
      const { clock, command, shifts } = setup();

      const reply = await command(`/clock ${arg}`);

      expect(reply).toBe(`Не понял «${arg}».\n${FORMS}\n${STATUS_NOW}`);
      expect(clock.clock()).toBe(NOW);
      expect(shifts).toEqual([]);
    },
  );

  test('/clock без аргумента — состояние и формы; не /clock — undefined', async () => {
    const { command } = setup();

    expect(await command('/clock')).toBe(`${STATUS_NOW}\n${FORMS}`);
    expect(await command('/clocks +1d')).toBeUndefined();
    expect(await command('Хлеб')).toBeUndefined();
  });

  test('сбой колбэка сдвига: часы сдвинуты, error без данных, ответ называет сбой', async () => {
    const { clock, command, logger } = setup(() => {
      throw new TypeError('задание archiveDoneTasks — 7350001234');
    });

    const reply = await command('/clock +1h');

    expect(clock.clock()).toBe(NOW + HOUR);
    expect(reply).toBe(
      'Часы: сдвиг +1 ч, сейчас 18.12.2026 11:00 (Asia/Oral).\nКолбэк сдвига не удался: часы сдвинуты, наступившие задания могли не пройти; подробности в логе.',
    );
    expect(logger.records.filter((r) => r.level === 'error')).toEqual([
      {
        level: 'error',
        source: 'DevClock',
        message: 'колбэк сдвига не удался',
        meta: { error: 'TypeError' },
      },
    ]);
  });

  test('у потолка: после +99942694d «09:00» (завтра) и «25.12 09:00» — «Не понял», часы и колбэк не тронуты', async () => {
    const { clock, command, shifts } = setup();
    await command('/clock +99942694d');
    const edge = clock.clock();

    for (const arg of ['09:00', '25.12 09:00']) {
      expect(await command(`/clock ${arg}`)).toStartWith(
        `Не понял «${arg}».\n${FORMS}\nЧасы: сдвиг +`,
      );
    }
    expect(clock.clock()).toBe(edge);
    expect(shifts).toEqual([NOW]);
  });

  test('сдвиг вплотную к потолку, затем системные часы ушли на год вперёд — /clock отвечает, а не бросает; дальше потолка — «Не понял»', async () => {
    let now = NOW;
    const clock = new DevClock({
      zone: ZONE,
      logger: new MemoryLogger(),
      now: () => now,
      onShift: () => {},
    });
    await devClockCommand(clock, '/clock +143917480500m');
    now += 365 * 24 * HOUR;

    expect(await devClockCommand(clock, '/clock')).toStartWith('Часы: сдвиг +');
    expect(await devClockCommand(clock, '/clock +1m')).toStartWith(
      'Не понял «+1m».',
    );
    expect(Number.isFinite(new Date(clock.clock()).getTime())).toBe(true);
  });

  test('ровно потолок — предел Date без 100 лет (+143917480500m) — принят; на 1 мс дальше и сам предел — «Не понял»', async () => {
    const edge = setup();
    const beyond = setup(() => {}, { now: NOW + 1 });

    const reply = await edge.command('/clock +143917480500m');
    const refused = await beyond.command('/clock +143917480500m');
    const limit = await setup().command('/clock +143970040500m');

    expect(edge.clock.clock()).toBe(8.64e15 - 36500 * 24 * HOUR);
    expect(reply).toEndWith('сейчас 07.10.275660 05:00 (Asia/Oral).');
    expect(refused).toStartWith('Не понял «+143917480500m».');
    expect(beyond.clock.clock()).toBe(NOW + 1);
    expect(limit).toStartWith('Не понял «+143970040500m».');
  });

  test('у потолка в зоне западнее UTC: местное время под потолком, момент — над ним — «Не понял»', async () => {
    const ceiling = 8.64e15 - 36500 * 24 * HOUR;
    const { clock, command, shifts } = setup(() => {}, {
      now: ceiling - 10 * HOUR,
      zone: 'America/New_York',
    });

    expect(await command('/clock 23:00')).toStartWith('Не понял «23:00».');
    expect(clock.clock()).toBe(ceiling - 10 * HOUR);
    expect(shifts).toEqual([]);
  });

  test('/clock — не метод часов: команду разбирает только допуск DevPersonas', () => {
    const { clock } = setup();

    expect('command' in clock).toBe(false);
  });

  test('зона не IANA — отказ', () => {
    expect(
      () =>
        new DevClock({
          zone: 'Mars/Olympus',
          logger: new MemoryLogger(),
          onShift: () => {},
        }),
    ).toThrow('DevClock: зона «Mars/Olympus» — не зона IANA');
  });
});

describe('DevClock — «завтра» и строка состояния', () => {
  const at = (now: Timestamp, zone = ZONE) => setup(() => {}, { now, zone });

  test('чч:мм, равное текущему времени зоны, — завтра, а не сейчас', async () => {
    const { clock, command } = at(NOW);

    await command('/clock 10:00');

    expect(clock.clock()).toBe(NOW + 24 * HOUR);
  });

  test('около полуночи зоны: в 23:30 «10:00» — завтра утром, в 00:30 «00:10» — следующей ночью', async () => {
    const late = at(Date.UTC(2026, 11, 18, 18, 30));
    const early = at(Date.UTC(2026, 11, 18, 19, 30));

    await late.command('/clock 10:00');
    await early.command('/clock 00:10');

    expect(late.clock.clock()).toBe(Date.UTC(2026, 11, 19, 5, 0));
    expect(early.clock.clock()).toBe(Date.UTC(2026, 11, 19, 19, 10));
  });

  test('сутки в 25 часов (Europe/Berlin, 25.10.2026): в 00:30 «00:10» — 26.10, часы не идут назад', async () => {
    const { clock, command } = at(
      Date.UTC(2026, 9, 24, 22, 30),
      'Europe/Berlin',
    );

    await command('/clock 00:10');

    expect(clock.clock()).toBe(Date.UTC(2026, 9, 25, 23, 10));
  });

  test('составной сдвиг — крупными единицами: «+1 д 2 ч 59 мин»', async () => {
    const { command } = at(NOW);

    await command('/clock +1d');
    await command('/clock +2h');
    const reply = await command('/clock +59m');

    expect(reply).toBe(
      'Часы: сдвиг +1 д 2 ч 59 мин, сейчас 19.12.2026 12:59 (Asia/Oral).',
    );
  });

  test('чч:мм при системных часах с секундами и миллисекундами — ровно на минуте, сдвиг без дробей', async () => {
    const { clock, command } = at(NOW + 17_345);

    const reply = await command('/clock 11:00');

    expect(clock.clock()).toBe(Date.UTC(2026, 11, 18, 6, 0));
    expect(reply).toBe(
      'Часы: сдвиг +1 ч, сейчас 18.12.2026 11:00 (Asia/Oral).',
    );
  });
});

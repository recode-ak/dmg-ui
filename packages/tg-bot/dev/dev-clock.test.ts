import { describe, expect, test } from 'bun:test';
import type { Timestamp } from 'dmg-core';
import { MemoryLogger } from 'dmg-core/testing';
import { DevClock } from './dev-clock';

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
) => {
  const shifts: Timestamp[] = [];
  const logger = new MemoryLogger();
  const clock = new DevClock({
    zone: ZONE,
    logger,
    now: () => NOW,
    onShift: async (before) => {
      shifts.push(before);
      await onShift(before);
    },
  });
  return { clock, shifts, logger };
};

describe('DevClock — сдвиг вперёд', () => {
  test('+2d, затем +1h: часы сдвинуты на сумму, колбэк — с прежним моментом каждый раз, ответ — состояние', async () => {
    const { clock, shifts } = setup();

    const reply = await clock.command('/clock +2d');
    await clock.command('/clock +1h');

    expect(reply).toBe(
      'Часы: сдвиг +2 д, сейчас 20.12.2026 10:00 (Asia/Oral).',
    );
    expect(clock.clock()).toBe(NOW + 49 * HOUR);
    expect(shifts).toEqual([NOW, NOW + 48 * HOUR]);
  });

  test('чч:мм — ближайшие по зоне: раньше текущего — завтра, позже — сегодня', async () => {
    const earlier = setup();
    const later = setup();

    await earlier.clock.command('/clock 09:00');
    await later.clock.command('/clock 11:30');

    expect(earlier.clock.clock()).toBe(Date.UTC(2026, 11, 19, 4, 0));
    expect(later.clock.clock()).toBe(Date.UTC(2026, 11, 18, 6, 30));
  });

  test('дд.мм чч:мм и дд.мм.гггг чч:мм — момент по зоне; год по умолчанию — текущий', async () => {
    const short = setup();
    const full = setup();

    await short.clock.command('/clock 25.12 09:00');
    await full.clock.command('/clock 01.01.2027 09:00');

    expect(short.clock.clock()).toBe(Date.UTC(2026, 11, 25, 4, 0));
    expect(full.clock.clock()).toBe(Date.UTC(2027, 0, 1, 4, 0));
  });
});

describe('DevClock — отказы и ответы', () => {
  test.each(['17.12 09:00', '18.12.2026 10:00'])(
    '%s — не позже текущего: «Назад нельзя» с текущим временем; часы и колбэк не тронуты',
    async (arg) => {
      const { clock, shifts } = setup();

      const reply = await clock.command(`/clock ${arg}`);

      expect(reply).toBe(`${arg} — уже прошло. Назад нельзя.\n${STATUS_NOW}`);
      expect(clock.clock()).toBe(NOW);
      expect(shifts).toEqual([]);
    },
  );

  test.each(['+0m', '-1d', '+2w', '31.02 10:00', '25:00', '18.12', 'завтра'])(
    '%s — мимо формы: «Не понял», формы и текущее время; часы целы',
    async (arg) => {
      const { clock, shifts } = setup();

      const reply = await clock.command(`/clock ${arg}`);

      expect(reply).toBe(`Не понял «${arg}».\n${FORMS}\n${STATUS_NOW}`);
      expect(clock.clock()).toBe(NOW);
      expect(shifts).toEqual([]);
    },
  );

  test('/clock без аргумента — состояние и формы; не /clock — undefined', async () => {
    const { clock } = setup();

    expect(await clock.command('/clock')).toBe(`${STATUS_NOW}\n${FORMS}`);
    expect(await clock.command('/clocks +1d')).toBeUndefined();
    expect(await clock.command('Хлеб')).toBeUndefined();
  });

  test('сбой колбэка сдвига: часы сдвинуты, error без данных, ответ называет сбой', async () => {
    const { clock, logger } = setup(() => {
      throw new TypeError('задание archiveDoneTasks — 7350001234');
    });

    const reply = await clock.command('/clock +1h');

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

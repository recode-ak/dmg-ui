import { describe, expect, test } from 'bun:test';
import { LiveFrame } from './live-frame';

const view = { width: 1200, height: 800 };
const MIN = 120;

describe('LiveFrame.pane — зажим области замечаний', () => {
  test('нет желаемого — 198; по месту меньше, но не меньше 148', () => {
    expect(LiveFrame.pane(undefined, 500)).toBe(198);
    expect(LiveFrame.pane(undefined, 250)).toBe(160);
    expect(LiveFrame.pane(undefined, 200)).toBe(148);
  });

  test('желаемое в пределах — как есть', () => {
    expect(LiveFrame.pane(196, 500)).toBe(196);
  });

  test('сверху — списку остаётся 90; снизу — не меньше 148', () => {
    expect(LiveFrame.pane(900, 500)).toBe(410);
    expect(LiveFrame.pane(10, 500)).toBe(148);
  });

  test('тесно (меньше 148 + 90) — 148', () => {
    expect(LiveFrame.pane(300, 237)).toBe(148);
    expect(LiveFrame.pane(300, 0)).toBe(148);
  });
});

describe('LiveFrame — pane в сохранённом месте', () => {
  test('старая запись без pane читается', () => {
    expect(LiveFrame.parse('{"left":1,"top":2,"height":300}')).toEqual({
      left: 1,
      top: 2,
      height: 300,
    });
  });

  test('негодный pane отброшен, место цело', () => {
    for (const pane of ['"x"', '-1', '1e400', 'null']) {
      expect(
        LiveFrame.parse(`{"left":1,"top":2,"height":300,"pane":${pane}}`),
      ).toEqual({ left: 1, top: 2, height: 300 });
    }
  });

  test('годный pane читается и переживает зажим в окно как желаемый', () => {
    const saved = LiveFrame.parse('{"left":1,"top":2,"height":300,"pane":900}');

    expect(LiveFrame.resolve(saved, view, MIN).pane).toBe(900);
    expect(LiveFrame.resolve({ pane: 0 }, view, MIN).pane).toBe(0);
  });
});

describe('LiveFrame.parse — сохранённое во вкладке', () => {
  test('ключ — свой, не запись прогона (`<title>#<version>`)', () => {
    expect(LiveFrame.KEY).toBe('dmg-ui/live:panel');
  });

  test('массив, строка с разметкой, `__proto__` — пусто', () => {
    for (const raw of ['[1,2,3]', '"<b>x</b>"', '{"__proto__":{"left":5}}']) {
      expect(LiveFrame.parse(raw)).toEqual({});
    }
  });

  test('числа — как есть', () => {
    expect(LiveFrame.parse('{"left":10,"top":20,"height":300}')).toEqual({
      left: 10,
      top: 20,
      height: 300,
    });
  });

  test('мусор — пусто: не JSON, не объект, null, нет записи', () => {
    for (const raw of ['{', '42', '"x"', 'null', null]) {
      expect(LiveFrame.parse(raw)).toEqual({});
    }
  });

  test('поле не число, отрицательное, бесконечное — отброшено, прочие целы', () => {
    expect(
      LiveFrame.parse('{"left":"10","top":-1,"height":1e400,"extra":5}'),
    ).toEqual({});
    expect(LiveFrame.parse('{"left":0,"top":"x","height":200}')).toEqual({
      left: 0,
      height: 200,
    });
  });
});

describe('LiveFrame.resolve и clamp — в окне', () => {
  test('нет сохранённого — справа сверху, высота по умолчанию', () => {
    expect(LiveFrame.resolve({}, view, MIN)).toEqual({
      left: 1200 - 340 - 8,
      top: 8,
      height: 640,
    });
  });

  test('окно ниже высоты по умолчанию — до нижнего края с отступом', () => {
    expect(LiveFrame.resolve({}, { width: 1200, height: 400 }, MIN)).toEqual({
      left: 852,
      top: 8,
      height: 400 - 8 - 8,
    });
  });

  test('сохранённое внутри окна — как есть', () => {
    const box = { left: 100, top: 50, height: 300 };
    expect(LiveFrame.resolve(box, view, MIN)).toEqual(box);
  });

  test('окно стало меньше — панель зажата в видимую область', () => {
    expect(
      LiveFrame.clamp(
        { left: 1100, top: 700, height: 600 },
        { width: 800, height: 600 },
        MIN,
      ),
    ).toEqual({ left: 800 - 340, top: 600 - MIN - 8, height: MIN });
  });

  test('высота: не ниже min, не ниже края окна; левее и выше нуля — ноль', () => {
    expect(
      LiveFrame.clamp({ left: -5, top: -5, height: 10 }, view, MIN),
    ).toEqual({
      left: 0,
      top: 0,
      height: MIN,
    });
    expect(
      LiveFrame.clamp({ left: 0, top: 100, height: 5000 }, view, MIN),
    ).toEqual({
      left: 0,
      top: 100,
      height: 800 - 100 - 8,
    });
  });

  test('окно уже панели и ниже min — к нулю, высота по окну', () => {
    expect(
      LiveFrame.clamp(
        { left: 50, top: 50, height: 300 },
        { width: 200, height: 100 },
        MIN,
      ),
    ).toEqual({
      left: 0,
      top: 0,
      height: 100 - 8,
    });
  });
});

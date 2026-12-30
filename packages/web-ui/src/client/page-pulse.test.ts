import { describe, expect, test } from 'bun:test';
import { ManualPageClock } from '../../testing';
import { PagePulse } from './page-pulse';

// Пульс соединения на подставных часах. Сон — `ManualPageClock.sleep`: время
// идёт, а таймеры стоят; отрицательный сон — часы ушли назад.

const rig = () => {
  const clock = new ManualPageClock();
  const log: string[] = [];
  const pulse = new PagePulse({
    clock,
    ask: () => log.push('ask'),
    lost: () => {
      log.push('lost');
      pulse.stop();
    },
  });
  return { clock, log, pulse };
};

describe('PagePulse — по молчанию', () => {
  test('таймер один: новый вопрос снимает прежний', () => {
    const { clock, pulse } = rig();

    pulse.check();

    expect(clock.pending()).toEqual([10_000]);
  });

  test('30 с тишины — вопрос, ещё 10 с — обрыв, таймеров не осталось', () => {
    const { clock, log } = rig();
    clock.advance(29_999);
    expect(log).toEqual([]);
    clock.advance(1);
    expect(log).toEqual(['ask']);
    clock.advance(9_999);
    expect(log).toEqual(['ask']);
    clock.advance(1);
    expect(log).toEqual(['ask', 'lost']);
    expect(clock.pending()).toEqual([]);
  });

  test('любой кадр — ответ; кадры идут — вопросов нет', () => {
    const { clock, log, pulse } = rig();
    for (let n = 0; n < 20; n += 1) {
      clock.advance(20_000);
      pulse.heard();
    }
    expect(log).toEqual([]);
    clock.advance(30_000);
    clock.advance(9_000);
    pulse.heard();
    clock.advance(29_000);
    expect(log).toEqual(['ask']);
    expect(clock.pending()).toHaveLength(1);
  });

  test('таймер опоздал — вопрос заново, а не обрыв', () => {
    const { clock, log } = rig();
    clock.advance(30_000);
    clock.sleep(3_600_000);
    clock.advance(10_000);
    expect(log).toEqual(['ask', 'ask']);
    clock.advance(10_000);
    expect(log).toEqual(['ask', 'ask', 'lost']);
  });

  test('фоновая вкладка: таймер тишины опоздал на часы — вопрос, не обрыв', () => {
    const { clock, log } = rig();
    clock.sleep(3_600_000);
    clock.advance(30_000);
    expect(log).toEqual(['ask']);
  });

  test('часы ушли назад, пока тихо, — вопрос, а не тишина на час', () => {
    const { clock, log } = rig();
    clock.sleep(-3_600_000);
    clock.advance(30_000);
    expect(log).toEqual(['ask']);
  });

  test('часы ушли назад, пока ждали ответа, — вопрос заново', () => {
    const { clock, log } = rig();
    clock.advance(30_000);
    clock.sleep(-3_600_000);
    clock.advance(10_000);
    expect(log).toEqual(['ask', 'ask']);
  });

  test('stop() — таймеров нет', () => {
    const { clock, log, pulse } = rig();
    pulse.stop();
    expect(clock.pending()).toEqual([]);
    clock.advance(60_000);
    expect(log).toEqual([]);
  });
});

describe('PagePulse — по поводу', () => {
  test('вопрос сразу, второй — только после ответа', () => {
    const { clock, log, pulse } = rig();
    for (let n = 0; n < 50; n += 1) pulse.check();
    expect(log).toEqual(['ask']);
    pulse.heard();
    pulse.check();
    expect(log).toEqual(['ask', 'ask']);
    clock.advance(10_000);
    expect(log).toEqual(['ask', 'ask', 'lost']);
  });

  test('спал 2 минуты и вернулся — обрыв без вопроса; меньше — вопрос', () => {
    const long = rig();
    long.clock.sleep(120_000);
    long.pulse.check();
    expect(long.log).toEqual(['lost']);
    const short = rig();
    short.clock.sleep(119_999);
    short.pulse.check();
    expect(short.log).toEqual(['ask']);
  });

  test('уснул с вопросом на 60 с — новый вопрос сразу, обрыв через 10 с, а не 20', () => {
    const { clock, log, pulse } = rig();
    pulse.check();
    clock.sleep(60_000);
    pulse.check();
    expect(log).toEqual(['ask', 'ask']);
    clock.advance(10_000);
    expect(log).toEqual(['ask', 'ask', 'lost']);
  });

  test('вопрос старше 10 с — повторён; моложе — ждём его', () => {
    const young = rig();
    young.pulse.check();
    young.clock.sleep(9_999);
    young.pulse.check();
    expect(young.log).toEqual(['ask']);
    const old = rig();
    old.pulse.check();
    old.clock.sleep(10_000);
    old.pulse.check();
    expect(old.log).toEqual(['ask', 'ask']);
  });

  test('вопрос из будущего (часы назад) — спрошено снова', () => {
    const { clock, log, pulse } = rig();
    pulse.check();
    clock.sleep(-1);
    pulse.check();
    expect(log).toEqual(['ask', 'ask']);
  });

  test('вызов: кадр 9 с назад — молчит, 10 с назад — спрашивает', () => {
    const { clock, log, pulse } = rig();
    clock.advance(9_999);
    pulse.calling();
    expect(log).toEqual([]);
    clock.advance(1);
    pulse.calling();
    expect(log).toEqual(['ask']);
  });

  test('вызов после сна от 120 с — обрыв без вопроса', () => {
    const { clock, log, pulse } = rig();
    clock.sleep(120_000);
    pulse.calling();
    expect(log).toEqual(['lost']);
  });
});

import { describe, expect, it } from 'bun:test';
import { PageRelease } from './page-release';

const turn = () => new Promise<void>((resolve) => setTimeout(resolve));

/** Проверка выпуска: `answers` — чем сервер отвечает по очереди. */
const release = (...answers: (number | Error)[]) => {
  const seen = { asked: 0, told: 0 };
  const made = new PageRelease({
    ask: async () => {
      seen.asked += 1;
      const answer = answers.shift() ?? 200;
      if (answer instanceof Error) throw answer;
      return answer;
    },
    outdated: () => {
      seen.told += 1;
    },
  });
  return { made, seen };
};

describe('PageRelease — вышел ли новый выпуск', () => {
  it('404 — сказано один раз, дальше не спрашивает', async () => {
    const { made, seen } = release(404, 404);

    await made.check();
    await made.check();

    expect(seen).toEqual({ asked: 1, told: 1 });
  });

  it.each([
    ['200', 200],
    ['503', 503],
    ['нет связи', new Error('нет связи')],
  ])('%s — молчит, следующая проверка идёт', async (_, answer) => {
    const { made, seen } = release(answer, 404);

    await made.check();
    expect(seen.told).toBe(0);
    await made.check();

    expect(seen).toEqual({ asked: 2, told: 1 });
  });

  it('поводы при идущей проверке — одна проверка после неё', async () => {
    const { made, seen } = release(200, 404);

    const first = made.check();
    void made.check();
    void made.check();
    expect(seen.asked).toBe(1);
    await first;

    expect(seen).toEqual({ asked: 2, told: 1 });
  });

  it('идущая сказала сама — повода не повторяет', async () => {
    const { made, seen } = release(404, 404);

    await Promise.all([made.check(), made.check()]);

    expect(seen).toEqual({ asked: 1, told: 1 });
  });

  it('кусок не приехал — спрошено, а отказ доходит до места', async () => {
    const { made, seen } = release(404);
    const failure = new Error('нет куска');

    await expect(made.chunk(Promise.reject(failure))).rejects.toBe(failure);
    await turn();

    expect(seen.told).toBe(1);
  });

  it('кусок приехал — не спрашивает', async () => {
    const { made, seen } = release();

    expect(await made.chunk(Promise.resolve('код'))).toBe('код');
    expect(seen.asked).toBe(0);
  });
});

import { describe, expect, it } from 'bun:test';
import { PAGE_PATIENT_MS, PAGE_WAIT_MS, PageWorker } from './page-worker';

const turn = () => new Promise<void>((resolve) => setTimeout(resolve));

const request = (
  path: string,
  part: Partial<Pick<Request, 'method' | 'mode' | 'destination'>> = {},
) => ({
  method: 'GET',
  mode: 'navigate' as Request['mode'],
  destination: 'document' as Request['destination'],
  url: `http://example.test${path}`,
  ...part,
});

/** Worker с ручным сроком: `expire` — срок вышел. */
const worker = () => {
  const slept: number[] = [];
  const timers: (() => void)[] = [];
  const page = new PageWorker({
    lost: () => new Response('нет связи', { status: 503 }),
    sleep: (ms) => {
      slept.push(ms);
      return new Promise<void>((done) => timers.push(done));
    },
  });
  return {
    page,
    slept,
    expire: () => {
      for (const done of timers.splice(0)) done();
    },
  };
};

const silent = () => new Promise<Response>(() => {});

/** Ответ, если он уже есть; иначе `undefined`. */
const settled = async (answer: Promise<Response>) => {
  let got: Response | undefined;
  void answer.then((response) => {
    got = response;
  });
  await turn();
  return got;
};

describe('PageWorker.takes — только открытие страницы', () => {
  it.each(['/', '/tasks/1?page=2'])('берёт %s', (path) => {
    expect(PageWorker.takes(request(path))).toBe(true);
  });

  it.each([
    ['POST', request('/', { method: 'POST' })],
    ['HEAD', request('/', { method: 'HEAD' })],
    ['iframe', request('/', { destination: 'iframe' })],
    ['скрипт', request('/a.js', { mode: 'cors', destination: 'script' })],
    ['запрос кода', request('/', { mode: 'cors', destination: '' })],
    ['возврат входа', request('/_back?code=1')],
    ['служебный', request('/_guest')],
  ])('мимо: %s', (_, given) => {
    expect(PageWorker.takes(given)).toBe(false);
  });
});

describe('PageWorker.answer', () => {
  it.each([200, 302, 404, 500])('ответ %i — как есть', async (status) => {
    const { page } = worker();
    const real = new Response(null, { status });

    expect(await page.answer(async () => real)).toBe(real);
  });

  it.each([502, 503, 504])('%i от прокси — «Нет связи»', async (status) => {
    const { page } = worker();

    const got = await page.answer(
      async () => new Response('прокси', { status }),
    );

    expect(await got.text()).toBe('нет связи');
  });

  it.each([
    ['отклонённый', () => Promise.reject(new Error('сети нет'))],
    [
      'брошенный сразу',
      (): Promise<Response> => {
        throw new Error('сети нет');
      },
    ],
  ])('запрос %s — «Нет связи», а не отказ', async (_, load) => {
    const { page } = worker();

    const got = await page.answer(load);

    expect(got.status).toBe(503);
    expect(await got.text()).toBe('нет связи');
  });

  it('сервер молчит — «Нет связи» ровно по сроку', async () => {
    const { page, slept, expire } = worker();

    const answer = page.answer(silent);

    expect(await settled(answer)).toBeUndefined();
    expect(slept).toEqual([PAGE_WAIT_MS]);
    expect(PAGE_WAIT_MS).toBe(3_000);
    expire();
    expect(await (await answer).text()).toBe('нет связи');
  });

  it('после wait() один ответ ждут 30 с, следующий — снова 3 с', async () => {
    const { page, slept, expire } = worker();
    const slow = Promise.withResolvers<Response>();

    page.wait();
    const patient = page.answer(() => slow.promise);

    expect(await settled(patient)).toBeUndefined();
    expect(slept).toEqual([PAGE_PATIENT_MS]);
    expect(PAGE_PATIENT_MS).toBe(30_000);
    const real = new Response('страница');
    slow.resolve(real);
    expect(await patient).toBe(real);

    const next = page.answer(silent);
    expect(slept.at(-1)).toBe(PAGE_WAIT_MS);
    expire();
    expect((await next).status).toBe(503);
  });

  it('и после wait() молчащая сеть кончается «Нет связи»', async () => {
    const { page, expire } = worker();

    page.wait();
    const answer = page.answer(silent);
    await turn();
    expire();

    expect((await answer).status).toBe(503);
  });

  it('после wait() отказ сети — «Нет связи» сразу', async () => {
    const { page } = worker();

    page.wait();
    const got = await page.answer(() => Promise.reject(new Error('нет')));

    expect(got.status).toBe(503);
  });
});

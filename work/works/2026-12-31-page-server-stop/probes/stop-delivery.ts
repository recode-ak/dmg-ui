// biome-ignore-all lint: разовая проба
import { connect } from 'node:net';

// ответ N байт → close(1001) → сразу stop(true): доходит ли ответ. + мёртвые клиенты
const t0 = Date.now();
const L = (...a: unknown[]) =>
  console.log(String(Date.now() - t0).padStart(5), ...a);
const mk = () => {
  const s: any = Bun.serve({
    port: 0,
    hostname: '127.0.0.1',
    async fetch(r: Request, b: any) {
      const p = new URL(r.url).pathname;
      if (p === '/ws')
        return b.upgrade(r) ? undefined : new Response('no', { status: 400 });
      if (p === '/slow') {
        await Bun.sleep(100);
        s.httpDone?.();
        return new Response('done', { headers: { 'Set-Cookie': 'a=b' } });
      }
      return new Response('ok');
    },
    websocket: {
      maxPayloadLength: 1e7,
      backpressureLimit: 3 << 20,
      closeOnBackpressureLimit: true,
      sendPings: true,
      idleTimeout: 60,
      open(w: any) {
        s.ws = w;
      },
      message() {},
      close(_: any, c: number) {
        s.closed = c;
      },
    },
  });
  return s;
};
for (const size of [100, 1 << 20]) {
  let ok = 0;
  for (let i = 0; i < 20; i++) {
    const s = mk();
    const w = new WebSocket(`ws://127.0.0.1:${s.port}/ws`);
    let got = 0,
      code = 0;
    w.onmessage = (e) => (got = (e.data as string).length);
    const cl = new Promise<void>(
      (r) =>
        (w.onclose = (e) => {
          code = e.code;
          r();
        }),
    );
    await new Promise((r) => (w.onopen = r));
    s.stop(false);
    s.ws.send('x'.repeat(size));
    s.ws.close(1001);
    await s.stop(true);
    await cl;
    if (got === size && code === 1001) ok++;
    else if (i < 2) L('потеря', size, got, code);
  }
  L(`ответ ${size} байт, close, сразу stop(true): дошло ${ok}/20`);
}
{
  let ok = 0;
  for (let i = 0; i < 20; i++) {
    const s = mk();
    const done = new Promise<void>((r) => (s.httpDone = r));
    const h = fetch(`http://127.0.0.1:${s.port}/slow`).then(
      (r) => r.status,
      (e) => e.code,
    );
    await Bun.sleep(20);
    s.stop(false);
    await done;
    await s.stop(true);
    if ((await h) === 200) ok++;
  }
  L(`HTTP: конец обработчика → stop(true): дошло ${ok}/20`);
}
{
  let ok = 0;
  for (let i = 0; i < 20; i++) {
    const s = mk();
    const h = fetch(`http://127.0.0.1:${s.port}/slow`).then(
      (r) => r.status,
      (e) => e.code,
    );
    await Bun.sleep(20);
    await s.stop(false);
    if ((await h) === 200) ok++;
  }
  L(`HTTP: дождаться stop(false): дошло ${ok}/20`);
}
const raw = (s: any, t: string) =>
  new Promise<any>((r) => {
    const c = connect(s.port, '127.0.0.1', () => {
      c.write(t);
      r(c);
    });
    c.on('error', () => {});
  });
const HS =
  'GET /ws HTTP/1.1\r\nHost: a\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\r\n';
{
  const s = mk();
  const c = await raw(s, HS);
  c.pause();
  await Bun.sleep(50);
  const t = Date.now();
  let when = -1;
  s.stop(false).then(() => (when = Date.now() - t));
  s.ws.close(1001);
  await Bun.sleep(20);
  L(
    'клиент не отвечает на close: событие close на сервере',
    s.closed,
    'stop(false) через',
    when,
  );
  await Bun.sleep(8000);
  L('  через 8с stop(false):', when);
  const t2 = Date.now();
  await s.stop(true);
  L(
    '  stop(true) после stop(false) разрешился через',
    Date.now() - t2,
    'первое обещание',
    when,
  );
}
{
  const s = mk();
  const _c = await raw(s, 'GET / HTTP/1.1\r\nHost: a\r\nX: ');
  await Bun.sleep(50);
  const t = Date.now();
  let when = -1;
  s.stop(false).then(() => (when = Date.now() - t));
  await Bun.sleep(300);
  L('недосланные заголовки: stop(false) через', when);
  await s.stop(true);
  L('  затем stop(true) ок');
}
{
  const s = mk();
  const w = new WebSocket(`ws://127.0.0.1:${s.port}/ws`);
  await new Promise((r) => (w.onopen = r));
  w.close();
  await Bun.sleep(50);
  const r = [];
  try {
    r.push(`send ${s.ws.send('x')}`);
  } catch (_e) {
    r.push('send бросил');
  }
  try {
    s.ws.close(1001);
    r.push('close ок');
  } catch (_e) {
    r.push('close бросил');
  }
  L('закрытый сокет:', r.join(', '));
  s.stop(true);
}
process.exit(0);

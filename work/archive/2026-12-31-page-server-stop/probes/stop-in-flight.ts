// biome-ignore-all lint: разовая проба
// server.stop(force?) при живом сокете с начатым обработчиком и HTTP в полёте
const force = process.argv[2] === 'true';
const t0 = Date.now();
const L = (...a: unknown[]) =>
  console.log(String(Date.now() - t0).padStart(5), ...a);
const s = Bun.serve({
  port: 0,
  hostname: '127.0.0.1',
  async fetch(r, b) {
    const p = new URL(r.url).pathname;
    if (p === '/ws')
      return b.upgrade(r) ? undefined : new Response('no', { status: 400 });
    if (p === '/slow') {
      L('srv: http начат');
      await Bun.sleep(500);
      L('srv: http закончен, aborted=', r.signal.aborted);
      return new Response('done');
    }
    return new Response('ok');
  },
  websocket: {
    open() {},
    async message(w, d) {
      L('srv: кадр', d);
      await Bun.sleep(500);
      const n = w.send(`ответ ${d}`);
      L('srv: send вернул', n, 'readyState', w.readyState);
    },
    close(_w, c) {
      L('srv: close', c);
    },
  },
});
const u = `127.0.0.1:${s.port}`;
const w = new WebSocket(`ws://${u}/ws`);
w.onmessage = (e) => L('cli: получил', e.data);
w.onclose = (e) => L('cli: закрыт', e.code);
await new Promise((r) => (w.onopen = r));
w.send('1');
const h = fetch(`http://${u}/slow`).then(
  async (r) => L('cli: http', r.status, await r.text()),
  (e) => L('cli: http сбой', e.code ?? e.name),
);
await Bun.sleep(100);
L('stop(', force, ')');
const st = s.stop(force);
let done = false;
st.then(() => {
  done = true;
  L('stop разрешился');
});
await Bun.sleep(100);
try {
  w.send('2-после-stop');
} catch (_e) {
  L('cli send бросил');
}
await fetch(`http://${u}/`).then(
  (r) => L('cli: новый http', r.status),
  (e) => L('cli: новый http сбой', e.code),
);
await h;
await Bun.sleep(900);
L('done?', done, 'pendingWS', s.pendingWebSockets);
if (!done) {
  w.close();
  await Bun.sleep(100);
  L('после close клиента done?', done);
}
if (!done) {
  s.stop(true);
  await Bun.sleep(100);
  L('после stop(true) done?', done);
}
process.exit(0);

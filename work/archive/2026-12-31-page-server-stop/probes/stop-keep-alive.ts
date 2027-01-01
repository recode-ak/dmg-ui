// biome-ignore-all lint: разовая проба
// готовые keep-alive соединения после stop(false) и мусор TCP
import { connect } from 'node:net';

const s = Bun.serve({
  port: 0,
  hostname: '127.0.0.1',
  error() {
    return new Response(null, { status: 500 });
  },
  async fetch(r) {
    const p = new URL(r.url).pathname;
    if (p === '/slow') await Bun.sleep(400);
    return new Response(`ok ${p}`);
  },
});
const open = () =>
  new Promise<any>((r) => {
    const c = connect(s.port!, '127.0.0.1', () => r(c));
    (c as any).log = [];
    c.on('data', (d) => (c as any).log.push(String(d).split('\r\n')[0]));
    c.on('close', () => (c as any).log.push('CLOSED'));
    c.on('error', (e) => (c as any).log.push(`ERR ${(e as any).code}`));
  });
for (const [n, t] of Object.entries({
  мусор: '\x00\xff\x01мусор\r\n\r\n',
  'без Host': 'GET / HTTP/1.1\r\n\r\n',
  'битый Host': 'GET / HTTP/1.1\r\nHost: %%%[[\r\n\r\n',
  'абс. путь': 'GET http://[::bad/ HTTP/1.1\r\nHost: a\r\n\r\n',
  'путь без /': 'GET foo HTTP/1.1\r\nHost: a\r\n\r\n',
  'битый %': 'GET /%zz%ff HTTP/1.1\r\nHost: a\r\n\r\n',
  '//': 'GET // HTTP/1.1\r\nHost: a\r\n\r\n',
  'две длины':
    'POST /_guest HTTP/1.1\r\nHost: a\r\nContent-Length: 5\r\nContent-Length: 6\r\n\r\nabcde',
  длинный: `GET /${'a'.repeat(40000)} HTTP/1.1\r\nHost: a\r\n\r\n`,
})) {
  const c = await open();
  c.write(Buffer.from(t, 'latin1'));
  await Bun.sleep(80);
  console.log(n, '→', JSON.stringify(c.log));
  c.destroy();
}
const idle = await open();
idle.write('GET /a HTTP/1.1\r\nHost: a\r\n\r\n');
const busy = await open();
busy.write('GET /slow HTTP/1.1\r\nHost: a\r\n\r\n');
await Bun.sleep(100);
const t = Date.now();
let when = -1;
s.stop(false).then(() => (when = Date.now() - t));
await Bun.sleep(50);
console.log('после stop(false): idle', idle.log, 'busy', busy.log);
idle.write('GET /b HTTP/1.1\r\nHost: a\r\n\r\n');
await Bun.sleep(100);
console.log('idle новый запрос', idle.log);
await Bun.sleep(400);
busy.write('GET /c HTTP/1.1\r\nHost: a\r\n\r\n');
await Bun.sleep(100);
console.log('busy', busy.log, 'stop разрешился через', when);
process.exit(0);

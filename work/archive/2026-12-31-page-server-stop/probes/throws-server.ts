// biome-ignore-all lint: разовая проба
const k = process.argv[2]!;
const boom = () => {
  throw new Error('x');
};
const s = Bun.serve({
  port: 0,
  hostname: '127.0.0.1',
  error() {
    return new Response(null, { status: 500 });
  },
  async fetch(r, b) {
    const p = new URL(r.url).pathname;
    if (p === '/ws')
      return b.upgrade(r) ? undefined : new Response('no', { status: 400 });
    if (p === '/bg') {
      if (k === 'timer-sync') setTimeout(boom, 10);
      if (k === 'floating') void Promise.reject(new Error('x'));
    }
    if (p === '/late' && k === 'late-reject') {
      const q = (async () => {
        await Bun.sleep(10);
        boom();
      })();
      await Bun.sleep(50);
      await q.catch(() => {});
    }
    if (p === '/bg' && k === 'fetch-async') throw new Error('x');
    return new Response('ok');
  },
  websocket: {
    open() {
      if (k === 'open-sync') boom();
      if (k === 'open-async') return Promise.reject(new Error('x')) as never;
    },
    message() {
      if (k === 'msg-sync') boom();
      if (k === 'msg-async') return Promise.reject(new Error('x')) as never;
    },
    close() {
      if (k === 'close-sync') boom();
      if (k === 'close-async') return Promise.reject(new Error('x')) as never;
    },
  },
});
if (process.argv[3] === 'guard') {
  process.on('unhandledRejection', () => console.error('G:rej'));
  process.on('uncaughtException', () => console.error('G:exc'));
}
console.log(s.port);

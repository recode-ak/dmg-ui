// biome-ignore-all lint: разовая проба
for (const g of ['', 'guard'])
  for (const k of [
    'open-sync',
    'open-async',
    'msg-sync',
    'msg-async',
    'close-sync',
    'close-async',
    'timer-sync',
    'floating',
    'late-reject',
    'fetch-async',
  ]) {
    const c = Bun.spawn(['bun', `${import.meta.dir}/throws-server.ts`, k, g], {
      stdin: 'ignore',
      stdout: 'pipe',
      stderr: 'pipe',
    });
    const rd = c.stdout.getReader();
    const port = new TextDecoder().decode((await rd.read()).value).trim();
    const u = `127.0.0.1:${port}`;
    const w = new WebSocket(`ws://${u}/ws`);
    await new Promise((r) => {
      w.onopen = r;
      w.onerror = r;
      w.onclose = r;
    });
    try {
      w.send('a');
    } catch {}
    await Bun.sleep(80);
    w.close();
    await Bun.sleep(30);
    for (const p of ['/bg', '/late'])
      await fetch(`http://${u}${p}`).catch(() => {});
    await Bun.sleep(100);
    const r = await fetch(`http://${u}/`).then(
      (r) => r.status,
      (e) => e.code,
    );
    console.log(
      (g || '-').padEnd(6),
      k.padEnd(12),
      'код',
      c.exitCode,
      'ответ',
      r,
    );
    c.kill();
    await c.exited;
  }

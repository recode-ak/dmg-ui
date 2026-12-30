/** Борис примера — тот же uuid, что в людях раннера `web`. */
export const BORIS = '00000000-0000-4000-8000-000000000002';

type Answer = { readonly ok: boolean; readonly value?: unknown };

/**
 * Анна по своему соединению, без второй вкладки: у вкладок одного браузера
 * cookie общая. Ставит задачу и назначает её.
 */
export const notesAnna = async (origin: string) => {
  const entered = await fetch(`${origin}/_enter/anna`, {
    method: 'POST',
    headers: { origin },
    redirect: 'manual',
  });
  const cookie = entered.headers.get('set-cookie')?.split(';')[0] ?? '';
  const socket = new WebSocket(`${origin.replace('http', 'ws')}/_socket`, {
    headers: { cookie, origin },
  });
  const waiting = new Map<string, (result: Answer) => void>();
  const hello = Promise.withResolvers<void>();
  socket.onerror = () => hello.reject(new Error('Анна не соединилась'));
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(String(data));
    if (message.kind === 'hello') hello.resolve();
    if (message.kind === 'result') waiting.get(message.id)?.(message.result);
  };
  await hello.promise;

  let calls = 0;
  const call = async (uc: string, input: unknown) => {
    calls += 1;
    const id = `anna-${calls}`;
    const answered = Promise.withResolvers<Answer>();
    waiting.set(id, answered.resolve);
    socket.send(
      JSON.stringify({
        kind: 'call',
        id,
        call: { module: 'todo', uc, input, requestId: crypto.randomUUID() },
      }),
    );
    const result = await answered.promise;
    if (!result.ok) throw new Error(`${uc}: ${JSON.stringify(result)}`);
    return result.value;
  };

  return {
    async assign(title: string, assigneeId: string): Promise<void> {
      const created = (await call('createTask', { title })) as {
        taskId: string;
      };
      await call('assignTask', { taskId: created.taskId, assigneeId });
    },
    close: () => socket.close(),
  };
};

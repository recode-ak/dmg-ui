// `GET` своими байтами: `fetch` не даёт послать в заголовке одиночный байт A0.

/** Тело ответа; `cookie` уходит в latin1 — знак `\u00a0` одним байтом. */
export const rawGet = async (
  port: number,
  path: string,
  cookie: string,
): Promise<string> => {
  const chunks: Buffer[] = [];
  const done = Promise.withResolvers<void>();
  const socket = await Bun.connect({
    hostname: '127.0.0.1',
    port,
    socket: {
      data: (_, chunk) => void chunks.push(Buffer.from(chunk)),
      close: () => done.resolve(),
      error: (_, error) => done.reject(error),
    },
  });
  socket.write(
    Buffer.from(
      `GET ${path} HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nCookie: ${cookie}\r\nConnection: close\r\n\r\n`,
      'latin1',
    ),
  );
  await done.promise;
  const answer = Buffer.concat(chunks).toString();
  return answer.slice(answer.indexOf('\r\n\r\n') + 4);
};

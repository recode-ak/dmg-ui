import type { OpenSockets } from './open-sockets';

/**
 * Спросить заново по каждому открытому пропуску и закрыть неизвестные: после
 * `passes.forgetPerson(uuid)` или отзыва у приложения. Порт бросил —
 * соединение тоже закрыто. Не отклоняется.
 * @see ../server/page-server-sign-in.test.ts
 */
export const recheckSockets = async (
  opened: OpenSockets,
  person: (token: string) => Promise<string | undefined>,
  logger: { error(source: string, message: string): void },
  source: string,
): Promise<void> => {
  await Promise.all(
    opened.passes().map(async (token) => {
      let uuid: string | undefined;
      try {
        uuid = await person(token);
      } catch {
        // Текст броска не пишется: в нём может быть пропуск.
        logger.error(source, 'пропуск не перепроверен, соединение закрыто');
      }
      if (uuid === undefined) opened.close(token);
    }),
  );
};

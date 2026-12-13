import { DataPath } from './data-path';
import type { NormalizedSocketAt, SocketAtSpec } from './socket-def.types';

/**
 * Места вкладов у хозяина — экрана или уведомления: одна сверка и одна
 * форма для обоих.
 */
export const SocketAt = {
  /**
   * Места хозяина `owner` («Экран x», «Уведомление x»); путь пустой или с
   * пустым шагом, одно место дважды — бросок с именами.
   */
  checked(
    specs: readonly SocketAtSpec[] | undefined,
    owner: string,
  ): readonly SocketAtSpec[] {
    const seen = new Set<string>();
    for (const { socket, at } of specs ?? []) {
      if (seen.has(socket.name)) {
        throw new Error(`${owner}: место ${socket.name} дважды`);
      }
      seen.add(socket.name);
      if (DataPath.malformed(at)) {
        throw new Error(
          `${owner}, место ${socket.name}: путь «${at}» пустой или с пустым шагом`,
        );
      }
    }
    return specs ?? [];
  },

  /** Места в нормализованной форме; без мест — ключа нет. */
  normalized(specs: readonly SocketAtSpec[]): {
    readonly sockets?: readonly NormalizedSocketAt[];
  } {
    return specs.length === 0
      ? {}
      : {
          sockets: specs.map(({ socket, at }) => ({
            socket: socket.name,
            at,
          })),
        };
  },
} as const;

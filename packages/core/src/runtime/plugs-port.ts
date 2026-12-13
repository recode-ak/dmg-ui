import type { PlugShow } from '../manifest/plug-show';
import type { PlugShowOf } from '../manifest/plug-show.types';
import type { AnySocketDef, SocketAtSpec } from '../manifest/socket-def.types';
import { CodeDefect } from '../screen/code-defect';
import type { PlugsPort } from '../screen/screen-code.types';
import type { PlugUnit } from './plug-unit';

/** Хозяин мест для порта: имя в текстах дефекта и места. */
type PortHost = {
  /** «Экран x», «Уведомление x». */
  readonly owner: string;
  /** «на экране», «на уведомлении». */
  readonly where: string;
  readonly sockets: readonly SocketAtSpec[];
};

/**
 * Порт показа вкладов загрузки — у экрана и уведомления один: место не у
 * хозяина — дефект; вклады места — юниты сборки в её порядке; показ одного
 * вклада по `given` — `show` хозяина (экран — с вариантами, уведомление —
 * без).
 */
export const PlugsPorts = {
  of(
    host: PortHost,
    units: readonly PlugUnit[],
    show: (unit: PlugUnit, given: unknown) => Promise<PlugShow | undefined>,
  ): PlugsPort {
    const placed = (socket: AnySocketDef): readonly PlugUnit[] => {
      if (!host.sockets.some((at) => at.socket === socket)) {
        throw new CodeDefect(
          `${host.owner}: место ${socket.name} не стоит ${host.where}`,
        );
      }
      return units.filter((unit) => unit.def.socket === socket);
    };
    return {
      keys: (socket) => placed(socket).map((unit) => unit.def.key),
      show: async <T extends AnySocketDef>(
        socket: T,
        key: string,
        given: unknown,
      ): Promise<PlugShowOf<T> | undefined> => {
        const unit = placed(socket).find((one) => one.def.key === key);
        const shown = unit === undefined ? undefined : await show(unit, given);
        // Показ собран по схемам места `T` (`given`, `take`) и текстам
        // вклада этого места: ровно `PlugShowOf<T>`, TS этой связи не видит.
        return shown as PlugShowOf<T> | undefined;
      },
    };
  },
} as const;

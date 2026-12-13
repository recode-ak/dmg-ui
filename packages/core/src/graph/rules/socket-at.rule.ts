import { toJsonSchema } from 'dmg-core';
import type { GraphRule } from 'dmg-core/graph';
import type * as v from 'valibot';
import { UiIds } from '../../address/ui-ids';
import { DataPath } from '../../manifest/data-path';
import { PlugShow } from '../../manifest/plug-show';
import type { SocketAtSpec } from '../../manifest/socket-def.types';
import type { AnyUiSetDef } from '../../manifest/ui-set-def.types';

/** Узел JSON Schema: произвольный объект, каждый шаг сужается проверкой. */
type SchemaNode = Readonly<Record<string, unknown>>;

/**
 * UI-47: путь `at` места на экране или уведомлении ведёт в его `data` к
 * показу вклада или списку показов: объект (элемент массива) с полями схемы
 * показа места (`PlugShow.schema`). Правило по Def, как UI-38 и UI-43: схемы
 * `data` в `props` графа нет — она нормализуется здесь и только у хозяев
 * места. Ветви на пути и у конца (`v.nullable`, `v.variant`) обходятся:
 * годна каждая найденная ветвь, кроме `null`. Типы полей показа не
 * сверяются: их держит тип `PlugShowOf` в коде экрана.
 * @see ../../../../../docs/reference/rules.md
 */
export class SocketAtRule implements GraphRule {
  readonly id = 'UI-47';

  constructor(private readonly set: AnyUiSetDef) {}

  check(): readonly string[] {
    const ids = new UiIds(this.set);
    return this.set.modules.flatMap((module) => [
      ...module.screens.flatMap((screen) =>
        SocketAtRule.hostLines(
          ids,
          `экран ${ids.screen(screen)}`,
          screen,
          'экрана',
        ),
      ),
      ...module.notifications.flatMap((notification) =>
        SocketAtRule.hostLines(
          ids,
          `уведомление ${ids.notification(notification)}`,
          notification,
          'уведомления',
        ),
      ),
    ]);
  }

  private static hostLines(
    ids: UiIds,
    head: string,
    host: {
      readonly data: v.GenericSchema;
      readonly sockets: readonly SocketAtSpec[];
    },
    of: string,
  ): string[] {
    if (host.sockets.length === 0) return [];
    const data = toJsonSchema(host.data);
    return host.sockets.flatMap((spec) => {
      const issue = SocketAtRule.issue(data, spec, of);
      return issue === undefined
        ? []
        : [`${head}, место ${ids.target(spec.socket)}: ${issue}`];
    });
  }

  /** Что не так с путём `at`; ведёт к показу или списку показов — `undefined`. */
  private static issue(
    data: unknown,
    { socket, at }: SocketAtSpec,
    of: string,
  ): string | undefined {
    const fields = DataPath.branches(data, at);
    if (fields.length === 0) return `пути ${at} нет в данных ${of}`;
    const expected = Object.keys(
      SocketAtRule.node(toJsonSchema(PlugShow.schema(socket)).properties) ?? {},
    );
    const shows = fields.flatMap(SocketAtRule.shows);
    if (shows.length === 0 || shows.some((show) => show === undefined)) {
      return `путь ${at} ведёт не к показу места или списку показов`;
    }
    const missing = expected.filter(
      (key) =>
        !shows.every((show) =>
          Object.hasOwn(SocketAtRule.node(show?.properties) ?? {}, key),
        ),
    );
    return missing.length === 0
      ? undefined
      : `путь ${at} ведёт к объекту не по форме показа места (нет полей: ${missing.join(', ')})`;
  }

  /**
   * Объекты показа у конца пути: объект — сам, массив — его элемент; ветви
   * `anyOf`/`oneOf` разворачиваются, `null` пропускается. Не объект и не
   * массив объектов — `undefined` в ответе.
   */
  private static shows(field: SchemaNode): (SchemaNode | undefined)[] {
    const branches = Array.isArray(field.anyOf)
      ? field.anyOf
      : Array.isArray(field.oneOf)
        ? field.oneOf
        : undefined;
    if (branches !== undefined) {
      return branches
        .map(SocketAtRule.node)
        .filter((branch) => branch?.type !== 'null')
        .flatMap((branch) =>
          branch === undefined ? [undefined] : SocketAtRule.shows(branch),
        );
    }
    if (field.type === 'object') return [field];
    if (field.type === 'array') {
      const item = SocketAtRule.node(field.items);
      return [item?.type === 'object' ? item : undefined];
    }
    return [undefined];
  }

  private static node(value: unknown): SchemaNode | undefined {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
      ? (value as SchemaNode)
      : undefined;
  }
}

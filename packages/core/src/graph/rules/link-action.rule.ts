import { toJsonSchema } from 'dmg-core';
import type { GraphRule } from 'dmg-core/graph';
import { UiIds } from '../../address/ui-ids';
import { DataPath } from '../../manifest/data-path';
import type { AnyNotificationDef } from '../../manifest/notification-def';
import type { PlugAction } from '../../manifest/plug-action';
import type { AnyPlugDef } from '../../manifest/plug-def.types';
import type { ScreenAction } from '../../manifest/screen-action';
import type { AnyScreenDef } from '../../manifest/screen-def.types';
import type { AnyUiSetDef } from '../../manifest/ui-set-def.types';

/** Узел JSON Schema: произвольный объект, каждый шаг сужается проверкой. */
type SchemaNode = Readonly<Record<string, unknown>>;

/**
 * UI-43: форма действия-ссылки экрана и уведомления и варианта-ссылки
 * вклада (путь — в данных вклада). Правило по Def, как UI-38: схемы `data`
 * экрана в `props` графа нет — она нормализуется здесь и только у экранов,
 * уведомлений и вкладов со ссылкой. Сочетания ссылки с `uc`, `to`,
 * `input` и прочим не проверяются — их бросает конструктор Def. Ветви на пути
 * (`v.nullable`/`v.nullish`, `v.variant`, `v.union`) обходятся: ветвь без
 * поля или `null` — нет адреса, нет ссылки (у UI-38 такой родитель — дефект
 * строк, там обход строже).
 * @see D-UI-168
 * @see ../../../../../docs/reference/rules.md
 */
export class LinkActionRule implements GraphRule {
  readonly id = 'UI-43';

  constructor(private readonly set: AnyUiSetDef) {}

  check(): readonly string[] {
    const ids = new UiIds(this.set);
    const found: string[] = [];
    for (const module of this.set.modules) {
      for (const screen of module.screens) {
        found.push(...this.screenLines(ids, screen));
      }
      for (const notification of module.notifications ?? []) {
        found.push(...LinkActionRule.noticeLines(ids, notification));
      }
      for (const plug of module.plugs) {
        found.push(...LinkActionRule.plugLines(ids, plug));
      }
    }
    return found;
  }

  private screenLines(ids: UiIds, screen: AnyScreenDef): string[] {
    const links = Object.values<ScreenAction>(screen.actions).flatMap(
      (action) =>
        action.link === undefined
          ? []
          : [{ name: action.name, link: action.link }],
    );
    if (links.length === 0) return [];
    const data = toJsonSchema(screen.data);
    const found: string[] = [];
    for (const { name, link } of links) {
      const head = `действие ${ids.action(screen, name)}`;
      const shape = LinkActionRule.shapeIssue(data, link, 'экрана');
      if (shape !== undefined) found.push(`${head}: ${shape}`);
      if (screen.primary === name) {
        found.push(`${head}: действие-ссылка не может быть основным`);
      }
    }
    return found;
  }

  private static noticeLines(
    ids: UiIds,
    notification: AnyNotificationDef,
  ): string[] {
    const links = Object.values(notification.actions).flatMap((action) =>
      'link' in action ? [{ name: action.name, link: action.link }] : [],
    );
    if (links.length === 0) return [];
    const data = toJsonSchema(notification.data);
    return links.flatMap(({ name, link }) => {
      const shape = LinkActionRule.shapeIssue(data, link, 'уведомления');
      return shape === undefined
        ? []
        : [
            `действие уведомления ${ids.notificationAction(notification, name)}: ${shape}`,
          ];
    });
  }

  /** Варианты-ссылки вклада: путь — к строке данных вклада. */
  private static plugLines(ids: UiIds, plug: AnyPlugDef): string[] {
    const links = Object.values<PlugAction>(plug.variants).flatMap((action) =>
      action.link === undefined
        ? []
        : [{ variant: action.variant, link: action.link }],
    );
    if (links.length === 0) return [];
    const data = toJsonSchema(plug.data);
    return links.flatMap(({ variant, link }) => {
      const shape = LinkActionRule.shapeIssue(data, link, 'вклада');
      return shape === undefined
        ? []
        : [`вариант ${ids.variant(plug, variant)}: ${shape}`];
    });
  }

  /**
   * Что не так с путём ссылки в схеме `data`; поле — строка: `undefined`.
   * Ветви `anyOf`/`oneOf` на пути (`v.variant`, `v.union`) обходятся: путь
   * годен, если поле есть хоть в одной ветви и во всех найденных — строка
   * (R-32 п. 2).
   */
  private static shapeIssue(
    data: unknown,
    link: string,
    owner: 'экрана' | 'уведомления' | 'вклада',
  ): string | undefined {
    const fields = DataPath.branches(data, link);
    if (fields.length === 0) return `пути ${link} нет в данных ${owner}`;
    return fields.every(LinkActionRule.isString)
      ? undefined
      : `путь ${link} ведёт не к строке`;
  }

  /**
   * Строка — `type: 'string'` или `anyOf` из строки и `null` (`v.nullable`,
   * `v.nullish`): нет адреса — нет ссылки. Необязательность поля лежит в
   * `required` родителя, узел поля её не несёт.
   */
  private static isString(field: SchemaNode): boolean {
    if (field.type === 'string') return true;
    const branches = Array.isArray(field.anyOf) ? field.anyOf : [];
    const types = branches.map((branch: unknown) =>
      typeof branch === 'object' && branch !== null
        ? (branch as SchemaNode).type
        : undefined,
    );
    return (
      types.length === 2 && types.includes('string') && types.includes('null')
    );
  }
}

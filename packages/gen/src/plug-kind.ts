import { join, relative, sep } from 'node:path';
import {
  type GenContext,
  GenError,
  type GenPlan,
  type GenProviderKind,
} from 'dmg-core/gen';
import { UiName } from './ui-name';
import { plugNode } from './ui-node.const';
import { UiNodeInput } from './ui-node-input';
import { UiNodePlan } from './ui-node-plan';

/**
 * `gen plug <модуль> <папка> <вклад> <модуль места>/<папка места>/<место>`
 * — пустой вклад в место другого модуля: описание с импортом места, код
 * `.pcode` с заглушкой `load`, записи в `plugs` модуля и `CodeLoader.plug`
 * реестра кода; представлений у вклада нет. Место — путь его файла в
 * описании без суффикса: флагов у видов поставщиков нет.
 */
export class PlugKind implements GenProviderKind {
  readonly name = 'plug';
  readonly usage =
    '<модуль> <папка> <вклад> <модуль места>/<папка места>/<место>';
  private readonly input = new UiNodeInput(this.name, this.usage, [
    'модуль',
    'папка',
    'вклад',
  ]);

  plan(args: readonly string[], { layout }: GenContext): GenPlan {
    const [module, folder, name, socket, ...extra] = args;
    if (socket === undefined) {
      throw new GenError(
        `Для «${this.name}» нужны модуль, папка, вклад и место — ${this.name} ${this.usage}`,
      );
    }
    const parts = socket.split('/');
    if (parts.length !== 3 || !parts.every((part) => UiName.isKebab(part))) {
      throw this.input.refusal(
        `место «${socket}» — путь <модуль места>/<папка места>/<место> в kebab-case`,
      );
    }
    const parsed = this.input.parse(
      [module ?? '', folder ?? '', name ?? '', ...extra],
      layout,
    );
    const [owner = '', home = '', place = ''] = parts;
    const from = relative(
      join(parsed.front.moduleDir(), parsed.folder),
      join(parsed.front.uiDir, owner, home, `${place}.socket`),
    )
      .split(sep)
      .join('/');
    const spec = plugNode(
      `${new UiName(place).pascal()}SocketDef`,
      from.startsWith('.') ? from : `./${from}`,
    );
    return new UiNodePlan(spec, parsed.front).plan(parsed.folder, parsed.name);
  }
}

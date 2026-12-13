import type { GenContext, GenPlan, GenProviderKind } from 'dmg-core/gen';
import { SOCKET_NODE } from './ui-node.const';
import { UiNodeInput } from './ui-node-input';
import { UiNodePlan } from './ui-node-plan';

/**
 * `gen socket <модуль> <папка> <место>` — пустое место сервиса: только
 * описание с пустым договором и запись в `sockets` модуля; кода и
 * представлений у места нет. `<папка>` — сторис модуля или `shared`.
 */
export class SocketKind implements GenProviderKind {
  readonly name = 'socket';
  readonly usage = '<модуль> <папка> <место>';
  private readonly input = new UiNodeInput(this.name, this.usage, [
    'модуль',
    'папка',
    'место',
  ]);

  plan(args: readonly string[], { layout }: GenContext): GenPlan {
    const { folder, name, front } = this.input.parse(args, layout);
    return new UiNodePlan(SOCKET_NODE, front).plan(folder, name);
  }
}

import type { TraceJson } from 'dmg-core';
import { UiIds } from '../address/ui-ids';
import type { NotificationAction } from '../manifest/notification-action';
import { CodeDefect } from '../screen/code-defect';
import type {
  NotificationActionResult,
  NotificationActionsSpec,
  NotificationPress,
} from './notification-actions.types';
import { RefusalText } from './refusal-text';
import { UcCalls } from './uc-calls';

export type {
  NotificationActionResult,
  NotificationActionsSpec,
  NotificationPress,
} from './notification-actions.types';

/**
 * Исполнитель действий уведомления (D-UI-147): по записи «уведомление,
 * действие, вход» вызывает command UC через порт сессии личности. Вызывающий
 * — только тот, кого даёт порт; вход записи на него не влияет. Причина —
 * `requestId` следа нажатия. Не бросает: сбой порта — дефект и отказ
 * `SERVER_INTERNAL` (ERR-01). В записях наблюдателя входа нет (ERR-07).
 */
export class NotificationActions {
  private readonly spec: NotificationActionsSpec;
  private readonly ids: UiIds;
  private readonly calls: UcCalls;

  constructor(spec: NotificationActionsSpec) {
    this.spec = spec;
    this.ids = new UiIds(spec.set);
    this.calls = new UcCalls(spec.set);
  }

  /**
   * Исход нажатия: `unknown` — уведомления или действия уже нет в наборе
   * или это действие-ссылка (UC не вызван); `refused` — отказ UC или сбой; `done` — ответ манифеста.
   */
  async run(
    press: NotificationPress,
    trace: TraceJson,
  ): Promise<NotificationActionResult> {
    const def = this.ids.findNotification(press.notification);
    const action =
      def !== undefined && Object.hasOwn(def.actions, press.action)
        ? def.actions[press.action]
        : undefined;
    // Ссылка не исполняется (D-UI-168): запись на неё — как устаревшая.
    if (def === undefined || action === undefined || 'link' in action) {
      return { kind: 'unknown' };
    }
    const node = this.ids.notificationAction(def, action.name);
    try {
      return await this.call(action, node, press.input, trace);
    } catch (error) {
      this.spec.observer.record({
        kind: 'defect',
        node,
        trace,
        text: CodeDefect.textOf(error, 'порт UC'),
      });
      return { kind: 'refused', refusal: new RefusalText([]).defect() };
    }
  }

  private async call(
    action: NotificationAction,
    node: string,
    input: unknown,
    trace: TraceJson,
  ): Promise<NotificationActionResult> {
    const wire = await this.spec.ucs.call(
      this.calls.of(action.uc, input, trace),
    );
    const result = action.uc.restoreResult(wire);
    if (result.ok) return { kind: 'done', reply: action.reply };
    const refusal = new RefusalText(action.catches).of(result.error);
    this.spec.observer.record({
      kind: 'refused',
      node,
      trace,
      code: refusal.code,
      caught: refusal.caught,
    });
    return { kind: 'refused', refusal };
  }
}

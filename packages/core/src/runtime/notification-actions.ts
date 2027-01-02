import type { TraceJson } from 'dmg-core';
import { UiIds } from '../address/ui-ids';
import { DeclaredNote } from '../manifest/declared-note';
import { DefText } from '../manifest/def-text';
import type { NotificationAction } from '../manifest/notification-action';
import type { AnyNotificationDef } from '../manifest/notification-def.types';
import { CodeDefect } from '../screen/code-defect';
import type {
  NotificationActionResult,
  NotificationActionsSpec,
  NotificationPress,
} from './notification-actions.types';
import type { Refusal } from './outcome.types';
import type { UcPort } from './ports.types';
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
 * `requestId` следа нажатия. После успеха код уведомления может выбрать
 * заметку действия (`done`). Не бросает: сбой порта — дефект и отказ
 * `SERVER_INTERNAL` (ERR-01); дефект заметки — запись и успех без неё. В
 * записях наблюдателя входа нет (ERR-07).
 */
export class NotificationActions {
  private readonly spec: NotificationActionsSpec;
  private readonly ids: UiIds;
  private readonly calls: UcCalls;

  /** Код другого набора — ошибка сборки, бросок. */
  constructor(spec: NotificationActionsSpec) {
    if (spec.codes.set !== spec.set) {
      throw new Error(
        `NotificationActions: загрузчики кода набора ${spec.codes.set.name}, а исполнитель — ${spec.set.name}`,
      );
    }
    this.spec = spec;
    this.ids = new UiIds(spec.set);
    this.calls = new UcCalls(spec.set);
  }

  /**
   * Исход нажатия: `unknown` — уведомления или действия уже нет в наборе
   * или это действие-ссылка (UC не вызван); `refused` — отказ UC или сбой;
   * `done` — ответ манифеста, с подстановками — из записи (D-UI-175). У
   * действия с `repeat` молчание сервиса и сбой порта — `again` (D-UI-292).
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
    let wire: Awaited<ReturnType<UcPort['call']>>;
    try {
      wire = await this.spec.ucs.call(
        this.calls.of(action.uc, press.input, trace),
      );
    } catch (error) {
      // UC не ответил: с `repeat` — «можно повторить» (D-UI-292).
      const refusal = this.defect(node, trace, error, 'порт UC');
      return {
        kind: 'refused',
        refusal: RefusalText.repeated(refusal, action.repeat),
      };
    }
    try {
      return await this.answer(def, action, node, press, trace, wire);
    } catch (error) {
      // UC уже ответил: «не получилось» могло бы солгать — отказ прежний.
      const refusal = this.defect(node, trace, error, 'ответ UC');
      return { kind: 'refused', refusal };
    }
  }

  private defect(
    node: string,
    trace: TraceJson,
    error: unknown,
    stage: string,
  ): Refusal {
    this.spec.observer.record({
      kind: 'defect',
      node,
      trace,
      text: CodeDefect.textOf(error, stage),
    });
    return new RefusalText([]).defect();
  }

  private async answer(
    def: AnyNotificationDef,
    action: NotificationAction,
    node: string,
    press: NotificationPress,
    trace: TraceJson,
    wire: Awaited<ReturnType<UcPort['call']>>,
  ): Promise<NotificationActionResult> {
    const result = action.uc.restoreResult(wire);
    if (result.ok) {
      const reply = NotificationActions.reply(action, press);
      const note = await this.note(def, action, press, result.value, {
        node,
        trace,
      });
      return { kind: 'done', reply, ...(note === undefined ? {} : { note }) };
    }
    const refusal = RefusalText.repeated(
      new RefusalText(action.catches).of(result.error),
      action.repeat,
    );
    this.spec.observer.record({
      kind: 'refused',
      node,
      trace,
      code: refusal.code,
      caught: refusal.caught,
    });
    return { kind: 'refused', refusal };
  }

  /**
   * Текст заметки действия по выбору кода уведомления (`done`); нет метода,
   * не выбрал или текст пуст после подстановок — `undefined`. Бросок
   * загрузчика или `done` и не своё значение — запись `defect` и
   * `undefined`: UC уже исполнен, его успех не становится отказом.
   */
  private async note(
    def: AnyNotificationDef,
    action: NotificationAction,
    press: NotificationPress,
    output: unknown,
    at: { readonly node: string; readonly trace: TraceJson },
  ): Promise<string | undefined> {
    try {
      const code = await this.spec.codes.notification(def);
      // Вход записи сверен со схемой UC при доставке (`inputFrom`).
      const value = code.done?.({
        action: action.name,
        input: press.input,
        output,
      });
      if (value === undefined) return undefined;
      return DeclaredNote.textOf(
        value,
        {
          key: 'notification',
          def,
          notes: def.notes,
          of: 'уведомления',
          what: 'заметка',
        },
        `Уведомление ${def.name}, действие ${action.name}`,
      );
    } catch (error) {
      this.spec.observer.record({
        kind: 'defect',
        node: at.node,
        trace: at.trace,
        text: CodeDefect.textOf(error, 'код уведомления'),
      });
      return undefined;
    }
  }

  /**
   * Ответ на успех (D-UI-175): `reply` Def без подстановки — как есть; с
   * подстановкой — готовый текст записи, заполненный при доставке, а у
   * записи без него (до `0.35.0`) — Def с пустыми подстановками.
   */
  private static reply(
    action: NotificationAction,
    press: NotificationPress,
  ): string {
    if (DefText.slots(action.reply).length === 0) return action.reply;
    return press.reply ?? DefText.fill(action.reply, undefined);
  }
}

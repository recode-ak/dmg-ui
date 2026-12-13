import { F } from 'dmg-core';
import { Address } from '../address/address';
import { AddressCodec } from '../address/address-codec';
import { UiIds } from '../address/ui-ids';
import { AppReach } from '../manifest/app-reach';
import type { AnyNotificationDef } from '../manifest/notification-def.types';
import type { AnyScreenDef } from '../manifest/screen-def.types';
import { SchemaCheck } from '../schema/schema-check';
import { CodeDefect } from '../screen/code-defect';
import { ActionTransition } from './action-transition';
import type { AppCodeLoaders } from './app-code-loaders';
import type { RenderContext } from './context.types';
import { ExampleCheck } from './example-check';
import { InstanceViews } from './instance-views';
import { NotificationTargets } from './notification-targets';
import type { InstanceView } from './outcome.types';
import type {
  NotificationPreview,
  ScreenPreviewSpec,
} from './screen-preview.types';
import type {
  AnyScreenUnit,
  ErasedStepContext,
  ScreenFrame,
} from './screen-unit.types';

export type {
  NotificationPreview,
  ScreenPreviewSpec,
} from './screen-preview.types';

/**
 * Вид экрана и данные уведомления по именованному примеру Def — для
 * каталога, снимков и тестов представлений. Порты, наблюдатель и `load`
 * кода не зовутся; ошибка в примере — бросок `CodeDefect`. Приложения UI у
 * превью нет: действия составом приложения не отрезаются. Двери экрана
 * пробуются на каждом примере (DISC-UI-47): неверная — бросок `CodeDefect`.
 */
export class ScreenPreview {
  private readonly codes: AppCodeLoaders;
  private readonly ids: UiIds;
  private readonly codec: AddressCodec;

  /** Сборка кода не набора превью (другого набора, приложения) — бросок. */
  constructor(spec: ScreenPreviewSpec) {
    if (spec.codes.set !== spec.set || spec.codes.app !== undefined) {
      throw new Error(
        `ScreenPreview: загрузчики кода ${spec.codes.scopeName()}, а превью — набора ${spec.set.name}`,
      );
    }
    this.codes = spec.codes;
    this.ids = new UiIds(spec.set);
    this.codec = new AddressCodec(spec.set);
  }

  /**
   * Вид экрана по примеру: `ready`, ревизия 0, действия — кодом экрана в
   * контексте рендера; состояние без примера — `initialState` кода. Перед
   * видом — проба дверей примера (`doors`).
   */
  async screen(
    def: AnyScreenDef,
    example: string,
    context: RenderContext,
  ): Promise<InstanceView> {
    const unit = await this.codes.screen(def);
    const frame = unit.exampleFrame(example);
    this.doors(unit, frame, example, context);
    const address = this.codec.encode(new Address(def, frame.params));
    const views = new InstanceViews(
      unit,
      this.ids.screen(def),
      address,
      context,
      AppReach.of(undefined),
    );
    return views.view(0, views.ready(frame));
  }

  /**
   * Проба дверей примера (DISC-UI-47): своё действие экрана без UC, ввода,
   * строки и ссылки, доступное в примере, исполняет `done` кода на кадре
   * примера; итог сверяет `ActionTransition` — правило исполнителя. Экран
   * вне `to`, необъявленный выход или заметка, бросок кода — `CodeDefect`
   * с экраном, примером и действием (бросок кода — в `cause`, текст без
   * него). Двери с UC и вводом держат тесты веток кода: без ответа UC и
   * ввода их `done` не исполнить. Пропуск строки — запас: у действия строки
   * всегда есть вход (UI-38). Версия режима правки — по схеме, как у
   * исполнителя.
   */
  private doors(
    unit: AnyScreenUnit,
    frame: ScreenFrame,
    example: string,
    context: RenderContext,
  ): void {
    const place = {
      locale: context.locale,
      timeZone: context.timeZone,
      subject: context.subject,
    };
    for (const action of Object.values(unit.def.actions)) {
      if (
        action.uc !== undefined ||
        action.input !== undefined ||
        action.row !== undefined ||
        action.link !== undefined ||
        unit.availability(action.name, frame, place).kind !== 'available'
      ) {
        continue;
      }
      const where = `Экран ${unit.def.name}, пример ${example}, действие ${action.name}`;
      const version = new SchemaCheck(F.expectedVersion('записи')).run(
        unit.editing(action.name, frame)?.version,
      );
      if (!version.ok) {
        throw new CodeDefect(
          `${where}: версия режима правки не по схеме версии записи`,
        );
      }
      const ctx: ErasedStepContext = {
        ...frame,
        input: undefined,
        context: place,
        ...(version.value === undefined
          ? {}
          : { expectedVersion: version.value }),
      };
      let transition: ReturnType<ReturnType<AnyScreenUnit['step']>['done']>;
      try {
        transition = unit.step(action.name).done(ctx, undefined);
      } catch (error) {
        throw new CodeDefect(`${where}: ${CodeDefect.textOf(error, 'done')}`, {
          cause: error,
        });
      }
      new ActionTransition(unit, this.codec, where).settle(
        action,
        frame,
        transition,
      );
    }
  }

  /**
   * Уведомление по примеру с целями нажатия (D-UI-183): действия и ссылки наружу —
   * по Def и данным; переходы — `links` кода по `payload` примера (по схеме
   * payload события), без `payload` код не зовётся. Переход вне `links()`
   * Def — бросок `CodeDefect`, как у уведомителя; `load` не зовётся.
   */
  async notification(
    def: AnyNotificationDef,
    example: string,
  ): Promise<NotificationPreview> {
    const notification = this.ids.notification(def);
    const check = new ExampleCheck(`Уведомление ${def.name}`);
    const found = check.find(def.examples, example);
    const data = check.value(def.data, found.data, `пример ${example}: data`);
    const actions = NotificationTargets.actions(def);
    const outlinks = NotificationTargets.outlinks(def, data);
    if (found.payload === undefined) {
      return { notification, data, actions, links: [], outlinks };
    }
    const payload = check.value(
      def.event.payload,
      found.payload,
      `пример ${example}: payload`,
    );
    const code = await this.codes.notification(def);
    const links = NotificationTargets.links(
      def,
      code.links?.(data, payload) ?? [],
    ).map((link) => this.codec.encode(link));
    return { notification, data, actions, links, outlinks };
  }
}

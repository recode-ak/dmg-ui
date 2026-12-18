import {
  type AnyNotificationDef,
  type AnyPlugDef,
  type AnyScreenDef,
  type AnyUiSetDef,
  DataPath,
  ScreenPreview,
  UiIds,
} from 'dmg-ui';
import * as v from 'valibot';
import { CHAT_EXAMPLES_CONTEXT } from './chat-examples.const';
import type {
  ChatExamplesSpec,
  ChatNotificationExample,
  ChatPlugSample,
  ChatScreenExample,
} from './chat-examples.types';

export type {
  ChatExamplesSpec,
  ChatNotificationExample,
  ChatPlugSample,
  ChatScreenExample,
} from './chat-examples.types';

/**
 * Примеры набора для CH-01 (`ExampleLimits`, D-UI-58): вид экрана по
 * примеру — `Promise`, собирает тест (`await collect`), а `check` меры —
 * синхронный. Пример не по схеме пропускается — нарушение даёт UI-20;
 * загрузчики другого набора — бросок `ScreenPreview`. Пример вклада
 * меряется на каждом хозяине его места — экране и уведомлении — в первом
 * примере хозяина по схеме с родителем пути места (D-UI-205); хозяина без
 * такого примера нет в замере. Чистый класс данных.
 */
export class ChatExamples {
  private constructor(
    readonly set: AnyUiSetDef,
    private readonly screenExamples: readonly ChatScreenExample[],
    private readonly notificationExamples: readonly ChatNotificationExample[],
  ) {}

  /** Виды всех примеров экранов и данные всех примеров уведомлений набора. */
  static async collect(spec: ChatExamplesSpec): Promise<ChatExamples> {
    const preview = new ScreenPreview({ set: spec.set, codes: spec.codes });
    const context = spec.context ?? CHAT_EXAMPLES_CONTEXT;
    const ids = new UiIds(spec.set);
    const screens = spec.set.modules.flatMap((module) => module.screens);
    const notifications = spec.set.modules.flatMap(
      (module) => module.notifications ?? [],
    );
    const plugs = spec.set.modules
      .flatMap((module) => module.plugs ?? [])
      .flatMap((plug) =>
        ChatExamples.validPlugExamples(plug).map((example) => ({
          plug,
          example,
        })),
      );
    const own = screens.flatMap((def) =>
      ChatExamples.validScreenExamples(def).map(
        async (name): Promise<ChatScreenExample> => ({
          id: ids.screen(def),
          name,
          view: await preview.screen(def, name, context),
        }),
      ),
    );
    const hosted = plugs.flatMap((sample) =>
      screens.flatMap((def) => {
        const name = ChatExamples.host(
          def,
          ChatExamples.validScreenExamples(def),
          sample.plug,
        );
        if (name === undefined) return [];
        return [
          (async (): Promise<ChatScreenExample> => ({
            id: ids.screen(def),
            name,
            view: await preview.screen(def, name, context, sample),
            plug: { plug: sample.plug.name, example: sample.example },
          }))(),
        ];
      }),
    );
    const views = await Promise.all([...own, ...hosted]);
    const data = await Promise.all(
      notifications.flatMap((def) => {
        const names = ChatExamples.validNotificationExamples(def);
        const id = ids.notification(def);
        return [
          ...names.map(
            async (name): Promise<ChatNotificationExample> => ({
              id,
              name,
              data: (await preview.notification(def, name)).data,
            }),
          ),
          ...plugs.flatMap((sample) => {
            const name = ChatExamples.host(def, names, sample.plug);
            if (name === undefined) return [];
            return [
              (async (): Promise<ChatNotificationExample> => ({
                id,
                name,
                data: (await preview.notification(def, name, sample)).data,
                plug: { plug: sample.plug.name, example: sample.example },
              }))(),
            ];
          }),
        ];
      }),
    );
    return new ChatExamples(spec.set, views, data);
  }

  /**
   * Пример в строке замера: `пример <имя>`, с вкладом — ещё `, вклад <вклад>,
   * пример <пример вклада>` (D-UI-205).
   */
  static where(example: {
    readonly name: string;
    readonly plug?: ChatPlugSample;
  }): string {
    const { name, plug } = example;
    return plug === undefined
      ? `пример ${name}`
      : `пример ${name}, вклад ${plug.plug}, пример ${plug.example}`;
  }

  /** Виды примеров экранов: `{ id, name, view }`. */
  screens(): readonly ChatScreenExample[] {
    return this.screenExamples;
  }

  /** Данные примеров уведомлений: `{ id, name, data }`. */
  notifications(): readonly ChatNotificationExample[] {
    return this.notificationExamples;
  }

  /**
   * Пример хозяина для вклада: первый из `names` (по схеме), у которого
   * есть родитель пути места вклада; у хозяина нет места — `undefined`.
   */
  private static host(
    def: AnyScreenDef | AnyNotificationDef,
    names: readonly string[],
    plug: AnyPlugDef,
  ): string | undefined {
    const place = def.sockets.find(({ socket }) => socket === plug.socket);
    if (place === undefined) return undefined;
    const examples: Readonly<Record<string, { readonly data: unknown }>> =
      def.examples;
    return names.find(
      (name) => DataPath.put(examples[name]?.data, place.at, {}) !== undefined,
    );
  }

  /** Имена примеров вклада по схемам `data` вклада, `given` и `take` места — как их проверяют UI-20 и превью. */
  private static validPlugExamples(plug: AnyPlugDef): string[] {
    const take = plug.socket.take ?? v.undefined();
    return Object.entries(plug.examples)
      .filter(
        ([, example]) =>
          v.is(plug.data, example.data) &&
          v.is(plug.socket.given, example.given) &&
          v.is(take, example.take),
      )
      .map(([name]) => name);
  }

  /** Имена примеров экрана по схемам `params`, `data`, `state` — как их проверяет превью. */
  private static validScreenExamples(def: AnyScreenDef): string[] {
    return Object.entries(def.examples)
      .filter(
        ([, example]) =>
          v.is(def.params, example.params) &&
          v.is(def.data, example.data) &&
          (def.state === undefined ||
            example.state === undefined ||
            v.is(def.state, example.state)),
      )
      .map(([name]) => name);
  }

  /** Имена примеров уведомления по схемам `data` и `payload` события (если задан) — как их проверяет превью. */
  private static validNotificationExamples(def: AnyNotificationDef): string[] {
    return Object.entries(def.examples)
      .filter(
        ([, example]) =>
          v.is(def.data, example.data) &&
          (example.payload === undefined ||
            v.is(def.event.payload, example.payload)),
      )
      .map(([name]) => name);
  }
}

import * as v from 'valibot';
import { DefText } from './def-text';
import type { PlugAction } from './plug-action';
import type { AnyPlugDef } from './plug-def.types';
import type { PlugShowOf, PlugShow as PlugShowValue } from './plug-show.types';
import type { AnySocketDef, SocketTextSpec } from './socket-def.types';

export type {
  PlugShowOf,
  PlugShowTexts,
  PlugShowVariant,
} from './plug-show.types';

/** Показ вклада в данных экрана сервиса: значение и его схема. */
export type PlugShow = PlugShowValue;

/** Что даёт показу загрузка вклада: `given` сервиса, данные и `take` кода вклада. */
type ShowParts = {
  readonly given: unknown;
  readonly data: unknown;
  readonly take?: unknown;
};

/**
 * Показ вклада: сборка значения по Def вклада и данным, схема показа по
 * месту для `data` экрана сервиса. Подстановки `{путь}` — из данных вклада
 * (`DefText.fill`).
 * @see plug-show.test.ts
 */
export const PlugShow = {
  /**
   * Показ по данным вклада: тексты в порядке договора места заполнены —
   * пустая после подстановок строка списка выброшена, пустой одиночный
   * текст — без ключа; варианты —
   * подпись и заполненное «что будет»; `take` — только у места с `take`.
   */
  of(plug: AnyPlugDef, parts: ShowParts): PlugShowValue {
    const texts: Record<string, string | readonly string[]> = {};
    for (const name of Object.keys(plug.socket.textSpecs)) {
      const template = plug.templates[name];
      if (template === undefined) continue;
      if (typeof template === 'string') {
        const filled = DefText.fill(template, parts.data);
        if (filled.trim() !== '') texts[name] = filled;
        continue;
      }
      texts[name] = template
        .map((line) => DefText.fill(line, parts.data))
        .filter((line) => line.trim() !== '');
    }
    return {
      plug: plug.name,
      key: plug.key,
      texts,
      variants: Object.values<PlugAction>(plug.variants).map((action) => ({
        action: action.name,
        label: action.label,
        effect: DefText.fill(action.effect, parts.data),
      })),
      given: parts.given,
      ...(plug.socket.take === undefined ? {} : { take: parts.take }),
      data: parts.data,
    };
  },

  /**
   * Схема показа вклада места — для `data` экрана сервиса (одно поле или
   * элемент списка по пути `at` места на экране). Тексты — по договору
   * места, все необязательны; `given` и `take` — схемы места; данные вклада —
   * любые: их схема у вклада.
   */
  schema<D extends AnySocketDef>(socket: D): v.GenericSchema<PlugShowOf<D>> {
    const texts: Record<string, v.GenericSchema> = {};
    for (const [name, spec] of Object.entries<SocketTextSpec>(
      socket.textSpecs,
    )) {
      texts[name] = v.optional(
        spec.many === true ? v.array(v.string()) : v.string(),
      );
    }
    const schema = v.object({
      plug: v.string(),
      key: v.string(),
      texts: v.object(texts),
      variants: v.array(
        v.object({ action: v.string(), label: v.string(), effect: v.string() }),
      ),
      given: socket.given,
      ...(socket.take === undefined ? {} : { take: socket.take }),
      data: v.unknown(),
    });
    // Записи схемы собраны по `textSpecs`, `given` и `take` места `D` —
    // ровно `PlugShowOf<D>`; сборка через `Object.entries` в тип valibot не
    // выражается.
    return schema as unknown as v.GenericSchema<PlugShowOf<D>>;
  },
} as const;

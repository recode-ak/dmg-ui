import { Def, type DefSchemas, toJsonSchema } from 'dmg-core';
import type * as v from 'valibot';
import type {
  NormalizedSocket,
  NormalizedSocketText,
  SocketSpec,
  SocketTextSpec,
  TakeSchemaOf,
} from './socket-def.types';

export type {
  AnySocketDef,
  NormalizedSocket,
  NormalizedSocketAt,
  NormalizedSocketText,
  NormalizedSocketVariant,
  SocketAtSpec,
  SocketSpec,
  SocketTextSpec,
  SocketVariantSpec,
  TakeSchemaOf,
  VariantKind,
} from './socket-def.types';

/**
 * Место сервиса: договор вклада другого модуля, которого сервис не знает.
 * Сервис объявляет место в своём модуле и ставит на экран или уведомление
 * (`ScreenSpec.sockets`, `NotificationSpec.sockets`); потребитель объявляет вклад (`PlugDef`) в своём; собирает их набор
 * (`UiSetDef`). Договор — что сервис даёт вкладу (`given`), что берёт от
 * него (`take`), какие тексты и варианты ждёт. Понятий конкретного сервиса
 * в ядре нет. Тексты договора — `textSpecs`: имя `texts` у Def занято.
 */
export class SocketDef<const S extends SocketSpec = SocketSpec> extends Def<
  S['name']
> {
  readonly dmg = 'socket';
  readonly given: S['given'];
  readonly take: TakeSchemaOf<S>;
  /** Тексты договора по именам; по ним типизирован показ вклада (`PlugShow`). */
  readonly textSpecs: S['texts'];
  readonly variants: S['variants'];

  constructor(spec: S) {
    super(spec);
    this.given = spec.given;
    // Ветку условного `TakeSchemaOf` выбирает наличие ключа в спеке — ровно
    // то, что лежит в поле; TS этой связи не видит.
    this.take = spec.take as TakeSchemaOf<S>;
    this.textSpecs = spec.texts;
    this.variants = spec.variants;
  }

  static define<const S extends SocketSpec>(spec: S): SocketDef<S> {
    return new SocketDef<S>(spec);
  }

  override schemas(): DefSchemas {
    const out: (readonly [string, v.GenericSchema])[] = [['given', this.given]];
    if (this.take !== undefined) out.push(['take', this.take]);
    return out;
  }

  normalize(): NormalizedSocket {
    const take: v.GenericSchema | undefined = this.take;
    return {
      dmg: this.dmg,
      ...this.texts(),
      visible: this.visible,
      given: toJsonSchema(this.given),
      ...(take === undefined ? {} : { take: toJsonSchema(take) }),
      texts: Object.entries<SocketTextSpec>(this.textSpecs).map(
        ([name, text]): NormalizedSocketText => ({
          name,
          label: text.label,
          description: text.description,
          ...(text.required === true ? { required: true } : {}),
          ...(text.many === true ? { many: true } : {}),
        }),
      ),
      variants:
        this.variants === 'any'
          ? 'any'
          : Object.entries(this.variants).map(([name, variant]) => ({
              name,
              kind: variant.kind,
              ...(variant.required === true ? { required: true } : {}),
            })),
    };
  }
}

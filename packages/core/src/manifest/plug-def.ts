import { Def, type DefSchemas, toJsonSchema } from 'dmg-core';
import type * as v from 'valibot';
import { PlugAction } from './plug-action';
import type {
  NormalizedPlug,
  PlugExampleSpec,
  PlugSpec,
  PlugVariants,
} from './plug-def.types';
import { RefreshOn } from './refresh-on';
import type { SocketTextSpec } from './socket-def.types';

export type {
  AnyPlugDef,
  GoTargetOf,
  GoVariantSpec,
  LinkVariantSpec,
  NormalizedPlug,
  NormalizedPlugCatch,
  NormalizedVariant,
  PlugCatchSpec,
  PlugExampleSpec,
  PlugNoteValue,
  PlugSpec,
  PlugVariants,
  PressVariantSpec,
  VariantKindOf,
  VariantSpec,
} from './plug-def.types';

import { PlugText } from './plug-text';

/**
 * Вклад потребителя в место сервиса (`SocketDef`): объявляет потребитель в
 * своём UI-модуле, сервис его не знает — собирает набор (`UiSetDef`). Ключ
 * различает вклады одного места; данные даёт код вклада (`PlugCode`) через
 * свои `reads`; тексты по договору места — с подстановками `{путь}` из
 * данных; варианты — действия экрана сервиса (`PlugAction`). Тексты
 * вклада — `templates`: имя `texts` у Def занято. Тексты и варианты
 * сверены с договором места при создании — расхождение бросает с именем
 * вклада. Генерик по спеке, как `ScreenDef`.
 */
export class PlugDef<const S extends PlugSpec = PlugSpec> extends Def<
  S['name']
> {
  readonly dmg = 'plug';
  readonly socket: S['socket'];
  readonly key: string;
  readonly reads: S['reads'];
  readonly data: S['data'];
  /** Тексты по договору места: строка или ветка (R-63), у `many` — список, с `{путь}`. */
  readonly templates: S['texts'];
  readonly variants: PlugVariants<S>;
  /** Примеры показа вклада (D-UI-205); нет — пусто. */
  readonly examples: Readonly<Record<string, PlugExampleSpec>>;
  /** События, по которым перечитывается экран с вкладом; нет — пусто. */
  readonly refresh: readonly RefreshOn[];
  /** Почему вклад сам не обновляется (`refresh: { never }`); без отказа — нет. */
  readonly refreshNever: string | undefined;

  constructor(spec: S) {
    super(spec);
    this.socket = spec.socket;
    this.key = spec.key;
    this.reads = spec.reads;
    this.data = spec.data;
    this.templates = spec.texts;
    this.examples = spec.examples ?? {};
    const declared = RefreshOn.declared(spec.refresh, `Вклад ${spec.name}`);
    this.refresh = declared.refresh;
    this.refreshNever = declared.refreshNever;
    PlugDef.checkTexts(spec);
    const variants: Record<string, PlugAction> = {};
    for (const [name, variant] of Object.entries(spec.variants)) {
      variants[name] = new PlugAction(this, name, variant);
    }
    PlugDef.checkVariants(spec, variants);
    // Ключи и типы действий задаёт поле класса: сборка через
    // `Object.entries` в mapped type не выражается без утверждения.
    this.variants = variants as PlugVariants<S>;
  }

  /**
   * Тексты вклада по договору места: имя — из договора, у `many` — список
   * строк, у одиночного — строка, обязательный — дан; иначе бросок с именами
   * вклада, текста и места.
   */
  private static checkTexts(spec: PlugSpec): void {
    const where = `Вклад ${spec.name}`;
    const socket = spec.socket.name;
    const contract: Readonly<Record<string, SocketTextSpec>> =
      spec.socket.textSpecs;
    for (const [name, template] of Object.entries(spec.texts)) {
      const text = contract[name];
      if (text === undefined) {
        throw new Error(
          `${where}: текст «${name}» вне договора места ${socket}`,
        );
      }
      const lines: readonly unknown[] = Array.isArray(template)
        ? template
        : [template];
      if (
        !lines.every(
          (line) => typeof line === 'string' || PlugText.isBranch(line),
        )
      ) {
        throw new Error(
          `${where}: текст «${name}» — строка или ветка { when, text } / { by, cases } (R-63)`,
        );
      }
      if (text.many === true && !Array.isArray(template)) {
        throw new Error(
          `${where}: текст «${name}» — список строк по договору места ${socket}`,
        );
      }
      if (text.many !== true && Array.isArray(template)) {
        throw new Error(
          `${where}: текст «${name}» — одна строка по договору места ${socket}`,
        );
      }
    }
    for (const [name, text] of Object.entries(contract)) {
      if (text.required === true && !(name in spec.texts)) {
        throw new Error(
          `${where}: нет обязательного текста «${name}» места ${socket}`,
        );
      }
    }
  }

  /**
   * Варианты вклада по договору места: при `'any'` — любые; при именованных —
   * имя из договора, вид тот, обязательный — дан; иначе бросок с именами
   * вклада, варианта и места.
   */
  private static checkVariants(
    spec: PlugSpec,
    variants: Readonly<Record<string, PlugAction>>,
  ): void {
    const contract = spec.socket.variants;
    if (contract === 'any') return;
    const where = `Вклад ${spec.name}`;
    const socket = spec.socket.name;
    for (const [name, { kind }] of Object.entries(variants)) {
      const expected = contract[name];
      if (expected === undefined) {
        throw new Error(
          `${where}: вариант «${name}» вне договора места ${socket}`,
        );
      }
      if (kind !== expected.kind) {
        throw new Error(
          `${where}: вариант «${name}» — вид ${kind}, договор места ${socket} ждёт ${expected.kind}`,
        );
      }
    }
    for (const [name, expected] of Object.entries(contract)) {
      if (expected.required === true && !(name in spec.variants)) {
        throw new Error(
          `${where}: нет обязательного варианта «${name}» места ${socket}`,
        );
      }
    }
  }

  static define<const S extends PlugSpec>(spec: S): PlugDef<S> {
    return new PlugDef<S>(spec);
  }

  override schemas(): DefSchemas {
    const out: (readonly [string, v.GenericSchema])[] = [['data', this.data]];
    for (const a of Object.values<PlugAction>(this.variants)) {
      if (a.input !== undefined)
        out.push([`variant.${a.variant}.input`, a.input]);
    }
    return out;
  }

  normalize(): NormalizedPlug {
    return {
      dmg: this.dmg,
      ...this.texts(),
      visible: this.visible,
      socket: this.socket.name,
      key: this.key,
      reads: this.reads.map((uc) => uc.name),
      data: toJsonSchema(this.data),
      texts: this.templates,
      variants: Object.values<PlugAction>(this.variants).map((a) =>
        a.normalize(),
      ),
      examples: Object.keys(this.examples),
      ...(this.refresh.length === 0
        ? {}
        : { refresh: this.refresh.map((r) => r.normalize()) }),
      ...(this.refreshNever === undefined
        ? {}
        : { refreshNever: this.refreshNever }),
    };
  }
}

import * as v from 'valibot';
import type { FieldShape } from './field-description.types';

/** Ключ метки показа в метаданных схемы поля; он же ключ в JSON Schema графа. */
export const FIELD_SHOW_KEY = 'show';

/** Что из смысла поля показывать в форме; ключа нет — показ по умолчанию. */
export type FieldShown = {
  readonly label?: boolean;
  readonly hint?: boolean;
  readonly example?: boolean;
};

/** Показ по умолчанию (D-UI-160): подпись и подсказка видны, пример скрыт. */
const DEFAULT_SHOWN: Required<FieldShown> = {
  label: true,
  hint: true,
  example: false,
};

const KEYS = ['label', 'hint', 'example'] as const;

/**
 * Метка показа в pipe схемы поля (`input`) или в `show` правки поля
 * (`fields`): что из смысла поля видно в форме. Смысл поля домена не
 * меняется — показ решает экран (D-UI-160).
 */
export function fieldShow(shown: FieldShown): v.GenericMetadata {
  return v.metadata({ [FIELD_SHOW_KEY]: shown });
}

/**
 * Показ смысла поля по меткам `fieldShow` его схемы: слои — от внешнего к
 * внутреннему через pipe и обёртки необязательности; внешний побеждает по
 * ключам. `apply` убирает из описания поля скрытое: подсказку и пример —
 * ключом, подпись — признаком `labelHidden` (она нужна итогу и замечаниям).
 * @see field-show.test.ts
 */
export class FieldShow {
  private constructor(private readonly shown: Required<FieldShown>) {}

  static of(entry: v.GenericSchema): FieldShow {
    const out: Record<(typeof KEYS)[number], boolean> = { ...DEFAULT_SHOWN };
    FieldShow.visit(entry, (raw) => {
      for (const key of KEYS) {
        const value = raw[key];
        if (typeof value === 'boolean') out[key] = value;
      }
    });
    return new FieldShow(out);
  }

  /** Описание поля без скрытого. */
  apply<T extends FieldShape>(shape: T): T {
    const { hint, example, ...rest } = shape;
    return {
      ...rest,
      ...(hint !== undefined && this.shown.hint ? { hint } : {}),
      ...(example !== undefined && this.shown.example ? { example } : {}),
      ...(this.shown.label ? {} : { labelHidden: true as const }),
    } as T;
  }

  /**
   * Метки показа от внутреннего слоя к внешнему: обёртка необязательности
   * (`wrapped`) и вложенный pipe — раньше своих меток, так что внешняя
   * метка, пришедшая позже, побеждает по ключам. `v.getMetadata` сливает
   * значение ключа целиком — поэтому обход свой.
   */
  private static visit(
    schema: unknown,
    take: (raw: Readonly<Record<string, unknown>>) => void,
  ): void {
    if (typeof schema !== 'object' || schema === null) return;
    const { wrapped, pipe } = schema as {
      readonly wrapped?: unknown;
      readonly pipe?: readonly unknown[];
    };
    if (wrapped !== undefined) FieldShow.visit(wrapped, take);
    for (const item of pipe ?? []) {
      const { kind, type, metadata } = item as {
        readonly kind?: string;
        readonly type?: string;
        readonly metadata?: Readonly<Record<string, unknown>>;
      };
      if (kind === 'schema') FieldShow.visit(item, take);
      else if (kind === 'metadata' && type === 'metadata') {
        const raw = metadata?.[FIELD_SHOW_KEY];
        if (typeof raw === 'object' && raw !== null) {
          take(raw as Readonly<Record<string, unknown>>);
        }
      }
    }
  }
}

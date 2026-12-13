import type * as v from 'valibot';
import type { AnySocketDef } from './socket-def.types';

/**
 * Вариант в показе вклада: имя действия, подпись и заполненное «что
 * будет»; у ссылки — адрес из данных вклада, у отключённого — причина (у
 * доступного ключа нет). Скрытого и ссылки без адреса в показе нет.
 */
export type PlugShowVariant = {
  readonly action: string;
  readonly label: string;
  readonly effect: string;
  readonly link?: string;
  readonly disabled?: string;
};

/**
 * Показ вклада в данных экрана сервиса: имя вклада и ключ, заполненные
 * тексты (пустая строка списка выброшена, пустой одиночный текст — без
 * ключа), варианты, что дал сервис (`given`) и что взял (`take`, если место
 * его берёт), данные вклада.
 */
export type PlugShow = {
  readonly plug: string;
  readonly key: string;
  readonly texts: Readonly<Record<string, string | readonly string[]>>;
  readonly variants: readonly PlugShowVariant[];
  readonly given: unknown;
  readonly take?: unknown;
  readonly data: unknown;
};

/** Тексты показа по договору места: у `many` — список строк. */
export type PlugShowTexts<D extends AnySocketDef> = {
  readonly [K in keyof D['textSpecs']]?: D['textSpecs'][K] extends {
    readonly many: true;
  }
    ? readonly string[]
    : string;
};

/** Показ вклада в типах места: тексты договора, `given` и `take` по схемам. */
export type PlugShowOf<D extends AnySocketDef> = Omit<
  PlugShow,
  'texts' | 'given' | 'take'
> & {
  readonly texts: PlugShowTexts<D>;
  readonly given: v.InferOutput<D['given']>;
} & (D['take'] extends v.GenericSchema
    ? { readonly take: v.InferOutput<D['take']> }
    : unknown);

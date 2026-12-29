import type { DomainError } from 'dmg-core';
import type { ScreenAction } from '../manifest/screen-action';
import type { ActionContext } from '../screen/action-context.types';
import type { Transition } from '../screen/transition.types';
import type { ActionView, LocalView, Refusal } from './outcome.types';
import type { PlugUnit } from './plug-unit';
import type { ScreenUnit } from './screen-unit';

/**
 * Значения экземпляра без типа экрана: `params` — по схеме адреса, `data` и
 * `state` — по схемам экрана (проверяет `ScreenUnit`).
 */
export type ScreenFrame = {
  readonly params: unknown;
  readonly data: unknown;
  readonly state: unknown;
};

/** Вход шага действия без типа экрана. */
export type ErasedStepContext = ScreenFrame & {
  readonly input: unknown;
  readonly context: ActionContext;
  readonly expectedVersion?: number;
};

/** Шаги действия без типа экрана — так их зовёт исполнитель. */
export type ErasedStep = {
  command?(ctx: ErasedStepContext): unknown;
  done(ctx: ErasedStepContext, output: unknown): Transition;
  caught?(ctx: ErasedStepContext, error: DomainError): Transition;
};

/** Итог загрузки: данные и состояние, отказ UC или дефект кода с причиной (бросок). */
export type UnitLoad =
  | { readonly kind: 'ready'; readonly data: unknown; readonly state: unknown }
  | {
      readonly kind: 'refused';
      readonly refusal: Refusal;
      /** Имя вклада, чей отказ хозяин не поймал (D-UI-247). */
      readonly plug?: string;
    }
  | { readonly kind: 'defect'; readonly cause: unknown };

/** Действия и локальные действия для вида экземпляра. */
export type UnitPresentation = {
  readonly actions: readonly ActionView[];
  readonly locals: readonly LocalView[];
};

/**
 * Связь юнита экрана со сборкой набора: действия экрана в наборе (свои и
 * варианты вкладов его мест, `UiSetDef.actionsOf`) и юниты этих вкладов.
 */
export type UnitBinding = {
  readonly actions: Readonly<Record<string, ScreenAction>>;
  readonly plugs: readonly PlugUnit[];
};

/** Любой юнит экрана — публичные члены `ScreenUnit` без типа экрана. */
export type AnyScreenUnit = {
  readonly [K in keyof ScreenUnit]: ScreenUnit[K];
};

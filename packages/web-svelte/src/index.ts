// Вход `dmg-ui/web-svelte`: адаптер Svelte-модуля и место модуля в разметке
// каркаса. Договор модуля и само место — `dmg-ui/web-ui`; здесь только то,
// чему нужен `svelte`. Правила — в `.ts`, в `.svelte` — разметка: проверки
// репо читают только `.ts`.

export { default as ModulePlace } from './ModulePlace.svelte';
export {
  MODULE_PLACE_LIMIT_MS,
  MODULE_PLACE_TEXTS,
} from './module-place.const';
export type {
  ModulePlaceProps,
  ModulePlaceTexts,
  ModuleViewProps,
} from './module-place.types';
export { sourceState } from './source-state';
export { svelteModule } from './svelte-module';

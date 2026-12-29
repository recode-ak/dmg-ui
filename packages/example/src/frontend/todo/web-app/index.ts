// Модуль `todo` web-приложения: вид на Svelte.

import { svelteModule } from 'dmg-ui/web-svelte';
import type { ModuleCode, ModulePages } from 'dmg-ui/web-ui';
import TodoView from './TodoView.svelte';

export const todoModule = (pages: ModulePages): ModuleCode<HTMLElement> =>
  svelteModule(TodoView, { pages });

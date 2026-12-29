// Модуль `todo` web-приложения: вид на Svelte.

import { svelteModule } from 'dmg-ui/web-svelte';
import type { ModuleCode, ModulePages } from 'dmg-ui/web-ui';
import TodoView from './TodoView.svelte';
import type { NameOf } from './todo-lines';

export const todoModule = (
  pages: ModulePages,
  nameOf: NameOf,
): ModuleCode<HTMLElement> => svelteModule(TodoView, { pages, nameOf });

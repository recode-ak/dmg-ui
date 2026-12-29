// Модуль `todo` web-приложения: вид на Svelte.

import { svelteModule } from 'dmg-ui/web-svelte';
import type { ModuleCode, ModulePages } from 'dmg-ui/web-ui';
import { linesOf } from '../../web-app-kit/screen-views';
import { storeOf } from '../../web-app-kit/store-of';
import TodoView from './TodoView.svelte';
import { todoViews } from './todo-lines';

export const todoModule = (pages: ModulePages): ModuleCode<HTMLElement> =>
  svelteModule(TodoView, { storeAt: storeOf(pages, linesOf(todoViews)) });

// Учебный модуль `faulty`: вид на Svelte, который падает.

import { svelteModule } from 'dmg-ui/web-svelte';
import type { ModuleCode, ModulePages } from 'dmg-ui/web-ui';
import FaultyView from './FaultyView.svelte';
import { Fault } from './fault';

/** Один на загруженный кусок: повторный показ после сбоя проходит. */
const fault = new Fault();

export const faultyModule = (pages: ModulePages): ModuleCode<HTMLElement> =>
  svelteModule(FaultyView, { pages, fault });

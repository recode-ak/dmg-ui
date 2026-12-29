// Учебный модуль `faulty`: вид на Svelte, который падает.

import { svelteModule } from 'dmg-ui/web-svelte';
import type { ModuleCode, ModulePages } from 'dmg-ui/web-ui';
import { linesOf } from '../../../../frontend/web-app-kit/screen-views';
import { storeOf } from '../../../../frontend/web-app-kit/store-of';
import FaultyView from './FaultyView.svelte';
import { Fault } from './fault';
import { faultyViews } from './faulty-lines';

/** Один на загруженный кусок: повторный показ после сбоя проходит. */
const fault = new Fault();

export const faultyModule = (pages: ModulePages): ModuleCode<HTMLElement> =>
  svelteModule(FaultyView, {
    storeAt: storeOf(pages, linesOf(faultyViews)),
    fault,
  });

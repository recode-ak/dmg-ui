<script lang="ts">
import { type ModuleViewProps, sourceState } from 'dmg-ui/web-svelte';
import type { ModulePages } from 'dmg-ui/web-ui';
import { TaskListScreenDef } from '../../../platform/ui';
import ScreenView from '../../web-app-kit/ScreenView.svelte';
import { screenModel } from '../../web-app-kit/screen-model';
import { ScreenSession } from '../../web-app-kit/screen-session';
import { drawsOf } from '../../web-app-kit/screen-views';
import TaskListView from './TaskListView.svelte';
import type { ListMemory, ListStep } from './task-list-view.types';
import { type NameOf, todoViews } from './todo-lines';

const {
  pages,
  nameOf,
  given,
  host,
}: ModuleViewProps & { pages: ModulePages; nameOf: NameOf } = $props();

// svelte-ignore state_referenced_locally
const page = pages.of(given);
// svelte-ignore state_referenced_locally
const draws = drawsOf(todoViews(nameOf));
const session = ScreenSession.of(page);
const region = sourceState(session.source);
const model = $derived(screenModel(region.current, draws));
const listed = $derived(
  model.screen?.endsWith(`/${TaskListScreenDef.name}`) === true,
);

// svelte-ignore state_referenced_locally
const kept = given.kept;
let step = $state<ListStep | undefined>(
  kept.step === 'plan' || kept.step === 'several' ? kept.step : undefined,
);
let adding = $state(kept.adding === true);

/** Начатый шаг и раскрытая «Новая задача»: переживают перезагрузку. */
const memory: ListMemory = {
  get step() {
    return step;
  },
  set step(value) {
    step = value;
    host.keep('step', value);
  },
  get adding() {
    return adding;
  },
  set adding(value) {
    adding = value;
    host.keep('adding', value || undefined);
  },
};
</script>

{#if listed && model.items !== undefined}
  <TaskListView {model} {session} {memory} />
{:else}
  <ScreenView {page} {draws} />
{/if}

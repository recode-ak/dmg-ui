<script lang="ts">
import { ModuleSlot, PageSystemClock, type SlotState } from 'dmg-ui/web-ui';
import { onMount } from 'svelte';
import { childHolder, retryModule } from './module-place';
import {
  MODULE_PLACE_LIMIT_MS,
  MODULE_PLACE_TEXTS,
} from './module-place.const';
import type { ModulePlaceProps } from './module-place.types';

const {
  connect,
  go,
  faults,
  drafts,
  clock = new PageSystemClock(),
  limitMs = MODULE_PLACE_LIMIT_MS,
  reload = () => window.location.reload(),
  texts = MODULE_PLACE_TEXTS,
}: ModulePlaceProps = $props();

let node: HTMLDivElement;
let slot: ModuleSlot<HTMLElement> | undefined;
let view = $state.raw<SlotState>({ status: 'empty' });

const retry = () => {
  if (slot && view.status === 'failed') retryModule(view.reason, slot, reload);
};

// Место — одно на жизнь узла; `onMount` не следит за прочитанным, поэтому
// место не подписывается на своё же состояние.
onMount(() => {
  const created = new ModuleSlot<HTMLElement>(
    childHolder(node, () => document.createElement('div')),
    {
      clock,
      limitMs,
      go,
      faults,
      ...(drafts === undefined ? {} : { drafts }),
    },
  );
  slot = created;
  const unsubscribe = created.subscribe((state) => {
    view = state;
  });
  const disconnect = connect(created);
  return () => {
    disconnect();
    unsubscribe();
    created.clear();
  };
});
</script>

<div data-module-status={view.status}>
  <div bind:this={node}></div>
  {#if view.status === 'loading'}
    <p>{texts.loading}</p>
  {:else if view.status === 'failed'}
    <p data-module-failure={view.reason}>{texts.failed}</p>
    <button type="button" onclick={retry}>{texts.retry}</button>
  {/if}
</div>

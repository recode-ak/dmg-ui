<script lang="ts">
import { ModuleSlot, PageSystemClock, type SlotState } from 'dmg-ui/web-ui';
import { onMount } from 'svelte';
import { childHolder, placeNote, retryModule } from './module-place';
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
const note = $derived(placeNote(view, texts));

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

<!-- Вид — классы `dmg-ui/web-ui/parts.css`; их подключает продукт. -->
<div data-module-status={view.status}>
  <div bind:this={node}></div>
  {#if view.status === 'loading'}
    <div class="dmg-wait" role="status">
      <i></i><i></i><i></i>
      <p>{texts.loading}</p>
    </div>
  {:else if note}
    <div class="dmg-slot">
      <p data-module-failure={view.status === 'failed' ? view.reason : undefined}>
        {note.text}
      </p>
      {#if note.retry}
        <button
          type="button"
          class="dmg-alt"
          disabled={note.retry.disabled}
          onclick={retry}
        >
          {texts.retry}
        </button>
      {/if}
    </div>
  {/if}
</div>

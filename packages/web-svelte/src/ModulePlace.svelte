<script lang="ts">
import {
  ModuleSlot,
  PageSystemClock,
  retryModule,
  retryStays,
  type SlotState,
} from 'dmg-ui/web-ui';
import { onMount, tick } from 'svelte';
import { childHolder, placeNote, returnFocus } from './module-place';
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

let root: HTMLDivElement;
let node: HTMLDivElement;
let slot: ModuleSlot<HTMLElement> | undefined;
let view = $state.raw<SlotState>({ status: 'empty' });
const note = $derived(placeNote(view, texts));

/** Повтор без перезагрузки, после которого фокус ещё не возвращён. */
let retried: { module: string; button: EventTarget | null } | undefined;

const retry = (event: MouseEvent) => {
  if (!slot || view.status !== 'failed') return;
  // Перезагрузка — обычная загрузка страницы: фокус после неё не наш.
  if (retryStays(view.reason)) {
    retried = { module: view.module, button: event.currentTarget };
  }
  retryModule(view.reason, slot, reload);
};

/** Кадр после отрисовки: модуль успевает нарисовать заголовок. */
const frame = async () => {
  await tick();
  await new Promise(requestAnimationFrame);
};

/** Повтор кончился показом или новым отказом — вернуть фокус. */
const settle = (state: SlotState) => {
  if (retried === undefined) return;
  if (state.status === 'loading' || state.status === 'waiting') return;
  const { module, button } = retried;
  retried = undefined;
  // Цель — по нынешнему виду: показ может тут же кончиться новым отказом.
  const targets = () => {
    if (view.status === 'empty' || view.module !== module) return undefined;
    const found = view.status === 'failed' ? '.dmg-slot button' : 'h1';
    return root.querySelectorAll<HTMLElement>(found);
  };
  void returnFocus(document, button, targets, frame);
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
    settle(state);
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
<div bind:this={root} data-module-status={view.status}>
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

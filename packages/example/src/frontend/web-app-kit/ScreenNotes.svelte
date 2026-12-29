<script lang="ts">
import { tick } from 'svelte';
import { checkScreen } from './screen-acts';
import type { ScreenModel } from './screen-model.types';
import type { ScreenSession } from './screen-session';
import { SCREEN_WORDS } from './screen-texts.const';

const { model, session }: { model: ScreenModel; session: ScreenSession } =
  $props();
</script>

{#if model.note !== undefined}
  <p class="dmg-note" role="status" tabindex="-1" data-answer>
    {model.note}
  </p>
{/if}
{#if model.check !== undefined}
  <button
    type="button"
    class="dmg-alt"
    aria-disabled={model.check.idle ? 'true' : undefined}
    onclick={(event) => checkScreen(session, event.currentTarget, tick)}
    >{model.check.label ?? SCREEN_WORDS.check}</button
  >
{/if}
{#each model.issues as issue}
  <p class="dmg-note" tabindex="-1" data-answer>{issue}</p>
{/each}

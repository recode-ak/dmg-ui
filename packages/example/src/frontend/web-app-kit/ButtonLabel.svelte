<script lang="ts">
import type { ButtonModel } from './screen-model.types';
import { SCREEN_WORDS } from './screen-texts.const';

const { button }: { button: ButtonModel } = $props();
</script>

{#if button.busy}
  <span class="dmg-label">{button.label}</span>
  <span class="dmg-busy">{SCREEN_WORDS.sending}</span>
{:else}
  {button.label}
{/if}

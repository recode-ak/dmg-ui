<script lang="ts">
import { SCREEN_WORDS } from './screen-texts.const';

const { busy }: { busy: boolean } = $props();
</script>

{#if busy}
  <p class="dmg-note" data-kind="late" role="status">{SCREEN_WORDS.late}</p>
{/if}

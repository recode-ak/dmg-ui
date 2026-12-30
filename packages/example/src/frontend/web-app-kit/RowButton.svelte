<script lang="ts">
import { tick } from 'svelte';
import ButtonLabel from './ButtonLabel.svelte';
import { pressRow } from './screen-acts';
import type { RowButtonModel } from './screen-model.types';
import type { ScreenSession } from './screen-session';

const {
  button,
  session,
  look = 'dmg-alt',
}: {
  button: RowButtonModel;
  session: ScreenSession;
  look?: 'dmg-go' | 'dmg-alt';
} = $props();
</script>

<button
  type="button"
  class={look}
  data-ask={button.key}
  aria-disabled={button.idle ? 'true' : undefined}
  aria-busy={button.busy ? 'true' : undefined}
  onclick={(event) =>
    pressRow(session, button.source, event.currentTarget, tick)}
  ><ButtonLabel {button} /></button
>

<script lang="ts">
import { tick } from 'svelte';
import ButtonLabel from './ButtonLabel.svelte';
import FieldView from './FieldView.svelte';
import LateNote from './LateNote.svelte';
import { sendForm } from './screen-acts';
import { formClass } from './screen-model';
import type { FormModel } from './screen-model.types';
import type { ScreenSession } from './screen-session';

const { item, session }: { item: FormModel; session: ScreenSession } = $props();
const why = $derived(item.button.why);
</script>

<form
  data-form={item.name}
  novalidate
  onsubmit={(event) => {
    event.preventDefault();
    void sendForm(session, item.source, event.currentTarget, tick);
  }}
>
  {#each item.fields as field (field.key)}
    <FieldView {field} />
  {/each}
  {#if item.fields.length === 0 && why !== undefined}
    <small class="dmg-sub" data-why={item.name}>{why}</small>
  {:else}
    <button
      type="submit"
      class={formClass(item)}
      data-ask={item.button.key}
      aria-disabled={item.button.idle ? 'true' : undefined}
      aria-busy={item.button.busy ? 'true' : undefined}
      aria-describedby={why === undefined ? undefined : item.whyId}
      ><ButtonLabel button={item.button} /></button
    >
    <LateNote busy={item.button.busy} />
    {#if why !== undefined}
      <p class="dmg-sub" id={item.whyId}>{why}</p>
    {/if}
  {/if}
</form>

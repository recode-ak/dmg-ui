<script lang="ts">
import { sourceState } from 'dmg-ui/web-svelte';
import type { ModulePage } from 'dmg-ui/web-ui';
import { screenModel } from './screen-model';
import type { ScreenLines } from './screen-model.types';

const { page, lines }: { page: ModulePage; lines: ScreenLines } = $props();

// svelte-ignore state_referenced_locally
const region = sourceState(page.source);
const model = $derived(screenModel(region.current, lines));
</script>

<section data-screen={model.screen}>
  {#if model.note !== undefined}<p>{model.note}</p>{/if}
  {#each model.issues as issue}<p>{issue}</p>{/each}
  {#each model.lines as line}<p>{line}</p>{/each}
  {#if model.confirm !== undefined}
    <p>{model.confirm.label}</p>
    <button type="button" onclick={() => page.confirm()}>Да</button>
  {/if}
  {#each model.rows as row}
    <div>
      {#each row as item}
        <button
          type="button"
          disabled={!item.available}
          onclick={() => page.press(item)}>{item.label}</button
        >
      {/each}
    </div>
  {/each}
  {#each model.forms as form (form.name)}
    <form
      data-form={form.name}
      onsubmit={(event) => {
        event.preventDefault();
        void page.send(form.source);
      }}
    >
      {#each form.fields as field (field.key)}
        <label>
          {field.label}
          <input
            name={field.name}
            defaultValue={field.value}
            oninput={(event) =>
              field.form.enter(field.name, event.currentTarget.value)}
          />
        </label>
        {#each field.issues as issue}<p>{issue}</p>{/each}
      {/each}
      <button type="submit" disabled={form.disabled}>{form.label}</button>
    </form>
  {/each}
  {#each model.links as link}<a href={link.href}>{link.label}</a>{/each}
</section>

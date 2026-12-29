<script lang="ts">
import type { RegionStore } from './region-store';

const { store }: { store: RegionStore } = $props();

// Слушатель только помечает смену: модель считается в отрисовке, и бросок
// вида на новых данных ловит рамка.
let change = $state(0);
let changes = 0;

$effect(() =>
  store.subscribe(() => {
    changes += 1;
    change = changes;
  }),
);

const model = $derived.by(() => {
  void change;
  return store.get();
});
</script>

<section data-screen={model.screen}>
  {#if model.note !== undefined}<p>{model.note}</p>{/if}
  {#each model.issues as issue}<p>{issue}</p>{/each}
  {#each model.lines as line}<p>{line}</p>{/each}
  {#if model.confirm !== undefined}
    <p>{model.confirm.label}</p>
    <button type="button" onclick={store.confirm}>Да</button>
  {/if}
  {#each model.rows as row}
    <div>
      {#each row as item}
        <button
          type="button"
          disabled={!item.available}
          onclick={() => store.press(item)}>{item.label}</button
        >
      {/each}
    </div>
  {/each}
  {#each model.forms as form (form.name)}
    <form
      data-form={form.name}
      onsubmit={(event) => {
        event.preventDefault();
        void store.send(form);
      }}
    >
      {#each form.fields as field (field.key)}
        <label>
          {field.label}
          <input
            name={field.name}
            defaultValue={field.value}
            oninput={(event) => store.enter(field, event.currentTarget.value)}
          />
        </label>
        {#each field.issues as issue}<p>{issue}</p>{/each}
      {/each}
      <button type="submit" disabled={form.disabled}>{form.label}</button>
    </form>
  {/each}
  {#each model.links as link}<a href={link.href}>{link.label}</a>{/each}
</section>

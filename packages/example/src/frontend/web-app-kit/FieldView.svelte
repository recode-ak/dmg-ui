<script lang="ts">
import { chosenIndex, flip, selectChoice, toggleChoice } from './screen-acts';
import type { FieldModel } from './screen-model.types';
import { SCREEN_WORDS } from './screen-texts.const';

const { field }: { field: FieldModel } = $props();

const id = $derived(`f-${field.key}`);
const binding = $derived(field.binding);
const choices = $derived(binding.choices ?? []);
const grouped = $derived(
  field.widget === 'radio' ||
    field.widget === 'scale' ||
    field.widget === 'checkboxes',
);
const invalid = $derived(field.issues.length > 0 ? 'true' : undefined);
const described = $derived(
  [
    ...(field.hint === undefined ? [] : [`${id}-hint`]),
    ...(field.issues.length > 0 ? [`${id}-issues`] : []),
  ].join(' ') || undefined,
);
/** Что у каждого элемента ввода: имя, подпись и замечания. */
const common = $derived({
  name: field.name,
  'aria-invalid': invalid,
  'aria-describedby': described,
} as const);
</script>

{#snippet hint()}
  {#if field.hint !== undefined}
    <small class="dmg-sub" id="{id}-hint">{field.hint}</small>
  {/if}
{/snippet}

{#snippet issues()}
  {#if field.issues.length > 0}
    <span id="{id}-issues">
      {#each field.issues as issue}
        <p class="dmg-note" data-kind="wrong">{issue}</p>
      {/each}
    </span>
  {/if}
{/snippet}

{#if grouped}
  <fieldset class="dmg-field" disabled={field.disabled}>
    <legend>{field.label}</legend>
    {@render hint()}
    <div class="app-options">
      {#each choices as choice, index (index)}
        <label class="dmg-pick">
          {#if field.widget === 'checkboxes'}
            <input
              type="checkbox"
              {...common}
              checked={choice.chosen}
              aria-disabled={choice.blocked === undefined ? undefined : 'true'}
              title={choice.blocked}
              onchange={(event) =>
                toggleChoice(binding, choice, event.currentTarget)}
            />
          {:else}
            <input
              type="radio"
              {...common}
              name="{id}-{field.name}"
              value={String(index)}
              checked={choice.chosen}
              onchange={() => binding.onInput(choice.value)}
            />
          {/if}
          <span>{choice.label}</span>
        </label>
      {/each}
    </div>
    {@render issues()}
  </fieldset>
{:else if field.widget === 'checkbox'}
  <div class="dmg-field">
    <label class="dmg-pick">
      <input
        type="checkbox"
        {...common}
        disabled={field.disabled}
        checked={choices[0]?.chosen === true}
        onchange={(event) => flip(binding, event.currentTarget.checked)}
      />
      <span>{field.label}</span>
    </label>
    {@render hint()}
    {@render issues()}
  </div>
{:else}
  <label class="dmg-field">
    <span id="{id}-label">{field.label}</span>
    {@render hint()}
    {#if field.widget === 'textarea'}
      <textarea
        {...common}
        aria-labelledby="{id}-label"
        rows="4"
        disabled={field.disabled}
        defaultValue={field.value}
        oninput={(event) => binding.onInput(event.currentTarget.value)}
      ></textarea>
    {:else if field.widget === 'select'}
      <select
        {...common}
        aria-labelledby="{id}-label"
        disabled={field.disabled}
        value={chosenIndex(choices)}
        onchange={(event) => selectChoice(binding, event.currentTarget.value)}
      >
        {#if !field.required || chosenIndex(choices) === ''}
          <option value="">{SCREEN_WORDS.choose}</option>
        {/if}
        {#each choices as choice, index (index)}
          <option value={String(index)}>{choice.label}</option>
        {/each}
      </select>
    {:else if field.widget === 'secret'}
      <input
        {...common}
        aria-labelledby="{id}-label"
        type="password"
        autocomplete="new-password"
        readonly={field.readonly}
        disabled={field.disabled}
        oninput={(event) => binding.onInput(event.currentTarget.value)}
      />
    {:else}
      <input
        {...common}
        aria-labelledby="{id}-label"
        type={field.widget === 'number' || field.widget === 'date'
          ? field.widget
          : 'text'}
        disabled={field.disabled}
        defaultValue={field.value}
        oninput={(event) => binding.onInput(event.currentTarget.value)}
      />
    {/if}
    {@render issues()}
  </label>
{/if}

<script lang="ts">
import { sourceState } from 'dmg-ui/web-svelte';
import type { ModulePage } from 'dmg-ui/web-ui';
import { tick } from 'svelte';
import FieldView from './FieldView.svelte';
import {
  checkScreen,
  confirmYes,
  declineQuestion,
  pickRow,
  pressRow,
  sendForm,
  unfold,
} from './screen-acts';
import { screenModel } from './screen-model';
import type {
  ButtonModel,
  FormModel,
  RowButtonModel,
  ScreenDraws,
} from './screen-model.types';
import { ScreenSession } from './screen-session';
import { SCREEN_WORDS } from './screen-texts.const';

const { page, draws }: { page: ModulePage; draws: ScreenDraws } = $props();

// svelte-ignore state_referenced_locally
const session = ScreenSession.of(page);
const region = sourceState(session.source);
const model = $derived(screenModel(region.current, draws));
const primary = $derived(model.forms.filter((f) => f.place === 'primary'));
const actions = $derived(model.forms.filter((f) => f.place === 'action'));
const folded = $derived(model.forms.filter((f) => f.place === 'folded'));
</script>

{#snippet label(button: ButtonModel)}
  {#if button.busy}
    <span class="dmg-label">{button.label}</span>
    <span class="dmg-busy">{SCREEN_WORDS.sending}</span>
  {:else}
    {button.label}
  {/if}
{/snippet}

{#snippet late(busy: boolean)}
  {#if busy}
    <p class="dmg-note" data-kind="late" role="status">{SCREEN_WORDS.late}</p>
  {/if}
{/snippet}

{#snippet rowButton(button: RowButtonModel)}
  {#if button.why === undefined}
    <button
      type="button"
      class="dmg-alt"
      aria-disabled={button.idle ? 'true' : undefined}
      aria-busy={button.busy ? 'true' : undefined}
      onclick={(event) =>
        pressRow(session, button.source, event.currentTarget, tick)}
      >{@render label(button)}</button
    >
  {:else}
    <small class="dmg-sub" data-why={button.name}>{button.why}</small>
  {/if}
{/snippet}

{#snippet submit(button: ButtonModel, kind: string, why: string | undefined)}
  <button
    type="submit"
    class={kind}
    aria-disabled={button.idle ? 'true' : undefined}
    aria-busy={button.busy ? 'true' : undefined}
    aria-describedby={why}>{@render label(button)}</button
  >
  {@render late(button.busy)}
{/snippet}

{#snippet form(item: FormModel, kind: string)}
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
    {#if item.fields.length === 0 && item.button.why !== undefined}
      <small class="dmg-sub" data-why={item.name}>{item.button.why}</small>
    {:else}
      {@render submit(
        item.button,
        kind,
        item.button.why === undefined ? undefined : item.whyId,
      )}
      {#if item.button.why !== undefined}
        <p class="dmg-sub" id={item.whyId}>{item.button.why}</p>
      {/if}
    {/if}
  </form>
{/snippet}

<section class="app-screen" data-screen={model.screen}>
  {#if model.title !== undefined}<h1 class="dmg-say" tabindex="-1">{model.title}</h1>{/if}
  {#if model.hint !== undefined}<p class="dmg-sub">{model.hint}</p>{/if}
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
      >{SCREEN_WORDS.check}</button
    >
  {/if}
  {#each model.issues as issue}
    <p class="dmg-note" tabindex="-1" data-answer>{issue}</p>
  {/each}
  {#if model.confirm !== undefined}
    <div
      class="app-question"
      data-question
      tabindex="-1"
      role="group"
      aria-label={model.confirm.label}
    >
      <p>{model.confirm.label}</p>
      <p class="dmg-sub">{model.confirm.description}</p>
      <div class="app-acts">
        <button
          type="button"
          class="dmg-even"
          aria-disabled={model.confirm.yes.idle ? 'true' : undefined}
          aria-busy={model.confirm.yes.busy ? 'true' : undefined}
          onclick={(event) => confirmYes(session, event.currentTarget, tick)}
          >{@render label(model.confirm.yes)}</button
        >
        <button
          type="button"
          class="dmg-alt"
          aria-disabled={model.confirm.no.idle ? 'true' : undefined}
          onclick={(event) =>
            declineQuestion(session, event.currentTarget, tick)}
          >{SCREEN_WORDS.no}</button
        >
      </div>
      {@render late(model.confirm.yes.busy)}
    </div>
  {/if}
  {#if model.facts.length > 0}
    <dl class="dmg-facts">
      {#each model.facts as fact}
        <div>
          <dt>{fact.label}</dt>
          <dd>{fact.text}</dd>
        </div>
      {/each}
    </dl>
  {/if}
  {#each primary as item (item.name)}{@render form(item, 'dmg-go')}{/each}
  {#if model.items !== undefined}
    {#if model.items.rows.length === 0}
      {#if model.items.none !== ''}
        <p class="dmg-sub">{model.items.none}</p>
      {/if}
    {:else}
      <ul class="dmg-rows">
        {#each model.items.rows as row (row.key)}
          <li>
            <div class="app-pick">
              {#if row.pick !== undefined}
                {@const pick = row.pick}
                <label class="dmg-pick">
                  <input
                    type="checkbox"
                    aria-label={pick.label}
                    checked={pick.chosen}
                    disabled={pick.idle}
                    onchange={(event) =>
                      pickRow(session, pick, event.currentTarget)}
                  />
                </label>
              {/if}
              <p>
                {#if row.open === undefined}
                  {row.title}
                {:else}
                  {@render rowButton(row.open)}
                {/if}
                {#if row.detail !== undefined}<small>{row.detail}</small>{/if}
              </p>
            </div>
            {#if row.actions.length > 0}
              <div class="app-acts">
                {#each row.actions as button (button.key)}
                  {@render rowButton(button)}
                {/each}
              </div>
            {/if}
            {@render late(
              row.open?.busy === true || row.actions.some((b) => b.busy),
            )}
          </li>
        {/each}
      </ul>
    {/if}
  {/if}
  {#each model.rows as row}
    <div class="app-acts">
      {#each row as button (button.key)}{@render rowButton(button)}{/each}
      {@render late(row.some((button) => button.busy))}
    </div>
  {/each}
  {#if actions.length > 0}
    <div class="app-acts">
      {#each actions as item (item.name)}
        {@render form(item, 'dmg-alt')}
      {/each}
    </div>
  {/if}
  {#each folded as item (item.name)}
    <details use:unfold={item.open}>
      <summary class="dmg-alt">{item.button.label}</summary>
      {@render form(item, 'dmg-even')}
    </details>
  {/each}
  {#each model.links as link}
    <a class="dmg-alt" href={link.href}>{link.label}</a>
  {/each}
</section>

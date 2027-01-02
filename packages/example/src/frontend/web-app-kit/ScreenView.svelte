<script lang="ts">
import { sourceState } from 'dmg-ui/web-svelte';
import type { ModulePage } from 'dmg-ui/web-ui';
import type { Snippet } from 'svelte';
import FormView from './FormView.svelte';
import LateNote from './LateNote.svelte';
import QuestionView from './QuestionView.svelte';
import RowButton from './RowButton.svelte';
import ScreenNotes from './ScreenNotes.svelte';
import { pickRow, unfold } from './screen-acts';
import { screenLayout, screenModel } from './screen-model';
import type { ScreenDraws } from './screen-model.types';
import { ScreenSession } from './screen-session';

const {
  page,
  draws,
  body,
}: {
  page: ModulePage;
  draws: ScreenDraws;
  /** Своё содержимое экрана: после сведений, перед главным действием. */
  body?: Snippet;
} = $props();

// svelte-ignore state_referenced_locally
const session = ScreenSession.of(page);
const region = sourceState(session.source);
const model = $derived(screenModel(region.current, draws));
const layout = $derived(screenLayout(model));
</script>

{#snippet folded()}
  {#each layout.folded as item (item.name)}
    <details class="dmg-fold" use:unfold={item.open}>
      <summary>{item.button.label}</summary>
      <FormView {item} {session} />
    </details>
  {/each}
{/snippet}

<section class="app-screen" data-screen={model.screen}>
  <div class={layout.beside ? 'app-beside' : undefined}>
    <div class="app-screen">
      {#if model.before !== undefined}<p class="dmg-sub">{model.before}</p>{/if}
      {#if model.title !== undefined}<h1 class="dmg-say" tabindex="-1">{model.title}</h1>{/if}
      {#if model.below !== undefined}<p class="dmg-sub">{model.below}</p>{/if}
      {#if model.hint !== undefined}<p class="dmg-sub">{model.hint}</p>{/if}
      <ScreenNotes {model} {session} />
      {#if model.confirm !== undefined}
        <QuestionView question={model.confirm} {session} />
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
      {@render body?.()}
      {#each layout.primary as item (item.name)}
        <FormView {item} {session} />
      {/each}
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
                  {#if row.opens === undefined}
                    <p>
                      {#if row.open === undefined}
                        {row.title}
                      {:else}
                        <RowButton button={row.open} {session} />
                      {/if}
                      {#if row.detail !== undefined}<small>{row.detail}</small>{/if}
                    </p>
                  {:else}
                    <!-- Форма внутри абзаца — не разметка: строка с формой-названием стоит блоком. -->
                    <div>
                      <FormView
                        item={{
                          ...row.opens,
                          button: { ...row.opens.button, label: row.title },
                        }}
                        {session}
                      />
                      {#if row.detail !== undefined}<small>{row.detail}</small>{/if}
                    </div>
                  {/if}
                </div>
                {#if row.actions.length > 0 || row.forms !== undefined}
                  <div class="app-acts">
                    {#each row.actions as button (button.key)}
                      <RowButton {button} {session} />
                    {/each}
                    {#each row.forms ?? [] as item (item.name)}
                      {#if item.fields.length === 0}
                        <FormView {item} {session} />
                      {:else}
                        <details class="app-add" use:unfold={item.open}>
                          <summary class="dmg-alt">{item.button.label}</summary>
                          <FormView {item} {session} />
                        </details>
                      {/if}
                    {/each}
                  </div>
                {/if}
                <LateNote
                  busy={row.open?.busy === true ||
                    row.actions.some((b) => b.busy)}
                />
              </li>
            {/each}
          </ul>
        {/if}
      {/if}
      {#each model.rows as row}
        <div class="app-acts">
          {#each row as button (button.key)}
            <RowButton {button} {session} />
          {/each}
          <LateNote busy={row.some((button) => button.busy)} />
        </div>
      {/each}
      {#if layout.actions.length > 0}
        <div class={layout.acts}>
          {#each layout.actions as item (item.name)}
            <FormView {item} {session} />
          {/each}
        </div>
      {/if}
      {#each model.links as link}
        <a class="dmg-alt" href={link.href}>{link.label}</a>
      {/each}
      {#if !layout.beside}{@render folded()}{/if}
    </div>
    {#if layout.beside}
      <div class="app-aside">{@render folded()}</div>
    {/if}
  </div>
</section>

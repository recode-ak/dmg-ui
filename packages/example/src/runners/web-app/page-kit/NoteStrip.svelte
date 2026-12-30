<script lang="ts">
import { ExternalUrl } from 'dmg-ui';
import type {
  ModuleShell,
  PageNotice,
  PageRegionName,
  ShellNote,
} from 'dmg-ui/web-ui';
import type { PageWords } from './page-words.types';
import { hideNote, openNote } from './shell-focus';

const {
  shell,
  notice,
  words,
  front,
  frame,
}: {
  shell: Pick<ModuleShell<HTMLElement>, 'openNote' | 'forgetNote'>;
  notice: PageNotice;
  words: PageWords;
  front: PageRegionName;
  /** Кадр после отрисовки. */
  frame(): Promise<void>;
} = $props();

let unfolded = $state(false);
let section: HTMLElement | undefined = $state();
let more: HTMLElement | undefined = $state();
$effect(() => {
  if (notice.notes.length === 0) unfolded = false;
});

/** Старое впереди: пришедшее не подменяет строку под пальцем. */
const first = $derived(notice.notes[0]);
/** Последнее пришедшее: убранное прежнего заново не объявляет. */
let heard = 0;
let said = $state('');
$effect(() => {
  const last = notice.notes.at(-1);
  if (last === undefined) said = '';
  if (last === undefined || Number(last.key) < heard) return;
  heard = Number(last.key);
  said = last.text === undefined ? last.label : `${last.label}. ${last.text}`;
});
const rest = $derived(notice.notes.length - 1);
const canOpen = $derived(notice.link !== 'signed-out');

const open = (
  event: { currentTarget: Element },
  note: ShellNote,
  link: ShellNote['links'][number],
) => {
  unfolded = false;
  void openNote(shell, note.key, link.address, event.currentTarget, frame);
};
const hide = (
  event: { currentTarget: Element },
  notes: readonly ShellNote[],
) => {
  void hideNote(
    shell,
    notes.map(({ key }) => key),
    front,
    event.currentTarget,
    frame,
  );
};
</script>

<svelte:window
  onclick={(event) => {
    if (section !== undefined && !event.composedPath().includes(section))
      unfolded = false;
  }}
  onkeydown={(event) => {
    if (event.key !== 'Escape' || !unfolded) return;
    unfolded = false;
    more?.focus();
  }}
/>

<div class="app-notes">
  <!-- Всегда в разметке: объявляют только пришедшее, без кнопок. -->
  <p class="app-said" role="status">{said}</p>
  {#if first !== undefined}
    <section class="app-note" bind:this={section} aria-label={words.notes}>
      <div class="app-note-line">
        <button
          type="button"
          class="app-note-more"
          bind:this={more}
          data-note="more"
          aria-expanded={unfolded}
          onclick={() => {
            unfolded = !unfolded;
          }}
        >
          <span class="app-note-text">
            {#if unfolded}<b>{words.notes}</b>{:else}<b>{first.label}</b>
              {first.text ?? ''}{/if}
          </span>
          {#if rest > 0 && !unfolded}<span class="app-note-rest">{words.more} {rest}</span
            >{/if}
        </button>
        {#if !unfolded}
          {@const link = first.links[0]}
          {#if link !== undefined && canOpen}
            <button
              type="button"
              class="dmg-alt app-note-quick"
              data-note="open"
              onclick={(event) => open(event, first, link)}>{words.open}</button
            >
          {/if}
          <!-- Узко — крестик, слово остаётся программам чтения. -->
          <button
            type="button"
            class="dmg-alt app-note-hide"
            data-note="hide"
            onclick={(event) => hide(event, [first])}
            ><svg viewBox="0 0 24 24" aria-hidden="true"
              ><path d="M18 6 6 18M6 6l12 12" /></svg
            ><span>{words.hide}</span></button
          >
        {/if}
      </div>
      {#if unfolded}
        <div class="app-note-list">
          <ul>
            {#each notice.notes as note (note.key)}
              <li>
                <p><b>{note.label}</b> <small>{note.at}</small></p>
                {#if note.text !== undefined}<p>{note.text}</p>{/if}
                <div class="app-acts">
                  {#if canOpen}
                    {#each note.links as link, index (index)}
                      <button
                        type="button"
                        class="dmg-alt"
                        onclick={(event) => open(event, note, link)}
                        >{link.label}</button
                      >
                    {/each}
                  {/if}
                  {#each note.outlinks as link (link.name)}
                    {#if ExternalUrl.isSafe(link.link)}
                      <a
                        class="dmg-alt"
                        href={link.link}
                        target="_blank"
                        rel="noopener noreferrer">{link.label}</a
                      >
                    {/if}
                  {/each}
                  <button
                    type="button"
                    class="dmg-alt"
                    onclick={(event) => hide(event, [note])}>{words.hide}</button
                  >
                </div>
              </li>
            {/each}
          </ul>
          <p class="dmg-sub">{words.onlyHere}</p>
          {#if rest > 0}
            <button
              type="button"
              class="dmg-alt"
              data-note="hide-all"
              onclick={(event) => hide(event, notice.notes)}
              >{words.hideAll}</button
            >
          {/if}
        </div>
      {/if}
    </section>
  {/if}
</div>

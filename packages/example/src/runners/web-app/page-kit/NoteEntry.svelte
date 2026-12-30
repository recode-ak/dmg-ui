<script lang="ts">
import { ExternalUrl } from 'dmg-ui';
import type { ShellNote } from 'dmg-ui/web-ui';
import type { PageWords } from './page-words.types';

/** Одна запись раскрытого списка уведомлений. */
const {
  note,
  words,
  canOpen,
  onopen,
  onhide,
}: {
  note: ShellNote;
  words: PageWords;
  canOpen: boolean;
  onopen(
    event: { currentTarget: Element },
    link: ShellNote['links'][number],
  ): void;
  onhide(event: { currentTarget: Element }): void;
} = $props();
</script>

<p class="app-note-head">
  <b>{note.label}</b> <small>{note.at}</small>
</p>
{#if note.text !== undefined}<p>{note.text}</p>{/if}
<div class="app-acts">
  {#if canOpen}
    {#each note.links as link, index (index)}
      <button
        type="button"
        class="dmg-alt"
        onclick={(event) => onopen(event, link)}>{link.label}</button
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
  <button type="button" class="dmg-alt app-note-hide" onclick={onhide}
    ><svg viewBox="0 0 24 24" aria-hidden="true"
      ><path d="M18 6 6 18M6 6l12 12" /></svg
    ><span>{words.hide}</span></button
  >
</div>

<script lang="ts">
import { type Snippet, tick } from 'svelte';
import ButtonLabel from './ButtonLabel.svelte';
import LateNote from './LateNote.svelte';
import { confirmYes, declineQuestion } from './screen-acts';
import { questionName } from './screen-model';
import type { ConfirmModel } from './screen-model.types';
import type { ScreenSession } from './screen-session';
import { SCREEN_WORDS } from './screen-texts.const';

const {
  question,
  session,
  whole = false,
  children,
}: {
  question: ConfirmModel;
  session: Pick<ScreenSession, 'confirm' | 'decline'>;
  /** Вопрос стоит вместо экрана: он и есть заголовок. */
  whole?: boolean;
  /** О чём спрашивают — перед кнопками. */
  children?: Snippet;
} = $props();
</script>

<div
  class="app-question"
  data-question
  tabindex="-1"
  role="group"
  aria-label={questionName(question)}
>
  {#if whole}
    <h1 class="dmg-say">{question.label}</h1>
  {:else}
    <p class="dmg-part">{question.label}</p>
  {/if}
  {#if question.about !== undefined}
    <p class="app-about">{question.about}</p>
  {/if}
  <p class="dmg-sub">{question.description}</p>
  {@render children?.()}
  <div class="dmg-acts">
    <button
      type="button"
      class="dmg-go"
      aria-disabled={question.yes.idle ? 'true' : undefined}
      aria-busy={question.yes.busy ? 'true' : undefined}
      onclick={(event) => confirmYes(session, event.currentTarget, tick)}
      ><ButtonLabel button={question.yes} /></button
    >
    <button
      type="button"
      class="dmg-alt"
      aria-disabled={question.no.idle ? 'true' : undefined}
      onclick={(event) => declineQuestion(session, event.currentTarget, tick)}
      >{SCREEN_WORDS.no}</button
    >
  </div>
  <LateNote busy={question.yes.busy} />
</div>

<script lang="ts">
import { tick } from 'svelte';
import ButtonLabel from './ButtonLabel.svelte';
import LateNote from './LateNote.svelte';
import { confirmYes, declineQuestion } from './screen-acts';
import type { ConfirmModel } from './screen-model.types';
import type { ScreenSession } from './screen-session';
import { SCREEN_WORDS } from './screen-texts.const';

const {
  question,
  session,
}: { question: ConfirmModel; session: ScreenSession } = $props();
</script>

<div
  class="app-question"
  data-question
  tabindex="-1"
  role="group"
  aria-label={question.label}
>
  <p class="dmg-part">{question.label}</p>
  <p class="dmg-sub">{question.description}</p>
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

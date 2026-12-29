<script lang="ts">
import { ModulePlace } from 'dmg-ui/web-svelte';
import type { ModulePassport, PageDrafts } from 'dmg-ui/web-ui';
import type { WebAppShell } from './web-app-shell';

const {
  shell,
  passports,
  drafts,
}: {
  shell: WebAppShell;
  passports: readonly ModulePassport[];
  drafts: PageDrafts;
} = $props();

// svelte-ignore state_referenced_locally
let bars = $state.raw(shell.bars());

$effect(() =>
  shell.watch((next) => {
    bars = next;
  }),
);
</script>

<nav>
  {#each passports as passport}
    {#each passport.menu as item}<a href={item.href}>{item.label}</a>{/each}
  {/each}
</nav>
{#each bars as bar (bar.region)}
  <div data-region={bar.region}>
    {#if bar.closable && bar.open}
      <button type="button" data-close onclick={() => shell.close(bar.region)}
        >Закрыть</button
      >
    {/if}
    {#if bar.note !== undefined}<p>{bar.note}</p>{/if}
    <ModulePlace
      connect={(slot) => shell.connect(bar.region, slot)}
      go={shell.follow}
      faults={shell.fault}
      {drafts}
    />
  </div>
{/each}

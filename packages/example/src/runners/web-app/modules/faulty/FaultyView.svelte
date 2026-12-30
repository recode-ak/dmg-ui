<script lang="ts">
import { type ModuleViewProps, sourceState } from 'dmg-ui/web-svelte';
import type { ModulePages } from 'dmg-ui/web-ui';
import { type Fault, faultWhen } from './fault';

const {
  pages,
  given,
  fault,
}: ModuleViewProps & { pages: ModulePages; fault: Fault } = $props();

// svelte-ignore state_referenced_locally
const region = sourceState(pages.of(given).source);
const address = $derived(region.current.state.address);
let pressed = $state(false);
</script>

<section data-screen={address?.screen}>
  {fault.check(faultWhen(address?.params), pressed)}
  <h1 class="dmg-say" tabindex="-1">Учебный раздел</h1>
  <p>Учебный раздел, вид которого ломается.</p>
  <button
    type="button"
    data-break
    onclick={() => {
      pressed = true;
    }}>Сломать</button
  >
</section>

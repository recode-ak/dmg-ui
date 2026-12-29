<script lang="ts">
import type { ModuleViewProps } from 'dmg-ui/web-svelte';
import type { StoreOf } from '../../../../frontend/web-app-kit/store-of';
import { type Fault, faultWhen } from './fault';

const {
  storeAt,
  given,
  fault,
}: ModuleViewProps & { storeAt: StoreOf; fault: Fault } = $props();

// svelte-ignore state_referenced_locally
const store = storeAt(given);
let change = $state(0);
let changes = 0;
let pressed = $state(false);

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
  {fault.check(faultWhen(model.params), pressed)}
  <p>Учебный раздел, вид которого ломается.</p>
  <button
    type="button"
    data-break
    onclick={() => {
      pressed = true;
    }}>Сломать</button
  >
</section>

<script lang="ts">
import type { ModuleGiven, ModuleHost } from 'dmg-ui/web-ui';
import type { Component } from 'svelte';

const {
  view: View,
  extra,
  first,
  host,
}: {
  // biome-ignore lint/suspicious/noExplicitAny: вид со своими props; их сверяет `svelteModule`
  view: Component<any>;
  extra: object;
  first: ModuleGiven;
  host: ModuleHost;
} = $props();

// svelte-ignore state_referenced_locally
let given = $state.raw(first);

export function update(next: ModuleGiven) {
  given = next;
}
</script>

<svelte:boundary onerror={(error) => host.failed(error)}>
  <View {...extra} {given} {host} />
  {#snippet failed()}{/snippet}
</svelte:boundary>

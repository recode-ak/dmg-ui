<script lang="ts">
import type { ModuleViewProps } from 'dmg-ui/web-svelte';
import ScreenView from '../../web-app-kit/ScreenView.svelte';
import type { StoreOf } from '../../web-app-kit/store-of';

const { storeAt, given }: ModuleViewProps & { storeAt: StoreOf } = $props();

// svelte-ignore state_referenced_locally
const store = storeAt(given);
</script>

<ScreenView {store} />

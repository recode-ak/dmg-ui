<script lang="ts">
import type { ModuleViewProps } from 'dmg-ui/web-svelte';
import type { ModulePages } from 'dmg-ui/web-ui';
import ScreenView from '../../web-app-kit/ScreenView.svelte';
import { linesOf } from '../../web-app-kit/screen-views';
import { todoViews } from './todo-lines';

const { pages, given }: ModuleViewProps & { pages: ModulePages } = $props();

// svelte-ignore state_referenced_locally
const page = pages.of(given);
const lines = linesOf(todoViews);
</script>

<ScreenView {page} {lines} />

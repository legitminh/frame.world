<script lang="ts">
  import { onMount, type Snippet } from 'svelte';
  import '@legitminh/keyflow/styles.css';
  import '../app.css';
  let { children }: { children: Snippet } = $props();

  // iOS ignores the viewport's zoom limits. The world has its own pinch, from pointer events.
  onMount(() => {
    const block = (event: Event) => { if (event.cancelable) event.preventDefault(); };
    const blockPinch = (event: TouchEvent) => { if (event.touches.length > 1) block(event); };
    const gestures = ['gesturestart', 'gesturechange', 'gestureend'];
    for (const name of gestures) document.addEventListener(name, block, { passive: false });
    document.addEventListener('touchmove', blockPinch, { passive: false });
    return () => { for (const name of gestures) document.removeEventListener(name, block); document.removeEventListener('touchmove', blockPinch); };
  });
</script>

{@render children()}

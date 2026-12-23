<script lang="ts" module>
  /** How long dice tumble before they settle. */
  export const TUMBLE = 1000;
</script>

<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import { reroll } from '../world/dice';
  import { pingParts } from '../world/pings';
  import type { ChatMessage } from '../world/protocol';
  import { session } from '../world/session.svelte';

  /** What a message says. A roll that just came in flickers through other results, slower and slower, before it settles. */
  let { message }: { message: ChatMessage } = $props();
  const since = untrack(() => performance.now() - (session.rolledAt.get(message) ?? -Infinity));
  const fresh = since < TUMBLE && !matchMedia('(prefers-reduced-motion: reduce)').matches;
  let tumbling = $state(fresh), shown = $state(untrack(() => fresh ? reroll(message.text) : message.text));
  onMount(() => {
    if (!fresh) return;
    const end = performance.now() + TUMBLE - since;
    let timer: ReturnType<typeof setTimeout>;
    const next = () => {
      const left = end - performance.now();
      if (left <= 0) { shown = message.text; tumbling = false; return; }
      shown = reroll(message.text);
      timer = setTimeout(next, Math.min(left, 40 + 130 * (1 - left / TUMBLE) ** 2));
    };
    next();
    return () => clearTimeout(timer);
  });
</script>

{#if message.kind === 'roll'}<span class={['roll', tumbling ? 'tumbling' : fresh && 'settled']} aria-hidden={tumbling} style:min-width={`${message.text.length}ch`}>{shown}</span>
{:else}<span>{#each pingParts(message) as item, index (index)}{#if item.ping}<strong>{item.part}</strong>{:else}{item.part}{/if}{/each}</span>{/if}

<style>
  .roll { display: inline-block; font-weight: 700; }
  .tumbling { opacity: .65; }
  .settled { animation: settle .35s ease-out; transform-origin: left center; }
  @keyframes settle { from { transform: scale(1.25); color: var(--accent-2); } }
</style>

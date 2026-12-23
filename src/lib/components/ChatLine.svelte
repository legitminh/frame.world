<script lang="ts">
  import { hue, profile } from '../profile.svelte';
  import { pingParts } from '../world/pings';
  import { session } from '../world/session.svelte';

  /** The latest chat as one line in the toolbar, as in chaos.gallery: the newest on the right, older ones slide left and fade out. Its width never changes. */
  let { open }: { open: () => void } = $props();
  const latest = $derived(session.chat.slice(-24));
</script>

<!-- The chat tool next to it opens the same thing from the keyboard. -->
<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div class="chat-line" onclick={open}>
  <ol aria-label="latest chat" aria-live="polite">
    {#each latest as message (message)}
      <li class={message.kind} class:pinged={message.pings?.includes(profile.uid)}>{#if message.kind !== 'note'}<span class="author" style:--hue={hue(message.uid)}>{message.name}</span>{/if}<span>{#each pingParts(message) as item, part (part)}{#if item.ping}<strong>{item.part}</strong>{:else}{item.part}{/if}{/each}</span></li>
    {/each}
  </ol>
</div>

<style>
  .chat-line { width: calc(var(--min-box) * 8); max-width: 100%; height: var(--min-box); overflow: hidden; display: flex; justify-content: flex-end; align-items: center; cursor: pointer; font-size: calc(var(--min-box) * .4); line-height: 1.4;
    background: color-mix(in srgb, var(--primary) 5%, transparent); mask-image: linear-gradient(to right, transparent, #000 calc(var(--min-box) * 1.5)); }
  ol { display: flex; flex: none; gap: 1.2ch; margin: 0; padding: 0 .6ch; list-style: none; white-space: nowrap; }
  li { flex: none; padding: 0 .4ch; border-radius: 6px; animation: arrive .3s ease-out; }
  .author { font-weight: 700; color: hsl(var(--hue) 65% 48%); margin-right: .6ch; }
  .roll { font-weight: 700; }
  .note { opacity: .7; font-style: italic; }
  .pinged { background: color-mix(in srgb, var(--accent) 28%, transparent); }
  @keyframes arrive { from { opacity: 0; transform: translateX(2ch); } }
  @media (prefers-reduced-motion: reduce) { li { animation: none; } }
</style>

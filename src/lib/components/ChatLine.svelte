<script lang="ts">
  import Control from '../sketch/Control.svelte';
  import { hue, profile } from '../profile.svelte';
  import { pingParts } from '../world/pings';
  import { session } from '../world/session.svelte';

  /**
   * The latest chat as one line in the toolbar, as in chaos.gallery: the newest on the right, older ones slide left and
   * fade out. All of it is one control that opens the whole chat. Its width never changes.
   */
  let { open, toggle, priority }: { open: boolean; toggle: () => void; priority: number } = $props();
  const latest = $derived(session.chat.slice(-24)), last = $derived(latest.at(-1));
</script>

<Control {priority} onclick={toggle} aria-label="chat" aria-pressed={open} title="open the chat and talk">
  <span class="chat-line">
    <span class="items">
      {#each latest as message (message)}
        <span class={['item', message.kind, message.pings?.includes(profile.uid) && 'pinged']}>{#if message.kind !== 'note'}<span class="author" style:--hue={hue(message.uid)}>{message.name}</span>{/if}<span>{#each pingParts(message) as item, part (part)}{#if item.ping}<strong>{item.part}</strong>{:else}{item.part}{/if}{/each}</span></span>
      {:else}<span class="item note">chat</span>{/each}
    </span>
  </span>
</Control>
<!-- What a button holds is read as its name, so new messages are announced from here. -->
{#if !open}<span class="spoken" role="log">{last ? `${last.name} ${last.text}` : ''}</span>{/if}

<style>
  .chat-line { width: calc(var(--min-box) * 8); max-width: calc(100vw - var(--min-box) * 2); height: var(--min-box); overflow: hidden; display: inline-flex; justify-content: flex-end; align-items: center; vertical-align: top; font-size: calc(var(--min-box) * .4); line-height: 1.4;
    mask-image: linear-gradient(to right, transparent, #000 calc(var(--min-box) * 1.5)); }
  .items { display: flex; flex: none; gap: 1.2ch; padding: 0 .6ch; white-space: nowrap; }
  .item { flex: none; padding: 0 .4ch; border-radius: 6px; animation: arrive .3s ease-out; }
  .author { font-weight: 700; color: hsl(var(--hue) 65% 48%); margin-right: .6ch; }
  .roll { font-weight: 700; }
  .note { opacity: .7; font-style: italic; }
  .pinged { background: color-mix(in srgb, var(--accent) 28%, transparent); }
  .spoken { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
  @keyframes arrive { from { opacity: 0; transform: translateX(2ch); } }
  @media (prefers-reduced-motion: reduce) { .item { animation: none; } }
</style>

<script lang="ts">
  import { tick } from 'svelte';
  import { LineTextBox, type TextBoxController } from '@legitminh/keyflow';
  import { hue, profile } from '../profile.svelte';
  import { session } from '../world/session.svelte';
  import { CHAT_LIMIT, type ChatMessage } from '../world/protocol';

  /** Always a small box with the latest messages; `open` shows the whole chat with a line to type in. */
  let { open = $bindable(false), openChat }: { open?: boolean; openChat: () => void } = $props();
  let text = $state(''), box = $state<TextBoxController>(), list = $state<HTMLOListElement>(), entered = false;
  const messages = $derived(open ? session.chat : session.chat.slice(-30));

  $effect(() => { void messages.length; void open; const element = list; void tick().then(() => element?.scrollTo({ top: element.scrollHeight })); });
  $effect(() => { if (open && box) void box.enter(); });

  /** Enter sends and starts the next line; Escape or a click elsewhere closes the chat. */
  function done(_: string, reason: string) {
    const send = entered && reason === 'exit', line = text.trim();
    entered = false;
    if (!send) { text = ''; open = false; return; }
    if (line && session.say(line)) text = '';
    void tick().then(() => requestAnimationFrame(() => { if (open) void box?.enter(); }));
  }
  /** Split a message around the @names it pings. */
  function parts(message: ChatMessage) {
    const names = session.players.flatMap((player) => [player.name, player.uid]).sort((a, b) => b.length - a.length).map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    return message.pings?.length && names.length ? message.text.split(new RegExp(`(@(?:${names.join('|')}))`, 'gi')).map((part) => ({ part, ping: part.startsWith('@') && part.length > 1 })) : [{ part: message.text, ping: false }];
  }
</script>

{#snippet line(message: ChatMessage)}
  <li class={message.kind} class:mine={message.uid === profile.uid} class:pinged={message.pings?.includes(profile.uid)}>
    {#if message.kind !== 'note'}<span class="author" style:--hue={hue(message.uid)}>{message.name}</span>{/if}
    <span class="text">{#each parts(message) as item, index (index)}{#if item.ping}<strong>{item.part}</strong>{:else}{item.part}{/if}{/each}</span>
  </li>
{/snippet}

{#if open}
  <section class="chat full" aria-label="chat" data-keyflow-textbox-keep-open onkeydowncapture={(event) => { entered = event.key === 'Enter'; }}>
    <ol bind:this={list} role="log">{#each messages as message, index (index)}{@render line(message)}{/each}</ol>
    {#if session.status === 'offline'}<p class="muted">you are on your own here, so only you see this.</p>{:else if session.status !== 'live'}<p class="muted">not connected.</p>{/if}
    <LineTextBox bind:this={box} bind:value={text} label="message" placeholder="say something, @name to ping, /d20 to roll" maxlength={CHAT_LIMIT} exitOnClickOutside onexit={done} --textbox-width="100%" />
  </section>
{:else if session.chat.length}
  <!-- The chat tool opens the same thing from the keyboard. -->
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
  <div class="chat small" onclick={openChat}><ol bind:this={list} aria-label="latest chat">{#each messages as message, index (index)}{@render line(message)}{/each}</ol></div>
{/if}

<style>
  .chat { position: absolute; z-index: 4; font-size: var(--tool-font-size); line-height: 1.4; background: color-mix(in srgb, var(--background) 72%, transparent); }
  .small { left: 8px; bottom: 8px; width: min(60%, calc(var(--min-box) * 8)); height: calc(var(--min-box) * 3); border-radius: 10px; cursor: pointer; font-size: calc(var(--tool-font-size) * .85); }
  .full { inset: auto 0 0 0; height: min(70%, calc(var(--min-box) * 14)); padding: calc(var(--min-box) / 4); display: flex; flex-direction: column; backdrop-filter: blur(3px); }
  .full > ol { width: 100%; max-width: var(--page-max-width); margin: 0 auto; }
  ol { list-style: none; margin: 0; padding: 6px 10px; overflow-y: auto; overscroll-behavior: contain; height: 100%; flex: 1 1 auto; min-height: 0; }
  li { padding: 1px 6px; border-radius: 8px; overflow-wrap: anywhere; animation: arrive .3s ease-out; }
  .author { font-weight: 700; color: hsl(var(--hue) 65% 48%); margin-right: .6ch; }
  .roll .text { font-weight: 700; }
  .note { opacity: .7; font-style: italic; }
  .pinged { background: color-mix(in srgb, var(--accent) 28%, transparent); }
  @keyframes arrive { from { opacity: 0; transform: translateY(8px); } }
</style>

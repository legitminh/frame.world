<script lang="ts" module>
  /** What was typed and sent during this visit, oldest first, for the up and down arrows. */
  const said: string[] = [];
</script>

<script lang="ts">
  import { tick } from 'svelte';
  import { LineTextBox, type TextBoxController } from '@legitminh/keyflow';
  import { hue, profile } from '../profile.svelte';
  import { session } from '../world/session.svelte';
  import { CHAT_LIMIT, type ChatMessage } from '../world/protocol';
  import MessageText from './MessageText.svelte';

  /** The whole chat with a line to type in, while `open`. The toolbar always shows the latest of it (ChatLine). */
  let { open = $bindable(false) }: { open?: boolean } = $props();
  let text = $state(''), box = $state<TextBoxController>(), list = $state<HTMLOListElement>(), entered = false;
  const messages = $derived(session.chat);

  $effect(() => { void messages.length; void open; const element = list; void tick().then(() => element?.scrollTo({ top: element.scrollHeight })); });
  $effect(() => { if (open && box) void box.enter(); });

  /** How many messages back the line is, and what was being typed before going back. */
  let back = 0, draft = '';
  /** Up and down go through the messages sent before, like a command line; down past the newest returns what was being typed. */
  function recall(event: KeyboardEvent) {
    const step = event.key === 'ArrowUp' ? 1 : event.key === 'ArrowDown' ? -1 : 0, field = event.target;
    if (!step || event.isComposing || event.shiftKey || event.metaKey || event.ctrlKey || event.altKey || !(field instanceof HTMLTextAreaElement || field instanceof HTMLInputElement)) return;
    event.preventDefault(); event.stopPropagation();
    const next = Math.max(0, Math.min(said.length, back + step));
    if (next === back) return;
    if (!back) draft = text;
    back = next; text = back ? said[said.length - back] : draft;
    void tick().then(() => field.setSelectionRange(field.value.length, field.value.length));
  }
  /** Enter sends and starts the next line; Escape or a click elsewhere closes the chat. */
  function done(_: string, reason: string) {
    const send = entered && reason === 'exit', line = text.trim();
    entered = false; back = 0; draft = '';
    if (!send) { text = ''; open = false; return; }
    if (line && session.say(line)) { text = ''; if (said.at(-1) !== line) said.push(line); if (said.length > 100) said.shift(); }
    void tick().then(() => requestAnimationFrame(() => { if (open) void box?.enter(); }));
  }
</script>

{#snippet line(message: ChatMessage)}
  <li class={message.kind} class:mine={message.uid === profile.uid} class:pinged={message.pings?.includes(profile.uid)}>
    {#if message.kind !== 'note'}<span class="author" style:--hue={hue(message.uid)}>{message.name}</span>{/if}
    <MessageText {message} />
  </li>
{/snippet}

{#if open}
  <section class="chat full" aria-label="chat" data-keyflow-textbox-keep-open onkeydowncapture={(event) => { entered = event.key === 'Enter'; recall(event); }}>
    <ol bind:this={list} role="log">{#each messages as message (message)}{@render line(message)}{/each}</ol>
    {#if session.status === 'offline'}<p class="muted">you are on your own here, so only you see this.</p>{:else if session.status !== 'live'}<p class="muted">not connected.</p>{/if}
    <LineTextBox bind:this={box} bind:value={text} label="message" placeholder="say something, @name to ping, /d20 to roll" maxlength={CHAT_LIMIT} exitOnClickOutside onexit={done} --textbox-width="100%" />
  </section>
{/if}

<style>
  .chat { position: absolute; z-index: 4; font-size: var(--tool-font-size); line-height: 1.4; background: color-mix(in srgb, var(--background) 72%, transparent); }
  .full { inset: auto 0 0 0; height: min(70%, calc(var(--min-box) * 14)); padding: calc(var(--min-box) / 4); display: flex; flex-direction: column; backdrop-filter: blur(3px); }
  .full > ol { width: 100%; max-width: var(--page-max-width); margin: 0 auto; }
  ol { list-style: none; margin: 0; padding: 6px 10px; overflow-y: auto; overscroll-behavior: contain; height: 100%; flex: 1 1 auto; min-height: 0; }
  li { padding: 1px 6px; border-radius: 8px; overflow-wrap: anywhere; animation: arrive .3s ease-out; }
  .author { font-weight: 700; color: hsl(var(--hue) 65% 48%); margin-right: .6ch; }
  .note { opacity: .7; font-style: italic; }
  .pinged { background: color-mix(in srgb, var(--accent) 28%, transparent); }
  @keyframes arrive { from { opacity: 0; transform: translateY(8px); } }
</style>

<script lang="ts">
  import { KeypathToggle, keypath_visibility, LineTextBox, lockstep_scrolling, min_box, set_theme_id, state_theme, SubKeyframe, themes, format_shortcut, type ThemeId } from '@legitminh/keyflow';
  import Control from '../sketch/Control.svelte';
  import Account from './Account.svelte';
  import { accountsEnabled } from '../account.svelte';
  import { bindMove, controls, MOVES, resetMoves, saveControls, type Move } from '../controls.svelte';
  import { profile, saveProfile } from '../profile.svelte';
  import { cleanName, NAME_LIMIT } from '../world/protocol';

  let { back, renamed }: { back: () => void; renamed: () => void } = $props();
  const DEFAULT_BOX = 40;
  const scale = (factor: number) => min_box.set(Math.min(96, Math.max(20, Math.round(min_box.value * factor))));
  const themeIds: ThemeId[] = [...themes.map((_, index) => index), 'system'];
  const label = (key: string) => format_shortcut(key.startsWith('arrow') ? [key] : key);

  /** The move waiting for its new key. */
  let listening = $state<Move>(), note = $state('');
  $effect(() => {
    if (!listening) return;
    const move = listening;
    // Before Keyflow sees it, so the key only sets the move.
    const down = (event: KeyboardEvent) => {
      if (['Shift', 'Meta', 'Control', 'Alt'].includes(event.key)) return;
      event.preventDefault(); event.stopImmediatePropagation();
      if (event.key !== 'Escape') note = bindMove(move, event.key) ? '' : 'that key cannot be used. pick a letter, a number, a symbol or an arrow.';
      listening = undefined;
    };
    addEventListener('keydown', down, { capture: true });
    return () => removeEventListener('keydown', down, { capture: true });
  });
</script>

<div class="toolbar"><Control keys="esc" onclick={back}>back</Control><h1>settings</h1></div>

<h2>you</h2>
<div class="row">
  <span class="pair"><span class="stream-label">public name</span>
    <LineTextBox bind:value={profile.name} label="public name" placeholder={profile.uid || 'guest'} maxlength={NAME_LIMIT} onexit={() => { profile.name = profile.name.trim() && cleanName(profile.name); saveProfile(); renamed(); }} /></span>
  <span class="muted">id {profile.uid}</span>
</div>
{#if accountsEnabled}<Account />{:else}<p class="muted">this site has no sign-in set up, so everyone is a guest: your world is deleted soon after everyone leaves it.</p>{/if}

<h2>theme</h2>
<div class="row">
  {#each themeIds as id (id)}
    <Control onclick={() => set_theme_id(id)} aria-pressed={state_theme.theme_id === id}>{id === 'system' ? 'system' : themes[id].name}{state_theme.theme_id === id ? ' ✓' : ''}</Control>
  {/each}
</div>

<h2>shortcut labels</h2>
<div class="row"><KeypathToggle shown_label="shown · hide" hidden_label="hidden · show" /> <span class="muted">{keypath_visibility.visible ? 'shown' : 'hidden'}</span></div>

<h2>size</h2>
<div class="row">
  <Control onclick={() => scale(0.75)}>× 0.75</Control>
  <span class="stream-label">{min_box.value} px</span>
  <Control onclick={() => scale(1.25)}>× 1.25</Control>
  <Control onclick={() => min_box.set(DEFAULT_BOX)}>reset size</Control>
</div>

<h2>page scrolling</h2>
<div class="row">
  <Control onclick={() => lockstep_scrolling.set(false)} aria-pressed={!lockstep_scrolling.enabled}>native{!lockstep_scrolling.enabled ? ' ✓' : ''}</Control>
  <Control onclick={() => lockstep_scrolling.set(true)} aria-pressed={lockstep_scrolling.enabled}>by page{lockstep_scrolling.enabled ? ' ✓' : ''}</Control>
</div>

<h2>world</h2>
<div class="stack">
  <SubKeyframe label="movement" onclose={() => { listening = undefined; }}>
    {#snippet children(menu)}
      <p class="muted">hold a key to move; the longer you hold, the faster you go. you can hold two at once.</p>
      {#each MOVES as move (move)}
        <div class="row"><span class="move">{move}</span>
          <Control disabled={!menu.active} onclick={() => { note = ''; listening = move; }} aria-label={`change the key for ${move}, now ${controls.keys[move]}`}>{listening === move ? 'press a key…' : label(controls.keys[move])}</Control></div>
      {/each}
      {#if note}<p class="notice" role="alert">{note}</p>{/if}
      <div class="row"><Control disabled={!menu.active} onclick={resetMoves}>reset keys</Control></div>
      <h3>wheel and touchpad</h3>
      <p class="muted">a mouse wheel moves forward and back. two fingers on a touchpad move the view, and pinching goes forward and back. if yours is taken for the other, choose it here.</p>
      <div class="row">
        {#each ['auto', 'mouse', 'touchpad'] as const as kind (kind)}
          <Control disabled={!menu.active} onclick={() => { controls.scroll = kind; saveControls(); }} aria-pressed={controls.scroll === kind}>{kind}{controls.scroll === kind ? ' ✓' : ''}</Control>
        {/each}
      </div>
    {/snippet}
  </SubKeyframe>
  <SubKeyframe label="world editor">
    {#snippet children(menu)}
      <h3>draw only with a stylus</h3>
      <p class="muted">the mouse and fingers move the view instead of drawing.</p>
      <div class="row">
        {#each [false, true] as on (on)}
          <Control disabled={!menu.active} onclick={() => { controls.penOnly = on; saveControls(); }} aria-pressed={controls.penOnly === on}>{on ? 'on' : 'off'}{controls.penOnly === on ? ' ✓' : ''}</Control>
        {/each}
      </div>
    {/snippet}
  </SubKeyframe>
</div>
<div class="row"><Control onclick={back}>back</Control></div>

<style>
  .move { display: inline-block; min-width: 10ch; }
</style>

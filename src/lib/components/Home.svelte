<script lang="ts">
  import Control from '../sketch/Control.svelte';
  import Settings from './Settings.svelte';
  /** What this is, and everything a player can set up before going in. */
  let { enter }: { enter: () => void } = $props();
</script>

<div class="page home">
  <div class="toolbar drawing-tools" role="toolbar" aria-label="frame.world"><Control onclick={enter}>enter world</Control></div>
  <h1 aria-label="frame.world"><span class="frame">frame</span>.world</h1>
  <p class="muted">draw a world, put worlds inside it, and play in it together.</p>
  <Settings />
</div>

<style>
  .toolbar { font-size: calc(var(--min-box) * .8); line-height: var(--min-box); }
  .home h1 { font-size: calc(var(--min-box) * 1.8); margin-top: var(--min-box); }
  .frame { display: inline-block; border: 2px dashed currentColor; padding: 0 .25ch; margin-right: .1ch; }
</style>

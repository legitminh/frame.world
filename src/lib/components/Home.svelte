<script lang="ts">
  import Control from '../sketch/Control.svelte';
  import ToolIcon from '../sketch/ToolIcon.svelte';
  let { world, settings }: { world: () => void; settings: () => void } = $props();
</script>

<div class="page home">
  <div class="toolbar drawing-tools" role="toolbar" aria-label="frame.world">
    <Control onclick={world}>world</Control>
    <span class="spacer"></span>
    <Control onclick={settings} aria-label="settings"><ToolIcon name="settings" /></Control>
  </div>
  <h1 aria-label="frame.world"><span class="frame">frame</span>.world</h1>
  <p class="muted">draw a world, put worlds inside it, and play in it together.</p>
</div>

<style>
  .toolbar { font-size: calc(var(--min-box) * .8); line-height: var(--min-box); }
  .home h1 { font-size: calc(var(--min-box) * 1.8); margin-top: calc(var(--min-box) * 2); }
  .frame { display: inline-block; border: 2px dashed currentColor; padding: 0 .25ch; margin-right: .1ch; }
</style>

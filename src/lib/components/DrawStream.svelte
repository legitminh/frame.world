<script lang="ts">
  import { HorizontalSlider } from '@legitminh/keyflow';
  import { INK, SHAPE_KINDS, type WorldEditor, type WorldToolState } from 'visual.editor';
  import Control from '../sketch/Control.svelte';
  import ColorWheel from '../sketch/ColorWheel.svelte';
  import ToolIcon from '../sketch/ToolIcon.svelte';

  /** Settings of the tool in hand: size, opacity, shape and color. */
  let { editor, tools, ink }: { editor: WorldEditor; tools: WorldToolState; ink: string } = $props();
  const PALETTE = [INK, '#ffffff', '#868e96', '#e03131', '#f08c00', '#fcc419', '#2f9e44', '#1c7ed6', '#7048e8'];
  const colorName = (color: string) => color === INK ? 'ink, which follows the theme' : color;
  let wheel = $state(false);
</script>

<div class="tool-stream" role="toolbar" aria-label={`${tools.tool} settings`}>
  {#if tools.tool === 'eraser'}
    <span class="pair"><span class="stream-label">size {tools.eraserSize}</span><HorizontalSlider value={tools.eraserSize} min={4} max={200} step={2} label="eraser size" onchange={(eraserSize: number) => editor.setTools({ eraserSize })} /></span>
  {:else}
    {#if tools.tool === 'shape'}
      {#each SHAPE_KINDS as shape (shape)}<Control onclick={() => editor.setTools({ shape })} aria-pressed={tools.shape === shape} aria-label={shape}><ToolIcon name={shape} /></Control>{/each}
      <Control onclick={() => editor.setTools({ filled: !tools.filled })} aria-pressed={tools.filled}>filled{tools.filled ? ' ✓' : ''}</Control>
    {/if}
    {#if tools.tool === 'brush'}<Control onclick={() => editor.setTools({ pressure: !tools.pressure })} aria-pressed={tools.pressure}>pressure{tools.pressure ? ' ✓' : ''}</Control>{/if}
    {#if tools.tool !== 'fill' && tools.tool !== 'eyedropper' && !(tools.tool === 'shape' && tools.filled)}
      <span class="pair"><span class="stream-label">size {tools.size}</span><HorizontalSlider value={tools.size} min={1} max={120} step={1} label="size" onchange={(size: number) => editor.setTools({ size })} /></span>
    {/if}
    {#if tools.tool !== 'eyedropper'}<span class="pair"><span class="stream-label">opacity {Math.round(tools.opacity * 100)}%</span><HorizontalSlider value={Math.round(tools.opacity * 100)} min={5} max={100} step={5} label="opacity" onchange={(value: number) => editor.setTools({ opacity: value / 100 })} /></span>{/if}
    {#each PALETTE as color (color)}
      <Control onclick={() => editor.setTools({ color })} aria-pressed={tools.color === color} aria-label={colorName(color)}><span class="swatch" class:on={tools.color === color} style:background={color === INK ? ink : color}></span></Control>
    {/each}
    <Control onclick={() => { wheel = !wheel; }} aria-pressed={wheel}><span class="swatch" style:background={tools.color === INK ? ink : tools.color}></span> color {wheel ? '▴' : '▾'}</Control>
    {#if wheel}<ColorWheel value={tools.color === INK ? '#202733' : tools.color} onchange={(color) => editor.setTools({ color })} size={140} />{/if}
  {/if}
</div>

<style>
  .swatch { display: inline-block; width: .8em; height: .8em; vertical-align: -.08em; border-radius: 4px; border: 1px solid var(--tertiary); }
  .swatch.on { outline: 2px solid var(--primary); outline-offset: 1px; }
</style>

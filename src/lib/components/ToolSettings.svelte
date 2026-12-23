<script lang="ts">
  import { HorizontalSlider, NumberBox } from '@legitminh/keyflow';
  import { INK, SHAPE_KINDS, type WorldTool } from 'visual.editor';
  import BrushTypes from '../sketch/BrushTypes.svelte';
  import ColorPalette from '../sketch/ColorPalette.svelte';
  import Control from '../sketch/Control.svelte';
  import ToolIcon from '../sketch/ToolIcon.svelte';
  import { BRUSH_TYPES, brushInUse, isPaint, kit, setBrushType, setColor, settingsOf, type Paint } from '../tools.svelte';

  /** The settings of one tool, laid out as in Notework: size and opacity, then palette and recent, then the color setter. */
  let { tool, ink }: { tool: WorldTool; ink: string } = $props();
</script>

{#snippet setter(label: string, get: () => number, set: (value: number) => void, max: number, speed: number, unit = '')}
  <span class="pair"><span class="stream-label">{label}</span><NumberBox resizePause autoSelectAllContent bind:value={get, set} min={1} {max} step={1} width="4ch" label={`${tool} ${label} value`} format={(value: number) => `${value}${unit}`} /></span>
  <HorizontalSlider glide terminal bind:value={get, set} min={1} {max} step={1} {speed} label={`${tool} ${label}`} />
{/snippet}
{#snippet paint(kind: Paint)}
  {#if kind === 'shape'}
    <span class="stream-label">shape</span>
    {#each SHAPE_KINDS as shape (shape)}<Control glide terminal onclick={() => { kit.shape = shape; }} aria-pressed={kit.shape === shape} aria-label={shape}><ToolIcon name={shape} /></Control>{/each}
    <Control onclick={() => { kit.filled = !kit.filled; }} aria-pressed={kit.filled}>filled{kit.filled ? ' ✓' : ''}</Control>
    <span class="stream-break" aria-hidden="true"></span>
  {/if}
  {#if kind !== 'fill'}{@render setter('size', () => settingsOf(kind).size, (size) => { settingsOf(kind).size = size; }, 300, 40)}{/if}
  {@render setter('opacity', () => Math.round(settingsOf(kind).opacity * 100), (value) => { settingsOf(kind).opacity = value / 100; }, 100, 50, '%')}
  {#if kind === 'brush' && (brushInUse().sizePressure || brushInUse().opacityPressure || brushInUse().flowPressure)}<Control onclick={() => { kit.pressure = !kit.pressure; }} aria-pressed={kit.pressure}>pen pressure{kit.pressure ? ' ✓' : ''}</Control>{/if}
  <span class="stream-break" aria-hidden="true"></span>
  <ColorPalette glide palette={kit.palette} selected={settingsOf(kind).slot} recent={kit.recent} ink={INK} inkPreview={ink}
    onselect={(slot) => { settingsOf(kind).slot = slot; }} onset={(color) => setColor(kind, color)} />
  {#if kind === 'brush'}<span class="stream-break" aria-hidden="true"></span><BrushTypes kind="brush" types={BRUSH_TYPES} current={kit.brushes[kit.brush].type} onchoose={setBrushType} />{/if}
{/snippet}

<div class="tool-stream">
  {#if tool === 'eraser'}{@render setter('size', () => kit.eraserSize, (size) => { kit.eraserSize = size; }, 500, 60)}
  {:else if isPaint(tool)}{@render paint(tool)}{/if}
</div>

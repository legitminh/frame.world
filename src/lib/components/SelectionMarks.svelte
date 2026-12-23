<script lang="ts">
  import type { Transformer } from '../world/transformer.svelte';

  /** The lasso's loop, and the selection's outline, handles and pivot. */
  let { transformer }: { transformer: Transformer } = $props();
  let now = $state.raw<ReturnType<Transformer['look']>>();
  // The camera and the world can move under it, so it is placed anew every frame while a tool is in hand.
  $effect(() => {
    if (!transformer.mode) { now = undefined; return; }
    let frame = requestAnimationFrame(function next() { now = transformer.look(); frame = requestAnimationFrame(next); });
    return () => cancelAnimationFrame(frame);
  });
  const text = (points: readonly (readonly [number, number] | { x: number; y: number })[]) => points.map((p) => 'x' in p ? `${p.x},${p.y}` : p.join(',')).join(' ');
  const SIZE = 6;
</script>

{#if transformer.mode}
  <svg class="selection-marks" aria-hidden="true">
    {#if transformer.path.length}<polygon class="under" points={text(transformer.path)} /><polygon class="ants" points={text(transformer.path)} />{/if}
    {#if now && !transformer.path.length && now.corners.every((corner) => corner.visible)}
      <polygon class="under" points={text(now.corners)} /><polygon class="ants box" points={text(now.corners)} />
      {#each now.corners as { x, y }, index (index)}<rect class="handle" x={x - SIZE} y={y - SIZE} width={SIZE * 2} height={SIZE * 2} />{/each}
      {#each now.edges as { x, y }, index (index)}<circle class="handle" cx={x} cy={y} r={SIZE} />{/each}
      <g class="pivot" transform={`translate(${now.at.x} ${now.at.y})`}><circle r="5" /><path d="M-9 0H9M0-9V9" /></g>
    {/if}
  </svg>
{/if}

<style>
  .selection-marks { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
  polygon { fill: none; stroke-width: 1.5; }
  .under { stroke: var(--background); stroke-width: 3; }
  .ants { stroke: #1c7ed6; stroke-dasharray: 6 5; }
  .box { fill: rgb(28 126 214 / .05); }
  .handle { fill: #fff; stroke: #1c7ed6; stroke-width: 2; }
  .pivot { fill: none; stroke: #e8590c; stroke-width: 2; }
</style>

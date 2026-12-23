<script lang="ts">
  import type { WorldEditor } from 'visual.editor';
  import { ROOT } from 'visual.editor/world';
  import { hue } from '../profile.svelte';
  import { describe, measure, trace, type Point } from '../world/drags';
  import { session } from '../world/session.svelte';

  /** An arrow from where each dragged object was to where it is, with the distance under its point. */
  let { editor }: { editor: WorldEditor } = $props();
  interface Arrow { id: number; color: string; line: string; head: string; end?: Point; text: string[] }
  let arrows = $state.raw<Arrow[]>([]);
  const HEAD = 16;

  function look(): Arrow[] {
    const { view, store } = editor;
    return session.drags.flatMap(({ id, uid, parent, from, to }) => {
      if ((from[0] === to[0] && from[1] === to[1]) || !store.object(parent)) return [];
      const { line, end } = trace(view, editor.frameOf(parent), from, to);
      if (line.length < 2) return [];
      let head = '';
      if (end) {
        // The line stops inside the head, so its blunt end does not show at the point.
        const start = line[0], before = line[line.length - 2], long = Math.hypot(end[0] - before[0], end[1] - before[1]) || 1, x = (end[0] - before[0]) / long, y = (end[1] - before[1]) / long;
        const size = Math.min(HEAD, Math.hypot(end[0] - start[0], end[1] - start[1])), bx = end[0] - x * size, by = end[1] - y * size, wide = size * .5;
        head = `${end[0]},${end[1]} ${bx - y * wide},${by + x * wide} ${bx + y * wide},${by - x * wide}`;
        while (line.length > 1 && Math.hypot(line.at(-1)![0] - end[0], line.at(-1)![1] - end[1]) < size) line.pop();
        line.push([bx, by]);
      }
      return [{ id, color: `hsl(${hue(uid)} 65% 48%)`, line: line.join(' '), head, end, text: describe(measure(view, parent === ROOT, from, to)) }];
    });
  }
  // The camera can move under an arrow, so it is placed anew every frame while there is one.
  const any = $derived(session.drags.length > 0);
  $effect(() => {
    if (!any) { arrows = []; return; }
    let frame = requestAnimationFrame(function next() { arrows = look(); frame = requestAnimationFrame(next); });
    return () => cancelAnimationFrame(frame);
  });
</script>

{#if arrows.length}
  <div class="drags" aria-hidden="true">
    <!-- An arrow that goes up runs through its own box: over the box, under the text. -->
    {#each arrows as { id, color, end, text } (id)}
      {#if end}<div class="under" style:left="{end[0]}px" style:top="{end[1]}px"><div class="measure" style:border-color={color}>{#each text as line, index (index)}<div>{line}</div>{/each}</div></div>{/if}
    {/each}
    <svg>{#each arrows as arrow (arrow.id)}<g style:color={arrow.color}><polyline class="edge" points={arrow.line} /><polygon class="edge" points={arrow.head} /><polyline points={arrow.line} /><polygon points={arrow.head} /></g>{/each}</svg>
  </div>
{/if}

<style>
  .drags { position: absolute; inset: 0; z-index: 1; overflow: hidden; pointer-events: none; }
  svg { position: absolute; z-index: 1; inset: 0; width: 100%; height: 100%; }
  polyline { fill: none; stroke: currentColor; stroke-width: 4; }
  polygon { fill: currentColor; }
  .edge { stroke: var(--background); stroke-width: 8; stroke-linejoin: round; }
  polygon.edge { stroke-width: 4; }
  .under { position: absolute; width: 0; display: flex; justify-content: center; }
  .measure > div { position: relative; z-index: 2; }
  .measure { flex: none; margin-top: 6px; padding: 0 .3em; border: 2px solid; border-radius: 10px; background: color-mix(in srgb, var(--background) 80%, transparent); color: var(--primary);
    font-size: var(--min-box); line-height: 1.15; white-space: nowrap; font-variant-numeric: tabular-nums; }
</style>

<script lang="ts">
  import { onDestroy } from 'svelte';
  import { HoldLayer } from '@legitminh/keyflow';
  import { controls, MOVES, type Move } from '../controls.svelte';

  /** Movement keys. Holding speeds up, so far places are quick to reach and a tap is still small. */
  let { travel, taken = '' }: { /** Keys that mean something else for now. */ taken?: string; travel: (right: number, down: number, forward: number) => void } = $props();
  const START = 420, held = new Map<Move, number>();
  let frame = 0, last = 0;
  const speed = (seconds: number) => START * Math.min(40, 1 + (seconds * 1.7) ** 2.2);
  function press(move: Move) { held.set(move, performance.now()); if (!frame) { last = performance.now(); frame = requestAnimationFrame(step); } }
  function step(now: number) {
    frame = 0;
    if (!held.size) return;
    const passed = Math.min(0.05, Math.max(0, now - last) / 1000); last = now;
    // One speed for all directions, from the key held longest, so diagonals stay straight.
    const since = (now - Math.min(...held.values())) / 1000, pace = speed(since) * passed, axis = (plus: Move, minus: Move) => (held.has(plus) ? 1 : 0) - (held.has(minus) ? 1 : 0);
    const right = axis('right', 'left'), down = axis('down', 'up'), slant = right && down ? Math.SQRT1_2 : 1;
    travel(right * pace * slant, down * pace * slant, axis('forward', 'backward') * START * Math.min(5, 1 + since) * passed);
    frame = requestAnimationFrame(step);
  }
  // A key that is taken while it is down is let go of here.
  $effect(() => { for (const move of MOVES) if (taken.includes(controls.keys[move])) held.delete(move); });
  onDestroy(() => cancelAnimationFrame(frame));
</script>

{#each MOVES.filter((move) => !taken.includes(controls.keys[move])) as move (move)}
  <HoldLayer keys={controls.keys[move].startsWith('arrow') ? [controls.keys[move]] : controls.keys[move]} on_pressed_down={() => press(move)} on_pressed_up={() => held.delete(move)} />
{/each}

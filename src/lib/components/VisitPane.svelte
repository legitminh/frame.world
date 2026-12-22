<script lang="ts">
  import { LineTextBox } from '@legitminh/keyflow';
  import Control from '../sketch/Control.svelte';
  import { session } from '../world/session.svelte';
  import { isWorldCode, type WorldInfo } from '../world/protocol';

  let { visit }: { visit: (code?: string) => void } = $props();
  let code = $state(''), worlds = $state.raw<WorldInfo[]>([]), phase = $state<'loading' | 'ready' | 'failed'>('loading');
  /** A code, or a link that ends in one. */
  const wanted = $derived(code.trim().toLowerCase().split('/').at(-1) ?? '');
  async function load() { phase = 'loading'; try { worlds = await session.list(); phase = 'ready'; } catch { phase = 'failed'; } }
  void load();
</script>

<h2>visit another world</h2>
{#if session.serverSet}
<div class="row"><LineTextBox bind:value={code} label="world code" placeholder="world code or link" maxlength={200} onexit={(_, reason) => { if (reason === 'exit' && isWorldCode(wanted)) visit(wanted); }} /><Control disabled={!isWorldCode(wanted)} onclick={() => visit(wanted)}>go</Control></div>
{#if !session.own}<div class="row"><Control onclick={() => visit()}>back to my world</Control></div>{/if}
<h3>open worlds</h3>
<ul>
  {#each worlds.filter((world) => world.code !== session.code) as world (world.code)}
    <li><Control onclick={() => visit(world.code)}>{world.name}</Control> <span class="muted">god {world.god} · {world.players} here</span></li>
  {/each}
</ul>
{#if phase === 'loading'}<p class="muted" role="status">looking…</p>
{:else if phase === 'failed'}<p class="notice" role="status">the list could not be loaded.</p>
{:else if !worlds.some((world) => world.code !== session.code)}<p class="muted" role="status">no public worlds right now. ask a friend for their code.</p>{/if}
<div class="row"><Control onclick={load}>refresh</Control></div>
{:else}<p class="muted">this site has no world server, so there are no other worlds to visit. everything else works.</p>{/if}

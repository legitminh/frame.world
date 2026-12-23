<script lang="ts">
  import { ROOT } from 'visual.editor';
  import Control from '../sketch/Control.svelte';
  import { session } from '../world/session.svelte';
  import type { AccessRequest, Grant, Want } from '../world/protocol';

  /** God's list of who may do what. */
  let { active }: { active: string } = $props();
  const nameOf = (object: string) => (session.version, session.store.object(object)?.name ?? 'a deleted object');
  const people = $derived.by(() => {
    const all = new Map<string, { uid: string; name: string; here: boolean; grant: Grant }>();
    for (const member of session.members) all.set(member.uid, { ...member, here: false });
    for (const player of session.players) if (!player.god) all.set(player.uid, { uid: player.uid, name: player.name, here: true, grant: all.get(player.uid)?.grant ?? {} });
    return [...all.values()];
  });
  const WORDS: Record<Exclude<Want, 'object'>, string> = { edit: 'edit world', export: 'export', geometry: 'set geometry' };
  const asks = ({ want, object }: AccessRequest) => want === 'object' ? `edit ${nameOf(object!)}` : { edit: 'edit the world', export: 'export the world', geometry: 'set the geometry' }[want];
</script>

<h2>permission</h2>
{#if session.requests.length}
  <h3>requests</h3>
  <ul>
    {#each session.requests as request (`${request.uid} ${request.want} ${request.object}`)}
      <li><strong>{request.name}</strong> wants to {asks(request)}
        <div class="row"><Control onclick={() => session.grant(request.uid, request.want, true, request.object)}>allow</Control><Control onclick={() => session.grant(request.uid, request.want, false, request.object)}>refuse</Control></div></li>
    {/each}
  </ul>
{/if}
<h3>people</h3>
<ul>
  {#each people as person (person.uid)}
    <li><strong>{person.name}</strong> <span class="muted">{person.uid}{person.here ? '' : ' · away'}</span>
      <div class="row">
        {#each ['edit', 'export', 'geometry'] as const as want (want)}
          <Control onclick={() => session.grant(person.uid, want, !person.grant[want])} aria-pressed={!!person.grant[want]}>{WORDS[want]}{person.grant[want] ? ' ✓' : ''}</Control>
        {/each}
        {#if active !== ROOT && !person.grant.objects?.includes(active)}<Control onclick={() => session.grant(person.uid, 'object', true, active)}>edit {nameOf(active)}</Control>{/if}
        {#each person.grant.objects ?? [] as object (object)}<Control onclick={() => session.grant(person.uid, 'object', false, object)} aria-pressed={true}>edit {nameOf(object)} ✓</Control>{/each}
      </div></li>
  {/each}
</ul>
{#if !people.length}<p class="muted">nobody else is here yet. share your world's link from setting.</p>{/if}
<p class="muted">anyone here receives the world's drawing to see it, so export only decides who gets the button.</p>

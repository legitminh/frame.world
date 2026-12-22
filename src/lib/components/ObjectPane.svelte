<script lang="ts">
  import { Button, Icon, LineTextBox, TextBox } from '@legitminh/keyflow';
  import { ROOT, type ObjectRecord, type WorldEditor } from 'visual.editor';
  import Control from '../sketch/Control.svelte';
  import { session } from '../world/session.svelte';

  /** Add an object, the tree of objects, and what is known about the open one. */
  let { editor, tick, open, add }: { editor: WorldEditor; tick: number; open: (id: string) => void; add: () => void } = $props();
  const read = <T,>(..._: [...unknown[], T]): T => _[_.length - 1] as T;
  const active = $derived(read(tick, session.version, session.store.object(editor.active)!));
  const inside = $derived(read(tick, session.version, session.store.objectsOf(editor.active)));
  /** What is in it can be changed; where it is belongs to the object around it. */
  const editable = $derived(read(tick, session.version, session.role, session.may(active.id))), placeable = $derived(active.parent !== null && read(session.version, session.role, session.may(active.parent)));
  let name = $state(''), stats = $state('');
  $effect(() => { name = active.name; stats = active.stats ?? ''; });
  const place = (patch: Partial<ObjectRecord>) => editor.patchObject(active.id, patch);
</script>

{#snippet branch(object: ObjectRecord, depth: number)}
  <li>
    <div style:padding-left={`${depth * 1.5}ch`}><Control onclick={() => open(object.id)} aria-pressed={active.id === object.id}>{object.name}{active.id === object.id ? ' ✓' : ''}</Control></div>
    {#if session.store.objectsOf(object.id).length}<ul>{#each read(session.version, session.store.objectsOf(object.id)) as child (child.id)}{@render branch(child, Math.min(depth + 1, 8))}{/each}</ul>{/if}
  </li>
{/snippet}

<div class="row">
  {#if editable}<Control onclick={add}>add object</Control>{:else if session.status === 'live'}<Control onclick={() => active.id === ROOT ? session.ask('edit') : session.ask('object', active.id)}>ask god to edit {active.id === ROOT ? 'this world' : active.name}</Control>{/if}
</div>
<ul aria-label="objects">{#key session.version}{@render branch(session.store.root, 0)}{/key}</ul>

<h3>{active.name}</h3>
{#if editable}
  <div class="row"><span>name</span><LineTextBox bind:value={name} label="object name" maxlength={60} onexit={() => { if (name.trim() && name !== active.name) place({ name: name.trim() }); else name = active.name; }} /></div>
  <TextBox bind:value={stats} label="stats" placeholder={'stats, one per line, such as hp: 10'} rows={5} maxlength={4000} onexit={() => { if (stats !== (active.stats ?? '')) place({ stats }); }} />
{:else if active.stats}<pre>{active.stats}</pre>{/if}
<p class="muted">{inside.length ? `contains ${inside.map((object) => object.name).join(', ')}` : 'contains no objects'}</p>
{#if placeable}
  <div class="row">
    <Button repeat on_close={() => place({ scale: active.scale / 1.05 })}><Icon name="minus" label="smaller" /></Button><Button repeat on_close={() => place({ scale: active.scale * 1.05 })}><Icon name="plus" label="larger" /></Button>
    <Button repeat on_close={() => place({ rotation: active.rotation - Math.PI / 36 })}>turn left</Button><Button repeat on_close={() => place({ rotation: active.rotation + Math.PI / 36 })}>turn right</Button>
    <Control onclick={() => place({ scale: 1, rotation: 0 })}>reset</Control>
  </div>
  <div class="row"><Control onclick={() => editor.shift(active.id, true)}>bring forward</Control><Control onclick={() => editor.shift(active.id, false)}>send back</Control>
    <Control onclick={() => { const { id, parent } = active; open(parent!); editor.remove(id); }}>delete</Control></div>
{/if}

<style>
  pre { margin: 0; font: inherit; white-space: pre-wrap; }
</style>

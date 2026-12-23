<script lang="ts">
  import { Button, Icon, LineTextBox, TextBox } from '@legitminh/keyflow';
  import { ROOT, type ObjectRecord, type WorldEditor } from 'visual.editor';
  import Control from '../sketch/Control.svelte';
  import WorldSettings from './WorldSettings.svelte';
  import { session } from '../world/session.svelte';

  /**
   * Settings of the selected object, or else of the open one, and the way to its parent and children, one level at a
   * time as on the canvas. The world is the outermost object.
   */
  let { editor, tick, selected, adopting = $bindable(), pick, moveInto, up, add, notify }: {
    editor: WorldEditor; tick: number; selected?: string; adopting: boolean; pick: (id: string) => void; moveInto: (parent: string) => void; up: () => void; add: () => void; notify: (text: string) => void
  } = $props();
  const read = <T,>(..._: [...unknown[], T]): T => _[_.length - 1] as T;
  const active = $derived(read(tick, session.version, session.store.object(editor.active)!)), outer = $derived(read(session.version, active.parent === null ? undefined : session.store.object(active.parent)));
  const inside = $derived(read(tick, session.version, session.store.objectsOf(editor.active)));
  const shown = $derived(read(session.version, selected ? session.store.object(selected)! : active));
  /** Editing an object includes moving and resizing it. Its order, its parent and deleting it belong to the object around it. */
  const may = (id: string) => read(session.version, session.role, session.may(id));
  const fills = $derived(may(active.id)), editable = $derived(may(shown.id));
  let name = $state(''), stats = $state('');
  $effect(() => { name = shown.name; stats = shown.stats ?? ''; });
  const layers = $derived(read(tick, session.version, session.store.layersOf(active.id).toReversed())), on = $derived(read(tick, session.version, selected ? session.store.layerFor(shown) : undefined));
  const patch = (change: Partial<ObjectRecord>) => editor.patchObject(shown.id, change);
</script>

<h3>in {active.name}</h3>
<div class="row">
  {#if selected}<Control onclick={up}>up to {active.name}</Control>{:else if outer}<Control onclick={up}>up to {outer.name}</Control>{/if}
  {#if fills}<Control onclick={add}>add object</Control>{/if}
</div>
{#if adopting}<p class="muted">choose the object to put {shown.name} in</p>{/if}
{#if inside.length}
  <ul aria-label="objects">
    {#each inside as object (object.id)}
      <li><Control disabled={adopting && object.id === selected} onclick={() => pick(object.id)} aria-label={object.name} aria-pressed={object.id === selected}>{object.name}{object.id === selected ? ' ✓' : ''}</Control></li>
    {/each}
  </ul>
{:else}<p class="muted">no objects here</p>{/if}

<h3>{shown.name}</h3>
{#if selected}
  <div class="row">
    <Control onclick={() => pick(shown.id)} disabled={adopting}>go inside</Control>
    {#if fills && outer && may(outer.id)}<Control onclick={() => moveInto(outer.id)}>move out to {outer.name}</Control>{/if}
    {#if fills && inside.length > 1}<Control onclick={() => { adopting = !adopting; }} aria-pressed={adopting}>{adopting ? 'cancel move' : 'move into'}</Control>{/if}
  </div>
{/if}
{#if editable}
  <div class="row"><span>name</span><LineTextBox bind:value={name} label={shown.id === ROOT ? 'world name' : 'object name'} maxlength={60} onexit={() => { if (name.trim() && name !== shown.name) patch({ name: name.trim() }); else name = shown.name; }} /></div>
  <TextBox bind:value={stats} label="stats" placeholder={'stats, one per line, such as hp: 10'} rows={5} maxlength={4000} onexit={() => { if (stats !== (shown.stats ?? '')) patch({ stats }); }} />
{:else}
  {#if shown.stats}<pre>{shown.stats}</pre>{/if}
  {#if session.status === 'live'}<div class="row"><Control onclick={() => shown.id === ROOT ? session.ask('edit') : session.ask('object', shown.id)}>ask god to edit {shown.id === ROOT ? 'this world' : shown.name}</Control></div>{/if}
{/if}
{#if selected && editable}
  <div class="row">
    <Button repeat on_close={() => patch({ scale: shown.scale / 1.05 })}><Icon name="minus" label="smaller" /></Button><Button repeat on_close={() => patch({ scale: shown.scale * 1.05 })}><Icon name="plus" label="larger" /></Button>
    <Control onclick={() => patch({ scale: 1 })}>reset size</Control>
  </div>
{/if}
{#if selected && fills}
  {#if layers.length > 1}
    <div class="row" role="group" aria-label="layer"><span>on layer</span>
      {#each layers as layer (layer.id)}<Control onclick={() => editor.setLayer(shown.id, layer.id)} disabled={on?.id === layer.id} aria-label={`put on ${layer.name}`} aria-pressed={on?.id === layer.id}>{layer.name}{on?.id === layer.id ? ' ✓' : ''}</Control>{/each}</div>
  {/if}
  <div class="row"><Control onclick={() => editor.shift(shown.id, true)}>bring forward</Control><Control onclick={() => editor.shift(shown.id, false)}>send back</Control>
    <Control onclick={() => editor.remove(shown.id)}>delete</Control></div>
{/if}
{#if shown.id === ROOT}<WorldSettings {editor} {notify} />{/if}

<style>
  pre { margin: 0; font: inherit; white-space: pre-wrap; }
</style>

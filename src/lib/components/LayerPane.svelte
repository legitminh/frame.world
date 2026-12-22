<script lang="ts">
  import { HorizontalSlider, LineTextBox } from '@legitminh/keyflow';
  import type { WorldEditor } from 'visual.editor';
  import Control from '../sketch/Control.svelte';
  import ToolIcon from '../sketch/ToolIcon.svelte';
  import { session } from '../world/session.svelte';

  let { editor, tick }: { editor: WorldEditor; tick: number } = $props();
  const read = <T,>(..._: [...unknown[], T]): T => _[_.length - 1] as T;
  const layers = $derived(read(tick, session.version, session.store.layersOf(editor.active).toReversed()));
  const active = $derived(read(tick, session.version, editor.layer)), editable = $derived(read(tick, session.version, session.role, session.may(editor.active)));
  const owner = $derived(read(tick, session.version, session.store.object(editor.active)?.name));
  let name = $state('');
  $effect(() => { name = active?.name ?? ''; });
</script>

<h2>layers of {owner}</h2>
{#if editable}
  <div class="row" role="toolbar" aria-label="layer tools">
    <Control onclick={() => editor.addLayer()}>add</Control>
    <Control disabled={!active || layers[0] === active} onclick={() => editor.shift(active!.id, true)}>up</Control>
    <Control disabled={!active || layers.at(-1) === active} onclick={() => editor.shift(active!.id, false)}>down</Control>
    <Control disabled={!active || layers.length < 2} onclick={() => editor.remove(active!.id)}>delete</Control>
  </div>
{/if}
<ul>
  {#each layers as layer (layer.id)}
    <li class="row" class:muted={!layer.visible}>
      {#if editable}
        <Control onclick={() => editor.patchLayer(layer.id, { visible: !layer.visible })} aria-label={`${layer.visible ? 'hide' : 'show'} ${layer.name}`}><ToolIcon name={layer.visible ? 'eye' : 'hidden'} /></Control>
        <Control onclick={() => editor.patchLayer(layer.id, { locked: !layer.locked })} aria-label={`${layer.locked ? 'unlock' : 'lock'} ${layer.name}`}><ToolIcon name={layer.locked ? 'lock' : 'unlock'} /></Control>
        <Control onclick={() => editor.selectLayer(layer.id)} aria-pressed={active?.id === layer.id}>{layer.name}{active?.id === layer.id ? ' ✓' : ''}</Control>
      {:else}<span>{layer.name}</span>{/if}
    </li>
  {/each}
</ul>
{#if editable && active}
  <h3>{active.name}</h3>
  <div class="row"><span>name</span><LineTextBox bind:value={name} label="layer name" maxlength={60} onexit={() => { if (name.trim() && name !== active.name) editor.patchLayer(active.id, { name: name.trim() }); else name = active.name; }} /></div>
  <div class="row"><span>opacity {Math.round(active.opacity * 100)}%</span><HorizontalSlider value={Math.round(active.opacity * 100)} min={0} max={100} step={5} label="layer opacity" onchange={(value: number) => editor.patchLayer(active.id, { opacity: value / 100 })} /></div>
{/if}

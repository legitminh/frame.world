<script lang="ts">
  import { Button, Icon, LineTextBox } from '@legitminh/keyflow';
  import { emptyWorld, MAX_RADIUS, ROOT, WORLD_GEOMETRIES, WORLD_EXTENSION, type WorldEditor, type WorldGeometry, type WorldRecord } from 'visual.editor';
  import Control from '../sketch/Control.svelte';
  import Overlay from './Overlay.svelte';
  import { displayName } from '../profile.svelte';
  import { session } from '../world/session.svelte';

  let { editor, notify }: { editor: WorldEditor; notify: (text: string) => void } = $props();
  const root = $derived((session.version, session.store.root));
  const NAMES: Record<WorldGeometry, [string, string]> = { plane: ['2d plane', 'endless and flat'], sphere: ['2d sphere', 'the surface of a globe'], space: ['3d space', 'walk among standing objects. only for looking around, for now'] };
  let file = $state<HTMLInputElement>(), next = $state.raw<{ records: WorldRecord[]; label: string }>(), confirming = $state(false), name = $state('');
  $effect(() => { name = root.name; });

  async function pick(input: HTMLInputElement) {
    const chosen = input.files?.[0]; input.value = '';
    if (!chosen) return;
    try {
      const { records, skipped } = session.read(await chosen.text());
      next = { records, label: `“${records[0].kind === 'object' ? records[0].name : chosen.name}” (${records.length - 1} parts${skipped ? `, ${skipped} unreadable` : ''})` }; confirming = true;
    } catch (error) { notify(error instanceof Error ? error.message : 'that file could not be read.'); }
  }
  function replace() { const chosen = next; confirming = false; next = undefined; if (chosen) void session.replace(chosen.records); }
  function save() {
    const link = document.createElement('a'), url = URL.createObjectURL(new Blob([session.exportText()], { type: 'text/plain' }));
    link.href = url; link.download = `${root.name.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'world'}${WORLD_EXTENSION}`; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }
  const grow = (factor: number) => editor.setGeometry('sphere', Math.max(1, Math.min(MAX_RADIUS, Math.round((root.radius ?? 10) * factor * 10) / 10)));
  async function copy() { const link = `${location.origin}${location.pathname}#world/${session.code}`; try { await navigator.clipboard.writeText(link); notify('link copied.'); } catch { notify(link); } }
</script>

<h2>config</h2>
{#if session.may(ROOT)}
  <div class="row"><span>name</span><LineTextBox bind:value={name} label="world name" maxlength={60} onexit={() => { if (name.trim() && name !== root.name) editor.patchObject(ROOT, { name: name.trim() }); else name = root.name; }} /></div>
{:else}<p>{root.name}</p>{/if}
{#if session.serverSet}<div class="row"><span class="muted">code {session.code}</span><Control onclick={copy}>copy link</Control></div>
{:else}<p class="muted">this site has no world server, so only you can be here. export your world to keep it.</p>{/if}
{#if session.role.god && session.status === 'live'}
  <div class="row"><Control onclick={() => session.setPublic(!session.isPublic)} aria-pressed={session.isPublic}>listed publicly{session.isPublic ? ' ✓' : ''}</Control></div>
{/if}

<h3>file</h3>
<div class="row"><Control onclick={() => file?.click()}>load new world</Control><Control onclick={() => { next = { records: emptyWorld(`${displayName()}'s world`.slice(0, 60)), label: 'an empty world' }; confirming = true; }}>start empty</Control></div>
<input bind:this={file} type="file" accept={`${WORLD_EXTENSION},text/plain`} hidden onchange={(event) => pick(event.currentTarget)} />
{#if session.mayExport}<div class="row"><Control onclick={save}>export this world</Control></div>
{:else if session.status === 'live'}<div class="row"><Control onclick={() => session.ask('export')}>ask god to export</Control></div>{/if}

<h3>geometry</h3>
<ul>
  {#each WORLD_GEOMETRIES as geometry (geometry)}
    <li><Control disabled={!session.mayShape} onclick={() => editor.setGeometry(geometry)} aria-pressed={root.geometry === geometry}>{NAMES[geometry][0]}{root.geometry === geometry ? ' ✓' : ''}</Control> <span class="muted">{NAMES[geometry][1]}</span></li>
  {/each}
</ul>
{#if root.geometry === 'sphere'}
  <div class="row"><span>radius {root.radius}</span>
    {#if session.mayShape}<Button repeat on_close={() => grow(1 / 1.1)}><Icon name="minus" label="smaller sphere" /></Button><Button repeat on_close={() => grow(1.1)}><Icon name="plus" label="larger sphere" /></Button><Control onclick={() => editor.setGeometry('sphere', 10)}>reset</Control>{/if}</div>
{/if}
{#if !session.mayShape && session.status === 'live'}<div class="row"><Control onclick={() => session.ask('geometry')}>ask god to set geometry</Control></div>{/if}

{#if session.may(ROOT)}
  <h3>background</h3>
  <div class="row">
    <Control onclick={() => editor.patchObject(ROOT, { background: undefined })} aria-pressed={!root.background}>theme{!root.background ? ' ✓' : ''}</Control>
    <Control disabled={editor.tools.color === 'currentColor'} onclick={() => editor.patchObject(ROOT, { background: editor.tools.color })} aria-pressed={!!root.background}>brush color{root.background ? ' ✓' : ''}</Control>
  </div>
{/if}

<Overlay bind:open={confirming} label="replace your world" detached>
  <p>replace your world with {next?.label}? you have one world at a time, so everything in your current one is lost unless you exported it.</p>
  <div class="row"><Control keys="esc" onclick={() => { confirming = false; }}>cancel</Control>{#if session.own}<Control onclick={save}>export mine first</Control>{/if}<Control onclick={replace}>replace</Control></div>
</Overlay>

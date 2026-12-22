<script lang="ts">
  import { onMount } from 'svelte';
  import { Document, Keyflow } from '@legitminh/keyflow';
  import Home from '../lib/components/Home.svelte';
  import Overlay from '../lib/components/Overlay.svelte';
  import Settings from '../lib/components/Settings.svelte';
  import WorldScreen from '../lib/components/WorldScreen.svelte';
  import { initAccount, takeRejoin } from '../lib/account.svelte';
  import { KEYFLOW_OPTIONS } from '../lib/preferences';
  import { identify } from '../lib/profile.svelte';
  import { session } from '../lib/world/session.svelte';

  /** `#home`, `#world` (your own) or `#world/CODE`. Settings open over either. */
  let hash = $state(location.hash), settings = $state(false);
  const inWorld = $derived(/^#world(\/|$)/.test(hash));
  function go(next: string) { if (location.hash !== next) location.hash = next; hash = next; }
  function visit(code?: string) { go(code ? `#world/${code}` : '#world'); }

  let entered = '', ready = false;
  /** Follow the address: enter the world it names, or leave. */
  function follow(again = false) {
    if (!ready) return;
    const next = inWorld ? hash : '';
    if (next === entered && !again) return;
    entered = next;
    if (next) void session.enter(next.split('/')[1]?.toLowerCase()); else session.leave();
  }
  $effect(() => { void hash; follow(); });
  onMount(() => {
    const changed = () => { hash = location.hash; };
    addEventListener('hashchange', changed);
    const rejoin = takeRejoin();
    if (rejoin) go(rejoin);
    let known = '';
    // Signing in or out changes who this is, so the world is entered again as them.
    void initAccount(() => void identify().then((uid) => { if (known && uid !== known) follow(true); else if (session.inWorld) session.rename(); known = uid; }))
      .then(() => identify()).then((uid) => { known = uid; ready = true; follow(); });
    // Only a world that exists nowhere else is worth a warning.
    const unload = (event: BeforeUnloadEvent) => { if (session.status === 'offline' && session.version > 2) event.preventDefault(); };
    addEventListener('beforeunload', unload);
    return () => { removeEventListener('hashchange', changed); removeEventListener('beforeunload', unload); };
  });
</script>

<Keyflow options={KEYFLOW_OPTIONS}>
  <Document scrollKeys={inWorld ? false : { down: '1', up: '2' }}>
    <main aria-label="frame.world">
      {#if inWorld}<WorldScreen exit={() => go('#home')} settings={() => { settings = true; }} {visit} />
      {:else}<Home world={() => visit()} settings={() => { settings = true; }} />{/if}
    </main>
  </Document>
  <Overlay bind:open={settings} label="settings" wide><Settings back={() => { settings = false; }} renamed={() => session.rename()} /></Overlay>
</Keyflow>

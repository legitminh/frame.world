<script lang="ts">
  /** The world view: the toolbar, the canvas, movement and the panes. */
  import { onMount, tick as rendered, untrack } from 'svelte';
  import { ExitButton, HoldLayer, Icon, state_theme, StaticButton } from '@legitminh/keyflow';
  import { betweenPoses, DRAWING_TOOLS, fromPointerEvents, INK, InputController, ROOT, tipLevels, WorldEditor, WorldRenderer, WorldView, type Pose, type WorldTool } from 'visual.editor';
  import Control from '../sketch/Control.svelte';
  import SlotIcon from '../sketch/SlotIcon.svelte';
  import ToolIcon from '../sketch/ToolIcon.svelte';
  import { EyedropperIcon, SidePane, ToolPane, TransformTools, type ToolPaneController } from 'visual.editor/keyflow';
  import Chat from './Chat.svelte';
  import ChatLine from './ChatLine.svelte';
  import DragArrows from './DragArrows.svelte';
  import LayerPane from './LayerPane.svelte';
  import Movement from './Movement.svelte';
  import PermissionPane from './PermissionPane.svelte';
  import SelectionMarks from './SelectionMarks.svelte';
  import SettingPane from './SettingPane.svelte';
  import ToolSettings from './ToolSettings.svelte';
  import VisitPane from './VisitPane.svelte';
  import { controls, fromTouchpad } from '../controls.svelte';
  import { hue } from '../profile.svelte';
  import { colorOf, equip, hasSettings, isPaint, kit, saveKit, setColor, used, type Paint } from '../tools.svelte';
  import type { Point } from '../world/drags';
  import { session } from '../world/session.svelte';
  import { Transformer, type Grip } from '../world/transformer.svelte';

  type Pane = 'visit' | 'setting' | 'layers' | 'permission';
  let { exit, visit }: { exit: () => void; visit: (code?: string) => void } = $props();

  const view = new WorldView(), editor = new WorldEditor(session.store, view);
  editor.may = (object) => session.may(object);
  editor.onops = (ops) => session.edit(ops);
  editor.setTools({ tool: 'select', snap: kit.snap }); equip(editor, 'brush');
  let canvas = $state<HTMLCanvasElement>(), stage = $state<HTMLDivElement>(), renderer = $state.raw<WorldRenderer>();
  /** Counts changes of tools, history and the open object. */
  let tick = $state(0), pane = $state<Pane>(), chatting = $state(false), viewing = $state(false), hover = $state<string>(), grid = $state(true), notice = $state(''), ink = $state('#333');
  const read = <T,>(...args: [...unknown[], T]): T => args[args.length - 1] as T;
  const tools = $derived(read(tick, editor.tools)), active = $derived(read(tick, editor.active)), activeName = $derived(read(tick, session.version, session.store.object(editor.active)?.name ?? ''));
  const editable = $derived(read(tick, session.version, session.role, session.status, session.may(editor.active)));
  const geometry = $derived(read(session.version, session.store.root.geometry));
  const canUndo = $derived(read(tick, editor.canUndo)), canRedo = $derived(read(tick, editor.canRedo));
  const held = $derived(tools.tool), drawing = $derived(tools.tool !== 'select');

  let noticeTimer: ReturnType<typeof setTimeout> | undefined;
  function notify(text: string) { notice = text; clearTimeout(noticeTimer); if (text) noticeTimer = setTimeout(() => { notice = ''; }, 5000); }

  // ---------------------------------------------------------------- camera
  let framed: { x: number; y: number; width: number; height: number } | undefined;
  /** Fit the canvas to its place. When the toolbar or a pane changed that place, the drawing stays where it was on the screen. */
  function measure() {
    if (!stage || !renderer) return;
    const at = stage.getBoundingClientRect(), next = { x: at.x + at.width / 2, y: at.y + at.height / 2, width: innerWidth, height: innerHeight };
    renderer.resize(at.width, at.height);
    if (framed && framed.width === next.width && framed.height === next.height && geometry !== 'space') view.pan(framed.x - next.x, framed.y - next.y);
    framed = next; renderer.request();
  }
  let flight = 0;
  /** The camera to go back to on closing each open object. */
  let returns: { from: string; pose: Pose }[] = [];
  function fly(to: Pose) {
    cancelAnimationFrame(flight);
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) { view.pose = to; renderer?.request(); return; }
    const from = view.pose, start = performance.now();
    const step = (now: number) => { const t = Math.min(1, (now - start) / 420); view.pose = t < 1 ? betweenPoses(from, to, t) : to; renderer?.request(); if (t < 1) flight = requestAnimationFrame(step); };
    flight = requestAnimationFrame(step);
  }
  /** Direct movement stops any flight. */
  function steer(move: () => void) { cancelAnimationFrame(flight); move(); renderer?.request(); }
  /** To the center of what is open: the world's origin, or an object's own. */
  function home() { fly(editor.centerPose(editor.active)); }

  /** Open an object as its own world, or go up to the one around it. */
  function open(id: string) {
    notify('');
    if (id === editor.active) { fly(editor.poseFor(id)); return; }
    const inside = session.store.pathOf(id).some((item) => item.id === editor.active);
    if (inside) returns.push({ from: editor.active, pose: view.pose }); else returns = [];
    editor.open(id); fly(editor.poseFor(id));
  }
  function close() { if (!editor.close()) return; 
    // Objects can change parents while one is open, so only go back to a camera that belonged here.
    const back = returns.at(-1)?.from === editor.active ? returns.pop() : undefined; fly(back?.pose ?? editor.poseFor(editor.active));
  }

  // ---------------------------------------------------------------- selection
  let chosen = $state<string>(), wantsParent = $state(false);
  /** The selected object: always one directly in the open object. */
  const selected = $derived(read(tick, session.version, chosen && session.store.object(chosen)?.parent === active ? chosen : undefined));
  const adopting = $derived(wantsParent && !!selected);
  const nameOf = (id: string) => session.store.object(id)?.name ?? '';
  function select(id?: string) { chosen = id; wantsParent = false; }
  /** The lasso and transform tools. The engine has the select tool in hand meanwhile. */
  const transformer = new Transformer(editor, { chosen: () => chosen, show: (object, from, to, done) => session.drag(object, from, to, done) });
  const mode = $derived(transformer.mode);
  /** Someone who may edit only some objects can still move and resize those. */
  const TRANSFORM_KEYS = 'hlkdwjas', movable = $derived(editable || !!session.role.objects?.length);
  function take(next: 'lasso' | 'transform') {
    const same = transformer.mode === next, picked = transformer.picked;
    choose('select');
    if (same) return;
    if (!view.editable) { notify('3d worlds can only be looked at for now.'); return; }
    if (next === 'lasso') { select(); if (editor.blocked) { explain(); return; } }
    transformer.mode = next; transformer.picked = picked;
    if (next === 'transform' && !transformer.target) notify('click an object to transform it, or lasso something first.');
  }
  /** Undo and redo end what is going on. */
  function back_in_time(redo: boolean) { input.interrupt(); transformer.cancel(); if (redo) editor.redo(); else editor.undo(); }
  /** Pick an object: it is selected, picked again it opens, and while a parent is being chosen it becomes the parent. */
  function pick(id: string) {
    if (adopting && selected) { if (id !== selected) moveInto(id); }
    else if (id === selected) { select(); open(id); }
    else { select(id); notify(''); }
  }
  function moveInto(parent: string) {
    if (!selected) return;
    const name = nameOf(selected);
    if (editor.reparent(selected, parent)) { select(); notify(`${name} is now in ${nameOf(parent)}`); } else notify(`${name} cannot go in ${nameOf(parent)}`);
  }

  // ---------------------------------------------------------------- tools
  /** Settings of the tool in hand, over the toolbar. */
  let menu = $state<ToolPaneController>(), menuOpen = $state(false);
  /** The eyedropper: which paint gets the color, and the color under the pointer while it is down. */
  let picking = $state<{ paint: Paint; back: WorldTool; color?: string }>();
  /** Choose a tool, or one of the brushes; the one in hand again opens its settings, as in Notework. */
  function choose(tool: WorldTool, brush = kit.brush) {
    input.interrupt(); viewing = false; transformer.clear(); transformer.mode = undefined;
    const other = brush !== kit.brush; kit.brush = brush;
    const current = editor.tools.tool, { back } = picking ?? {}; picking = undefined;
    // Pressing the eyedropper again puts it away.
    if (current === 'eyedropper' && tool === 'eyedropper') { editor.setTools({ tool: back ?? 'select' }); return; }
    if (tool === 'eyedropper') picking = { paint: isPaint(current) ? current : 'brush', back: current };
    else if (tool === current && !other && hasSettings(tool)) { void menu?.enter(); return; }
    equip(editor, tool); editor.setTools({ tool });
    if (editor.blocked === 'geometry') notify('3d worlds can only be looked at for now. switch to a 2d geometry in the world\'s setting to draw.');
  }
  function drop() { const back = picking?.back; picking = undefined; editor.setTools({ tool: back ?? 'select' }); }
  function toggle(next: Pane) { pane = pane === next ? undefined : next; viewing = false; }
  /** Escape goes back one step at a time. */
  const escape = $derived(viewing ? 'back to the world tools' : adopting ? 'keep the parent' : pane ? `close ${pane}` : mode ? transformer.picked.length ? 'clear the selection' : `put away ${mode}` : drawing ? `put away the ${tools.tool}` : selected ? `deselect ${nameOf(selected)}` : active !== ROOT ? `leave ${activeName}` : 'exit world');
  function back() {
    if (viewing) viewing = false;
    else if (adopting) wantsParent = false;
    else if (pane) pane = undefined;
    else if (mode) { if (transformer.picked.length) transformer.clear(); else choose('select'); }
    else if (drawing) drop();
    else if (selected) select();
    else if (active !== ROOT) close();
    else exit();
  }
  function addObject() {
    const { layer } = editor;
    if (layer && (!layer.visible || layer.locked)) { notify('the active layer is hidden or locked.'); return; }
    const id = editor.addObject(`object ${session.store.objectsOf(editor.active).length + 1}`); if (id) { select(id); notify('added in the middle of the view. drag it to move it.'); }
  }

  // ---------------------------------------------------------------- snapping
  /** Shift held gives the opposite of the current mode until it is released; tapped alone, it switches the mode. */
  let shifted = $state(false), tapped: number | undefined;
  const TAP = 300, snaps = $derived(kit.snap !== shifted);
  function hold(down: boolean) { shifted = down; const snap = kit.snap !== down; if (editor.tools.snap !== snap) editor.setTools({ snap }); }
  function switchSnap() { kit.snap = !kit.snap; hold(shifted); notify(`snapping to the grid is ${kit.snap ? 'on' : 'off'}`); }
  function shiftDown() { tapped = performance.now(); hold(true); }
  function shiftUp(cancelled: boolean) {
    const tap = !cancelled && tapped !== undefined && performance.now() - tapped < TAP; tapped = undefined;
    hold(false);
    if (tap) switchSnap();
  }

  // ---------------------------------------------------------------- pointer
  let press: { x: number; y: number; object?: string; /** Where a dragged object was, and is. */ from?: Point; to?: Point; /** What of the selection was taken hold of. */ grip?: Grip; state: 'down' | 'pan' | 'move' | 'loop' | 'grip'; lastX: number; lastY: number } | undefined, pinch: { scale: number; x: number; y: number } | undefined;
  function sample(x: number, y: number) { const color = renderer?.sample(x, y); if (color && picking) picking.color = color; }
  /** Everyone sees how far a dragged object has come. */
  function showDrag(drag: NonNullable<typeof press>, done = false) {
    const now = session.store.object(drag.object!);
    if (now && !done) drag.to = [now.x, now.y];
    session.drag(drag.object!, drag.from!, drag.to!, done);
  }
  const input = new InputController({
    strokeBegin(point) {
      cancelAnimationFrame(flight);
      const { tool } = editor.tools;
      if (transformer.mode) {
        const grip = transformer.gripAt(point.x, point.y), loop = !grip && transformer.mode === 'lasso';
        if (loop) { transformer.clear(); transformer.loop(point.x, point.y); }
        press = { x: point.x, y: point.y, lastX: point.x, lastY: point.y, grip, object: loop ? undefined : editor.objectAt(point.x, point.y)?.id, state: loop ? 'loop' : 'down' };
        return;
      }
      if (tool === 'select') { press = { x: point.x, y: point.y, lastX: point.x, lastY: point.y, object: editor.objectAt(point.x, point.y)?.id, state: 'down' }; return; }
      if (tool === 'eyedropper') { sample(point.x, point.y); return; }
      if (tool === 'fill') { press = { x: point.x, y: point.y, lastX: point.x, lastY: point.y, state: 'down' }; return; }
      if (!editor.begin(point.x, point.y, point.pressure)) explain();
      else if (isPaint(tool)) used(colorOf(tool));
    },
    strokeMove(point) {
      const { tool } = editor.tools;
      if (tool === 'eyedropper') { sample(point.x, point.y); return; }
      if (!press) { editor.move(point.x, point.y, point.pressure); return; }
      if (tool === 'fill') return;
      if (press.state === 'loop') { transformer.loop(point.x, point.y); return; }
      if (press.state === 'down' && transformer.mode && Math.hypot(point.x - press.x, point.y - press.y) > 5) {
        // Another object is dragged at once, without choosing it first.
        if (!press.grip && press.object && session.may(press.object)) { transformer.clear(); select(press.object); press.grip = transformer.gripAt(press.x, press.y); }
        press.state = press.grip && transformer.begin(press.grip, press.x, press.y) ? 'grip' : 'pan';
      }
      if (press.state === 'grip') { transformer.move(point.x, point.y); return; }
      if (press.state === 'down' && Math.hypot(point.x - press.x, point.y - press.y) > 5) {
        press.state = press.object && editor.grab(press.object, press.x, press.y) ? 'move' : 'pan';
        if (press.state === 'move') { select(press.object); const { x, y } = session.store.object(press.object!)!; press.from = press.to = [x, y]; }
      }
      if (press.state === 'move') { editor.move(point.x, point.y, 1); showDrag(press); }
      else if (press.state === 'pan') { const dx = point.x - press.lastX, dy = point.y - press.lastY; steer(() => view.pan(dx, dy)); }
      press.lastX = point.x; press.lastY = point.y;
    },
    strokeEnd(point) {
      const { tool } = editor.tools, was = press; press = undefined;
      if (tool === 'eyedropper') {
        const picked = picking; picking = undefined;
        if (picked?.color) setColor(picked.paint, picked.color);
        const next = picked && isPaint(picked.back) ? picked.back : 'brush'; equip(editor, next); editor.setTools({ tool: next });
        return;
      }
      // Smoothing trails behind the pointer; the stroke still ends where it was lifted.
      if (!was) { if (tool === 'brush') editor.move(point.x, point.y, point.pressure); editor.end(); return; }
      if (tool === 'fill') { fill(was.x, was.y); return; }
      if (was.state === 'loop') { if (!transformer.close()) notify('nothing selected: the lasso takes strokes and objects of this layer that are entirely inside it.'); return; }
      if (was.state === 'grip') { transformer.end(); return; }
      if (transformer.mode) {
        // A click chooses what to transform; it never goes into an object.
        if (was.state === 'down' && transformer.mode === 'transform' && (was.object || !was.grip)) { transformer.clear(); select(was.object); if (was.object) notify(''); }
        return;
      }
      if (was.state === 'move') { editor.end(); showDrag(was, true); }
      else if (was.state === 'down') {
        // A click: on an object, on nothing to deselect, or outside the open object to leave it.
        if (was.object) pick(was.object);
        else if (selected) select();
        else if (editor.active !== ROOT && !editor.covers(editor.active, point.x, point.y)) close();
      }
    },
    strokeCancel() { const was = press; press = undefined; if (picking) picking.color = undefined; transformer.cancel(); editor.cancel(); if (was?.from) session.drag(was.object!, was.from, was.from, true); },
    pan(dx, dy) { steer(() => view.pan(dx, dy)); },
    pinch(phase, scale, x, y) {
      if (phase === 'move' && pinch) { const last = pinch; steer(() => { view.pan(x - last.x, y - last.y); view.zoomBy(scale / last.scale, x, y); }); }
      pinch = phase === 'end' ? undefined : { scale, x, y };
    }
  }, { taps: false });
  function explain() {
    const why = editor.blocked;
    notify(why === 'geometry' ? '3d worlds can only be looked at for now.' : why === 'permission' ? 'you may not draw here. ask god from setting.' : why === 'layer' ? 'the active layer is hidden or locked.' : '');
  }
  function fill(x: number, y: number) {
    if (editor.blocked) { explain(); return; }
    const result = renderer && editor.fillAt(x, y, renderer.content());
    if (result === 'filled') used(colorOf('fill'));
    else if (result === 'open') notify('that area is not closed on the screen. close its outline, or move so all of it shows.');
    else if (result === 'nothing') notify('nothing to fill there.');
  }
  let grip = $state.raw<Grip>();
  function pointer(event: PointerEvent, phase: 'down' | 'move' | 'up' | 'cancel') {
    if (!stage) return;
    if (phase === 'down') { tapped = undefined; event.preventDefault(); stage.setPointerCapture(event.pointerId); }
    input.options.penOnly = controls.penOnly && DRAWING_TOOLS.includes(editor.tools.tool); input.options.smoothing = editor.tools.tool === 'brush' ? editor.tools.brush.smoothing : 0;
    const rect = stage.getBoundingClientRect();
    for (const point of fromPointerEvents(event, rect, phase)) input.handle(point);
    if (phase === 'move' && !event.buttons) grip = transformer.mode ? transformer.gripAt(event.clientX - rect.left, event.clientY - rect.top) : undefined;
    if (phase === 'move' && !event.buttons) hover = editor.tools.tool === 'select' && mode !== 'lasso' ? editor.objectAt(event.clientX - rect.left, event.clientY - rect.top)?.id : undefined;
  }
  function wheel(event: WheelEvent) {
    event.preventDefault();
    const rect = stage!.getBoundingClientRect(), x = event.clientX - rect.left, y = event.clientY - rect.top, unit = event.deltaMode === 1 ? 20 : event.deltaMode === 2 ? view.height : 1;
    // With shift, browsers turn a wheel sideways; here shift only means snapping.
    const sideways = event.shiftKey && !event.deltaY && !fromTouchpad(event), dx = sideways ? 0 : event.deltaX * unit, dy = (sideways ? event.deltaX : event.deltaY) * unit;
    // Browsers report a pinch as a wheel with Control held.
    if (event.ctrlKey || event.metaKey) steer(() => view.zoomBy(Math.exp(-dy / 100), x, y));
    else if (fromTouchpad(event)) steer(() => view.pan(-dx, -dy));
    else steer(() => view.zoomBy(Math.exp(-Math.max(-240, Math.min(240, dy)) / 500), x, y));
  }

  // ---------------------------------------------------------------- lifetime
  onMount(() => {
    renderer = new WorldRenderer(canvas!, editor);
    const off = editor.on((change) => { if (change !== 'live' && change !== 'content') tick++; if (change === 'active') transformer.clear(); if (change === 'active' && editor.tools.tool !== 'select' && !session.may(editor.active)) editor.setTools({ tool: 'select' }); });
    const sizes = new ResizeObserver(measure);
    sizes.observe(stage!);
    stage!.addEventListener('wheel', wheel, { passive: false });
    session.onreplaced = () => { returns = []; editor.open(ROOT); editor.clearHistory(); const { root } = session.store; view.setGeometry(root.geometry ?? 'plane', root.radius); view.home(); renderer?.request(); };
    session.onreplaced();
    // Tell others where this person is, when it changes.
    let told = '';
    const tell = setInterval(() => { if (session.players.length < 2 || session.status !== 'live') { told = ''; return; } const { x, y } = view.pose, key = `${x},${y},${session.players.length}`; if (key !== told) { told = key; session.place(x, y); } }, 100);
    if (import.meta.env.DEV) Object.assign(window, { frame: { session, editor, view, renderer, tipLevels } });
    return () => { clearInterval(tell); clearTimeout(noticeTimer); cancelAnimationFrame(flight); transformer.finish(); sizes.disconnect(); stage?.removeEventListener('wheel', wheel); off(); editor.cancel(); session.onreplaced = undefined; renderer?.destroy(); };
  });
  $effect(() => { void state_theme.theme_id; const target = renderer; void rendered().then(() => requestAnimationFrame(() => { const style = getComputedStyle(canvas ?? document.body); ink = style.color; target?.setOptions({ page: style.backgroundColor, ink: style.color }); })); });
  $effect(() => { renderer?.setOptions({ hover, selected, grid, outlines: pane === 'setting' }); });
  $effect(() => { renderer?.setOptions({ peers: session.players.filter((player) => player.conn !== session.conn && session.places[player.conn]).map((player) => ({ id: player.conn, name: player.god ? `${player.name} (god)` : player.name, ...session.places[player.conn], color: `hsl(${hue(player.uid)} 65% 48%)` })) }); });
  // A camera placed for one geometry means little in another.
  let shaped = session.store.root.geometry;
  $effect(() => { const next = geometry; if (next === shaped) return; shaped = next; untrack(() => { cancelAnimationFrame(flight); returns = []; view.setGeometry(next ?? 'plane', session.store.root.radius); view.home(); renderer?.request(); }); });
  $effect(() => { const tool = held; void JSON.stringify(kit); untrack(() => equip(editor, tool)); saveKit(); });
  // The kit can also be replaced as a whole, when a player's data is.
  $effect(() => { void kit.snap; untrack(() => hold(shifted)); });
  $effect(() => { if (pane === 'permission' && !session.role.god) pane = undefined; });
  $effect(() => { if (!editable && tools.tool !== 'select') { void menu?.exit(); picking = undefined; editor.setTools({ tool: 'select' }); } });
  $effect(() => { if (mode && (geometry === 'space' || !(mode === 'lasso' ? editable : movable))) untrack(() => { transformer.clear(); transformer.mode = undefined; }); });
  $effect(() => { if (session.pinged) notify(`${session.pinged.name} pinged you: ${session.pinged.text}`); });
  const cursor = $derived(mode && grip ? grip === 'inside' ? 'move' : grip === 'pivot' ? 'grab' : grip[0] && grip[1] ? grip[0] === grip[1] ? 'nwse-resize' : 'nesw-resize' : grip[0] ? 'ew-resize' : 'ns-resize' : tools.tool !== 'select' || mode === 'lasso' ? 'crosshair' : hover ? 'pointer' : 'grab');
</script>

{#snippet tool(rank: number, name: WorldTool, label: string = name)}
  <Control priority={rank} glide onclick={() => choose(name)} aria-pressed={tools.tool === name} aria-label={label} title={hasSettings(name) ? `${label} · choose again for settings` : `${label} · touch the world, then lift to take that color`}>
    {#if name === 'eyedropper'}<EyedropperIcon color={picking?.color} />
    {:else}<ToolIcon name={name === 'shape' ? kit.shape : name as 'line'} />{/if}</Control>
{/snippet}
{#snippet brushes(rank: number)}
  {#each kit.brushes as { slot }, index (index)}
    <Control priority={rank + index} glide onclick={() => choose('brush', index)} aria-pressed={tools.tool === 'brush' && kit.brush === index} aria-label={`brush ${index + 1}`} title={`brush ${index + 1} · choose again for settings`}><SlotIcon color={kit.palette[slot] === INK ? ink : kit.palette[slot]} /></Control>
  {/each}
{/snippet}
{#snippet mover(name: 'lasso' | 'transform', rank: number)}
  <Control priority={rank} glide onclick={() => take(name)} aria-pressed={mode === name} aria-label={name} title={name === 'lasso' ? 'lasso · select strokes and objects of this layer' : 'transform · move, turn and resize what is selected, or this object'}><ToolIcon {name} /></Control>
{/snippet}
{#snippet snapping()}
  <Control class="quiet" keys="shift" fire="hold" onclick={switchSnap} aria-pressed={snaps} aria-label="snap to grid" title="snap to grid · tap shift to switch it, hold shift for the opposite"><Icon name={snaps ? 'magnet-filled' : 'magnet'} /></Control>
{/snippet}
{#snippet history_icons()}
  <Control bare disabled={!canUndo} onclick={() => back_in_time(false)} aria-label="undo"><ToolIcon name="undo" /></Control>
  <Control bare disabled={!canRedo} onclick={() => back_in_time(true)} aria-label="redo"><ToolIcon name="redo" /></Control>
{/snippet}
{#snippet history()}
  <!-- Keyflow takes the key, so neither the browser nor anything else on the page acts on it. -->
  <HoldLayer keys="shift" on_pressed_down={shiftDown} on_pressed_up={(event) => shiftUp(event.cancelled)} />
  <HoldLayer keys="mod">
    {#snippet children(held)}
      <section class="sheet" class:held aria-label="shortcuts" aria-hidden={!held}>
        <StaticButton keys="z" on_close={() => back_in_time(false)}>undo</StaticButton>
        <HoldLayer keys="shift"><StaticButton keys="z" on_close={() => back_in_time(true)}>redo</StaticButton></HoldLayer>
      </section>
    {/snippet}
  </HoldLayer>
{/snippet}

<!-- Another key while shift is down makes it something other than a tap. -->
<svelte:window onkeydowncapture={(event) => { if (event.key !== 'Shift') tapped = undefined; }} />
<!-- The transform tool's keys are its own while it is in hand. -->
<Movement taken={mode === 'transform' ? TRANSFORM_KEYS : ''} travel={(right, down, forward) => steer(() => view.travel(right, down, forward))} />
<div class="world">
  <div class="drawing-bar">
    <div class="drawing-tools" role="toolbar" aria-label={mode === 'transform' ? 'transform tools' : viewing ? 'view tools' : 'world tools'}>
      {#if mode === 'transform'}
        <TransformTools angle={transformer.angle} snap={snaps} stretch={transformer.stretch} snapping={snapping} onturn={(angle) => transformer.turn(angle)} onsize={(axis, up) => transformer.size(axis, up)} onreset={() => transformer.reset()} onexit={() => choose('select')}>
          {@render history_icons()}
        </TransformTools>
      {:else}
      <ExitButton label={escape} on_close={back} />
      {#if viewing}
        <Control priority={-39} onclick={home}>return to origin</Control>
        <Control priority={-38} onclick={() => fly(editor.poseFor(active))}>fit {active === ROOT ? 'world' : activeName}</Control>
        <Control priority={-37} onclick={() => steer(() => view.zoomBy(1.5))}>closer</Control>
        <Control priority={-36} onclick={() => steer(() => view.zoomBy(1 / 1.5))}>farther</Control>
        <Control priority={-33} onclick={() => { grid = !grid; }} aria-pressed={grid}>grid{grid ? ' ✓' : ''}</Control>
      {:else}
        <Control priority={-32} onclick={() => toggle('visit')} aria-pressed={pane === 'visit'} aria-label="visit another world">visit</Control>
        <Control priority={-30} onclick={() => { viewing = true; }}>view</Control>
        <Control priority={-29} onclick={() => toggle('layers')} aria-pressed={pane === 'layers'} aria-label="layers" title="layers"><Icon name="layers" /></Control>
        <Control priority={-28} onclick={() => toggle('setting')} aria-pressed={pane === 'setting'} aria-label="setting" title="setting of this world and its objects"><Icon name="settings" /></Control>
        <ChatLine priority={-27} open={chatting} toggle={() => { chatting = !chatting; }} />
        {#if session.role.god && session.status === 'live'}<Control priority={-26} onclick={() => toggle('permission')} aria-pressed={pane === 'permission'}>permission{session.requests.length ? ` (${session.requests.length})` : ''}</Control>{/if}
        {#if editable}
          <span class="gap" aria-hidden="true"></span>
          {@render brushes(-20)}{@render tool(-16, 'eraser')}{@render tool(-15, 'line')}{@render tool(-14, 'shape', `shape (${kit.shape})`)}{@render tool(-13, 'fill')}{@render tool(-12, 'eyedropper')}
          {@render mover('lasso', -11)}{@render mover('transform', -10)}
          {#if transformer.picked.length}<Control priority={-9} onclick={() => transformer.remove()} aria-label="clear selected" title="delete what is selected">clear</Control>{/if}
          {@render snapping()}
          {@render history_icons()}
        {:else if movable}{@render mover('transform', -10)}{@render snapping()}{@render history_icons()}{/if}
      {/if}
      {/if}
    </div>
    <!-- Covers the toolbar, so the drawing does not move when it opens. Drawing goes on underneath. -->
    <ToolPane label={`${tools.tool} settings`} persistent bind:this={menu} bind:open={menuOpen}>
      {#snippet children()}<ToolSettings tool={tools.tool} {ink} />{@render history()}{/snippet}
    </ToolPane>
  </div>

  <!-- Everything the pointer does here has a tool, a key or a button in the setting pane. -->
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="stage">
    {#if pane === 'setting'}<SidePane class="pane left" label="setting" onback={() => { pane = undefined; }}><SettingPane {editor} {tick} {selected} bind:adopting={() => adopting, (on) => { wantsParent = on; }} {pick} {moveInto} up={() => { if (selected) select(); else close(); }} add={addObject} {notify} /></SidePane>{/if}
    <div class="view">
      <div class="surface" bind:this={stage} style:cursor onpointerdown={(event) => pointer(event, 'down')} onpointermove={(event) => pointer(event, 'move')} onpointerup={(event) => pointer(event, 'up')} onpointercancel={(event) => pointer(event, 'cancel')}
        onpointerleave={() => { hover = undefined; }} oncontextmenu={(event) => event.preventDefault()}><canvas bind:this={canvas} aria-label={`${geometry} world`}></canvas></div>
      <SelectionMarks {transformer} />
      <DragArrows {editor} />
      <div class="status" aria-live="polite">
        {#if session.status === 'connecting'}<span>{session.error || 'connecting…'}</span>{:else if session.error}<span class="notice">{session.error}</span>{/if}
        {#if active !== ROOT}<span>inside {activeName}</span>{/if}
        {#if adopting && selected}<span>choose the object to put {nameOf(selected)} in</span>{:else if selected && !mode}<span>{nameOf(selected)} selected. click it again to go inside</span>{/if}
        {#if transformer.done}<span>{transformer.done}</span>{/if}
        {#if notice}<span>{notice}</span>{/if}
      </div>
      <Chat bind:open={chatting} />
      {#if session.status === 'closed'}
        <div class="closed"><p>{session.error}</p><div class="row"><Control onclick={() => visit()}>go to my world</Control></div></div>
      {/if}
      {@render history()}
    </div>
    {#if pane && pane !== 'setting'}
      <SidePane class="pane right" label={pane} onback={() => { pane = undefined; }}>
        {#if pane === 'visit'}<VisitPane {visit} />{:else if pane === 'layers'}<LayerPane {editor} {tick} />{:else}<PermissionPane active={selected ?? active} />{/if}
      </SidePane>
    {/if}
  </div>
</div>

<style>
  .surface { position: absolute; inset: 0; touch-action: none; }
  canvas { background: var(--background); color: var(--primary); }
  .gap { width: 1ch; }
  .status { position: absolute; z-index: 5; top: 8px; left: 50%; transform: translateX(-50%); display: flex; flex-direction: column; align-items: center; gap: 4px; max-width: 80%; pointer-events: none; font-size: var(--tool-font-size); line-height: 1.4; text-align: center; }
  .status span { padding: 2px 12px; border-radius: 10px; background: color-mix(in srgb, var(--background) 88%, transparent); }
  .closed { position: absolute; inset: 0; z-index: 2; display: grid; place-content: center; justify-items: center; background: color-mix(in srgb, var(--background) 85%, transparent); }
  .sheet { position: fixed; z-index: 20; bottom: 40px; right: 10px; display: flex; flex-direction: column; padding: 8px 14px; border: 1px solid var(--tertiary); border-radius: 10px; background: var(--background); visibility: hidden; }
  .sheet.held { visibility: visible; }
</style>

/** Movement keys and pointer preferences, which the player can change on the home screen. */
import { onPlayerDataReplaced } from './storage';

export const MOVES = ['up', 'left', 'down', 'right', 'forward', 'backward'] as const;
export type Move = (typeof MOVES)[number];
/** Auto tells a mouse wheel (zoom) from two fingers on a touchpad (move) by how they scroll. */
export type ScrollInput = 'auto' | 'mouse' | 'touchpad';
interface Controls { keys: Record<Move, string>; scroll: ScrollInput; penOnly: boolean }

const KEY = 'frame.world:controls';
const defaults = (): Controls => ({ keys: { up: 'w', left: 'a', down: 's', right: 'd', forward: 'q', backward: 'e' }, scroll: 'auto', penOnly: false });
const usable = (key: unknown): key is string => typeof key === 'string' && /^([^\s]|arrow(up|down|left|right))$/.test(key);

function load(): Controls {
  const base = defaults();
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Controls> | null;
    for (const move of MOVES) if (usable(saved?.keys?.[move])) base.keys[move] = saved.keys[move];
    if (saved?.scroll === 'mouse' || saved?.scroll === 'touchpad') base.scroll = saved.scroll;
    base.penOnly = saved?.penOnly === true;
  } catch { /* defaults */ }
  return base;
}
export const controls = $state(load());
onPlayerDataReplaced(() => Object.assign(controls, load()));
export function saveControls() { try { localStorage.setItem(KEY, JSON.stringify(controls)); } catch { /* lasts this visit */ } }
/** Give a move a key. A move that had that key takes the old one, so none is left without. */
export function bindMove(move: Move, key: string) {
  key = key.toLowerCase();
  if (!usable(key)) return false;
  const other = MOVES.find((item) => item !== move && controls.keys[item] === key);
  if (other) controls.keys[other] = controls.keys[move];
  controls.keys[move] = key; saveControls();
  return true;
}
export function resetMoves() { controls.keys = defaults().keys; saveControls(); }

let padUntil = 0;
/** Whether a wheel event comes from a touchpad: fine or sideways steps, remembered while the gesture lasts. */
export function fromTouchpad(event: WheelEvent) {
  if (controls.scroll !== 'auto') return controls.scroll === 'touchpad';
  const { wheelDeltaY = 0 } = event as WheelEvent & { wheelDeltaY?: number };
  const pad = event.deltaMode === 0 && (event.deltaX !== 0 && !event.shiftKey || (wheelDeltaY !== 0 && Math.abs(wheelDeltaY) % 120 !== 0) || (Math.abs(event.deltaY) < 30 && Number.isInteger(event.deltaY)));
  if (pad) padUntil = event.timeStamp + 250;
  return pad || event.timeStamp < padUntil;
}

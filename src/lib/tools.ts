/** The drawing tools' settings, kept with the player's other preferences. */
import { INK, SHAPE_KINDS, type WorldToolState } from 'visual.editor';

const KEY = 'frame.world:tools';
const between = (value: unknown, min: number, max: number, fallback: number) => typeof value === 'number' && value >= min && value <= max ? value : fallback;
export function loadTools(): Partial<WorldToolState> {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<WorldToolState> | null;
    if (!saved) return {};
    return { color: saved.color === INK || /^#[0-9a-f]{6}$/i.test(saved.color ?? '') ? saved.color : INK, size: between(saved.size, 1, 120, 6), opacity: between(saved.opacity, 0.05, 1, 1), eraserSize: between(saved.eraserSize, 4, 200, 24),
      shape: SHAPE_KINDS.find((shape) => shape === saved.shape) ?? 'rectangle', filled: saved.filled === true, pressure: saved.pressure !== false };
  } catch { return {}; }
}
export function saveTools({ tool: _tool, ...rest }: WorldToolState) { try { localStorage.setItem(KEY, JSON.stringify(rest)); } catch { /* lasts this visit */ } }

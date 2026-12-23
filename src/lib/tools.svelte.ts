/**
 * Every tool's settings, kept with the player's other preferences. As in Notework, each tool has its own size and
 * opacity and draws in one slot of a shared palette, so changing a slot's color changes every tool on it.
 */
import { INK, SHAPE_KINDS, type ShapeKind, type WorldEditor, type WorldTool } from 'visual.editor';
import { onPlayerDataReplaced } from './storage';

export const PAINTS = ['brush', 'highlighter', 'line', 'shape', 'fill'] as const;
export type Paint = (typeof PAINTS)[number];
export const isPaint = (tool: WorldTool): tool is Paint => (PAINTS as readonly string[]).includes(tool);
/** Tools whose settings open when they are chosen again. */
export const hasSettings = (tool: WorldTool) => isPaint(tool) || tool === 'eraser';

interface PaintSettings { size: number; opacity: number; slot: number }
interface Kit { palette: string[]; recent: string[]; paints: Record<Paint, PaintSettings>; eraserSize: number; shape: ShapeKind; filled: boolean; pressure: boolean; snap: boolean }

const KEY = 'frame.world:kit', SLOTS = 8, RECENT = 9;
const defaults = (): Kit => ({
  palette: [INK, '#c92a2a', '#e8590c', '#f08c00', '#2f9e44', '#1971c2', '#6741d9', '#ffffff'], recent: [],
  paints: { brush: { size: 6, opacity: 1, slot: 0 }, highlighter: { size: 24, opacity: .4, slot: 3 }, line: { size: 6, opacity: 1, slot: 0 }, shape: { size: 6, opacity: 1, slot: 0 }, fill: { size: 6, opacity: 1, slot: 5 } },
  eraserSize: 24, shape: 'rectangle', filled: false, pressure: true, snap: true
});
const between = (value: unknown, min: number, max: number, fallback: number) => typeof value === 'number' && value >= min && value <= max ? value : fallback;
const isColor = (value: unknown): value is string => value === INK || typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);

function load(): Kit {
  const kit = defaults();
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Kit> | null;
    if (!saved) return kit;
    kit.palette = kit.palette.map((color, index) => isColor(saved.palette?.[index]) ? saved.palette[index] : color);
    kit.recent = Array.isArray(saved.recent) ? saved.recent.filter(isColor).slice(0, RECENT) : [];
    for (const paint of PAINTS) {
      const own = kit.paints[paint], from = saved.paints?.[paint];
      kit.paints[paint] = { size: between(from?.size, 1, 300, own.size), opacity: between(from?.opacity, .01, 1, own.opacity), slot: Math.floor(between(from?.slot, 0, SLOTS - 1, own.slot)) };
    }
    kit.eraserSize = between(saved.eraserSize, 1, 500, kit.eraserSize);
    kit.shape = SHAPE_KINDS.find((shape) => shape === saved.shape) ?? kit.shape;
    kit.filled = saved.filled === true; kit.pressure = saved.pressure !== false; kit.snap = saved.snap !== false;
  } catch { /* defaults */ }
  return kit;
}
export const kit = $state(load());
onPlayerDataReplaced(() => Object.assign(kit, load()));
export function saveKit() { try { localStorage.setItem(KEY, JSON.stringify(kit)); } catch { /* lasts this visit */ } }

export const colorOf = (paint: Paint) => kit.palette[kit.paints[paint].slot];
export function setColor(paint: Paint, color: string) { kit.palette[kit.paints[paint].slot] = color; }
/** Remember a color that was drawn with, newest first. */
export function used(color: string) { if (color !== INK && kit.recent[0] !== color) kit.recent = [color, ...kit.recent.filter((item) => item !== color)].slice(0, RECENT); }
/** Give the engine the settings of the tool in hand. */
export function equip(editor: WorldEditor, tool: WorldTool) {
  const { eraserSize, shape, filled, pressure } = kit;
  editor.setTools({ eraserSize, shape, filled, pressure, ...(isPaint(tool) ? { color: colorOf(tool), size: kit.paints[tool].size, opacity: kit.paints[tool].opacity } : {}) });
}

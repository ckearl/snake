// Saved setups: a list of { name, settings } per kind ('game' or 'stream'),
// kept in localStorage, and shared as JSON files.
import { loadCommandConfig, cleanLimit } from './commands.js';

const FORMAT = 'preset';
const VERSION = 1;
const KIND_NAMES = { game: 'game', stream: 'stream' };
const IMPORT_HERE = { game: 'on the settings screen', stream: 'in the stream panel' };

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

// A saved list, or [] if it's missing or mangled.
export function loadPresets(raw) {
  let list;
  try { list = JSON.parse(raw); } catch { return []; }
  if (!Array.isArray(list)) return [];
  return list.filter((p) => isObj(p) && typeof p.name === 'string' && p.name.trim() && isObj(p.settings))
    .map((p) => ({ name: p.name, settings: p.settings }));
}

// `name`, trimmed, with " (2)", " (3)"... added if the list already has it.
export function uniqueName(list, name, except = null) {
  const base = String(name).trim();
  const taken = new Set(list.filter((p) => p.name !== except).map((p) => p.name));
  if (!taken.has(base)) return base;
  let n = 2;
  while (taken.has(`${base} (${n})`)) n++;
  return `${base} (${n})`;
}

export function addPreset(list, name, settings) {
  if (!String(name ?? '').trim()) throw new Error('Name required');
  return [...list, { name: uniqueName(list, name), settings }];
}

export function renamePreset(list, from, to) {
  if (!String(to ?? '').trim()) throw new Error('Name required');
  const name = uniqueName(list, to, from);
  return list.map((p) => (p.name === from ? { ...p, name } : p));
}

export function replacePreset(list, name, settings) {
  return list.map((p) => (p.name === name ? { name, settings } : p));
}

export function removePreset(list, name) {
  return list.filter((p) => p.name !== name);
}

// Same JSON whatever order the keys were written in.
function stable(v) {
  if (Array.isArray(v)) return `[${v.map(stable).join(',')}]`;
  if (isObj(v)) return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${stable(v[k])}`).join(',')}}`;
  return JSON.stringify(v);
}

// The name of the preset these settings are, or null ("Custom").
export function findMatch(list, settings) {
  const key = stable(settings);
  return list.find((p) => stable(p.settings) === key)?.name ?? null;
}

export function exportPreset(kind, preset) {
  return JSON.stringify({ snake: FORMAT, version: VERSION, kind, name: preset.name, settings: preset.settings }, null, 2);
}

// A pasted or dropped file, checked and cleaned for this kind of preset.
export function parsePresetJson(text, kind, clean) {
  let data;
  try { data = JSON.parse(text); } catch { return { ok: false, error: "That isn't valid JSON." }; }
  if (!isObj(data) || data.snake !== FORMAT || !KIND_NAMES[data.kind]) {
    return { ok: false, error: "That file isn't a Snake preset." };
  }
  if (data.kind !== kind) {
    return { ok: false, error: `That's a ${KIND_NAMES[data.kind]} preset. Import it ${IMPORT_HERE[data.kind]}.` };
  }
  const name = typeof data.name === 'string' && data.name.trim() ? data.name.trim() : 'Imported';
  return { ok: true, name, settings: clean(isObj(data.settings) ? data.settings : {}) };
}

// ---------- what a preset holds ----------

// Every chat command's switch and cooldown, the all-of-chat limit, and
// whether chat's fruit wear their dropper's name (off unless saved as on).
export function cleanStreamSettings(raw) {
  return {
    commands: loadCommandConfig(isObj(raw?.commands) ? raw.commands : {}, { legacy: false }),
    limit: cleanLimit(isObj(raw?.limit) ? raw.limit : {}),
    names: raw?.names === true,
  };
}

const GAME_KEYS = ['fruit', 'mode', 'count', 'speed', 'size', 'skin', 'theme'];

// Everything on the settings screen. `options` are the settings' tables (a
// value must be one of their keys), `blendModes` the modes that can go in the
// Blender, `blendId` the mode row's Blender entry.
export function cleanGameSettings(raw, { options, blendModes, blendId, defaults }) {
  const src = isObj(raw) ? raw : {};
  const out = {};
  for (const k of GAME_KEYS) {
    out[k] = typeof src[k] === 'string' && Object.hasOwn(options[k], src[k]) ? src[k] : defaults[k];
  }
  const blend = Array.isArray(src.blend) ? src.blend : [];
  out.blend = [...new Set(blend.filter((m) => blendModes.includes(m)))].sort();
  // A blend of fewer than two modes is just that mode (as on load).
  if (out.mode === blendId && out.blend.length < 2) out.mode = out.blend[0] ?? 'classic';
  return out;
}

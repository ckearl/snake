import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  loadPresets, uniqueName, addPreset, renamePreset, replacePreset, removePreset, findMatch,
  exportPreset, parsePresetJson, cleanStreamSettings, cleanGameSettings,
} from '../src/presets.js';
import { COMMANDS, DEFAULT_LIMIT } from '../src/commands.js';

const GAME = {
  options: {
    fruit: { apple: 1, '?': 1 },
    mode: { classic: 1, box: 1, key: 1, blend: 1 },
    count: { one: 1, three: 1 },
    speed: { slow: 1, normal: 1, fast: 1 },
    size: { small: 1, medium: 1, large: 1 },
    skin: { purple: 1, '?': 1 },
    theme: { ocean: 1, desert: 1 },
  },
  blendModes: ['box', 'key', 'walls'],
  blendId: 'blend',
  defaults: { fruit: 'apple', mode: 'classic', count: 'one', speed: 'normal', size: 'medium', skin: 'purple', theme: 'ocean' },
};
const cleanGame = (raw) => cleanGameSettings(raw, GAME);

test('game settings: unknown values fall back, "?" stays, blend is tidied', () => {
  const s = cleanGame({ fruit: '?', size: 'huge', theme: 'desert', blend: ['walls', 'box', 'box', 'nope'], extra: 1 });
  assert.deepEqual(s, {
    fruit: '?', mode: 'classic', count: 'one', speed: 'normal', size: 'medium', skin: 'purple', theme: 'desert', blend: ['box', 'walls'],
  });
});

test('game settings: a blend of one mode is not a blend', () => {
  assert.equal(cleanGame({ mode: 'blend', blend: ['key'] }).mode, 'key');
  assert.equal(cleanGame({ mode: 'blend', blend: [] }).mode, 'classic');
  assert.equal(cleanGame({ mode: 'blend', blend: ['key', 'box'] }).mode, 'blend');
});

test('stream settings: unknown commands dropped, missing ones defaulted', () => {
  const s = cleanStreamSettings({ commands: { foo: { enabled: false }, wall: { enabled: false, cooldown: 5000 } }, limit: { count: 7 } });
  assert.equal(s.commands.foo, undefined);
  assert.deepEqual(s.commands.wall, { enabled: false, cooldown: 5000 });
  assert.deepEqual(s.commands.size, { enabled: true, cooldown: COMMANDS.size.cooldown });
  assert.deepEqual(s.limit, { count: 7, minutes: DEFAULT_LIMIT.minutes });
});

test('stream settings: name tags are on only when saved as on (older presets had none)', () => {
  assert.equal(cleanStreamSettings({}).names, false);
  assert.equal(cleanStreamSettings({ names: 'yes' }).names, false);
  assert.equal(cleanStreamSettings({ names: true }).names, true);
});

test('export then import round-trips', () => {
  const settings = cleanGame({ theme: 'desert' });
  const text = exportPreset('game', { name: 'Chill', settings });
  assert.deepEqual(parsePresetJson(text, 'game', cleanGame), { ok: true, name: 'Chill', settings });
});

test('import errors: bad JSON, not a preset, wrong kind', () => {
  assert.deepEqual(parsePresetJson('{oops', 'game', cleanGame), { ok: false, error: "That isn't valid JSON." });
  assert.deepEqual(parsePresetJson('{"a":1}', 'game', cleanGame), { ok: false, error: "That file isn't a Snake preset." });
  const stream = exportPreset('stream', { name: 'S', settings: cleanStreamSettings({}) });
  assert.deepEqual(parsePresetJson(stream, 'game', cleanGame), { ok: false, error: "That's a stream preset. Import it in the stream panel." });
  const game = exportPreset('game', { name: 'G', settings: cleanGame({}) });
  assert.deepEqual(parsePresetJson(game, 'stream', cleanStreamSettings), { ok: false, error: "That's a game preset. Import it on the settings screen." });
});

test('import without a name is called Imported', () => {
  const text = JSON.stringify({ snake: 'preset', version: 1, kind: 'game', settings: {} });
  assert.equal(parsePresetJson(text, 'game', cleanGame).name, 'Imported');
});

test('names: trimmed, clashes numbered, blank refused', () => {
  const list = [{ name: 'Chill', settings: {} }];
  assert.equal(uniqueName(list, '  Chill '), 'Chill (2)');
  assert.equal(uniqueName([...list, { name: 'Chill (2)', settings: {} }], 'Chill'), 'Chill (3)');
  assert.equal(uniqueName(list, 'Party'), 'Party');
  assert.throws(() => addPreset(list, '  ', {}), /Name required/);
  assert.deepEqual(addPreset(list, 'Chill', { a: 1 }).map((p) => p.name), ['Chill', 'Chill (2)']);
});

test('rename, replace, remove return new lists', () => {
  const list = [{ name: 'A', settings: { x: 1 } }, { name: 'B', settings: { x: 2 } }];
  assert.deepEqual(renamePreset(list, 'A', 'B').map((p) => p.name), ['B (2)', 'B']);
  assert.deepEqual(renamePreset(list, 'A', 'A').map((p) => p.name), ['A', 'B']);
  assert.deepEqual(replacePreset(list, 'B', { x: 9 })[1], { name: 'B', settings: { x: 9 } });
  assert.deepEqual(removePreset(list, 'A').map((p) => p.name), ['B']);
  assert.equal(list.length, 2);
});

test('findMatch ignores key order', () => {
  const list = [{ name: 'A', settings: { a: 1, b: { c: 2, d: 3 } } }];
  assert.equal(findMatch(list, { b: { d: 3, c: 2 }, a: 1 }), 'A');
  assert.equal(findMatch(list, { a: 2, b: { c: 2, d: 3 } }), null);
});

test('loadPresets tolerates garbage', () => {
  assert.deepEqual(loadPresets('garbage'), []);
  assert.deepEqual(loadPresets(null), []);
  assert.deepEqual(loadPresets('[{"name":"A","settings":{}},{"bad":1},{"name":"","settings":{}}]'), [{ name: 'A', settings: {} }]);
});

test('stream presets skip the old !fruit → !fruittype migration and old-default bumps', () => {
  const s = cleanStreamSettings({ commands: { fruit: { enabled: false }, shield: { enabled: true, cooldown: 3000 } } });
  assert.equal(s.commands.fruit.enabled, false);
  assert.equal(s.commands.fruittype.enabled, true);
  assert.equal(s.commands.shield.cooldown, 3000);
});

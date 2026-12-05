// The preset bar at the top of the settings screen and the stream panel: pick a
// saved setup, save the current one, import / export JSON, rename, delete.
import {
  loadPresets, addPreset, renamePreset, replacePreset, removePreset, findMatch, exportPreset, parsePresetJson,
} from './presets.js';

const CUSTOM = '';

function make(tag, props = {}, ...kids) {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids);
  return n;
}
const button = (text, cls = '') => make('button', { type: 'button', className: `mini-btn ${cls}`.trim(), textContent: text });

export function mountPresetBar(host, { kind, storageKey, store, getSettings, applySettings, clean }) {
  // Cleaned on load, so a preset saved before a setting existed still matches.
  let list = loadPresets(store.get(storageKey, '[]')).map((p) => ({ ...p, settings: clean(p.settings) }));
  let selected = null; // the preset last picked or saved: what ⋯ acts on
  let msgTimer = 0;

  const select = make('select', { className: 'pb-select' });
  select.setAttribute('aria-label', 'Preset');
  const saveBtn = button('Save as…');
  const importBtn = button('Import JSON', 'ghost');
  const moreBtn = button('⋯', 'ghost pb-more');
  moreBtn.setAttribute('aria-label', 'More preset actions');
  const panel = make('div', { className: 'pb-panel', hidden: true });
  const msg = make('p', { className: 'pb-msg' });
  msg.setAttribute('aria-live', 'polite');
  host.classList.add('preset-bar');
  host.replaceChildren(
    make('div', { className: 'pb-row' }, make('span', { className: 'pb-label', textContent: 'Preset' }), select, saveBtn, importBtn, moreBtn),
    panel,
    msg,
  );

  function persist() {
    store.set(storageKey, JSON.stringify(list));
  }
  function say(text, isError = false) {
    msg.textContent = text;
    msg.classList.toggle('error', isError);
    clearTimeout(msgTimer);
    if (text && !isError) msgTimer = setTimeout(() => { msg.textContent = ''; }, 3500);
  }
  function closePanel() {
    delete panel.dataset.menu;
    panel.hidden = true;
    panel.replaceChildren();
  }
  function openPanel(...kids) {
    say('');
    delete panel.dataset.menu;
    panel.replaceChildren(...kids);
    panel.hidden = false;
    panel.querySelector('input, textarea, button')?.focus();
  }

  function refresh() {
    if (selected && !list.some((p) => p.name === selected)) selected = null;
    // The picked preset wins over another that happens to hold the same settings.
    const current = getSettings();
    const sel = list.find((p) => p.name === selected);
    const match = sel && findMatch([sel], current) ? selected : findMatch(list, current);
    if (match) selected = match;
    select.replaceChildren(
      ...(match ? [] : [make('option', { value: CUSTOM, textContent: 'Custom' })]),
      ...list.map((p) => make('option', { value: p.name, textContent: p.name })),
    );
    select.value = match ?? CUSTOM;
    select.disabled = !list.length;
    moreBtn.hidden = !selected;
    moreBtn.title = selected ? `“${selected}”` : '';
  }

  // A one-line name form (Save as…, Rename).
  function nameForm(label, initial, onOk) {
    const input = make('input', { type: 'text', value: initial, placeholder: 'Preset name', maxLength: 40 });
    input.setAttribute('aria-label', label);
    const ok = button(label);
    const cancel = button('Cancel', 'ghost');
    const submit = () => {
      if (!input.value.trim()) { say('Give it a name first.', true); input.focus(); return; }
      onOk(input.value);
      closePanel();
      refresh();
    };
    ok.addEventListener('click', submit);
    cancel.addEventListener('click', closePanel);
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); submit(); }
      if (e.key === 'Escape') { e.stopPropagation(); closePanel(); }
    });
    return make('div', { className: 'pb-form' }, input, ok, cancel);
  }

  select.addEventListener('change', () => {
    const p = list.find((q) => q.name === select.value);
    if (!p) return;
    selected = p.name;
    applySettings(clean(p.settings));
    closePanel();
    refresh();
    say(`Applied “${p.name}”`);
  });

  saveBtn.addEventListener('click', () => {
    openPanel(nameForm('Save', '', (name) => {
      list = addPreset(list, name, getSettings());
      selected = list[list.length - 1].name;
      persist();
      say(`Saved “${selected}”`);
    }));
  });

  importBtn.addEventListener('click', () => {
    const file = make('input', { type: 'file', accept: '.json,application/json', hidden: true });
    const drop = make('button', { type: 'button', className: 'pb-drop', textContent: 'Drop a .json file here, or click to choose one' });
    const paste = make('textarea', { className: 'pb-paste', placeholder: 'or paste it here', rows: 4, spellcheck: false });
    paste.setAttribute('aria-label', 'Preset JSON');
    const go = button('Import');
    const cancel = button('Cancel', 'ghost');
    const take = (text) => {
      const r = parsePresetJson(text, kind, clean);
      if (!r.ok) { say(r.error, true); return; }
      list = addPreset(list, r.name, r.settings);
      persist();
      closePanel();
      refresh();
      say(`Imported “${list[list.length - 1].name}”. Pick it from the list to use it.`);
    };
    drop.addEventListener('click', () => file.click());
    file.addEventListener('change', async () => { if (file.files[0]) take(await file.files[0].text()); });
    drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
    drop.addEventListener('dragleave', () => drop.classList.remove('over'));
    drop.addEventListener('drop', async (e) => {
      e.preventDefault();
      drop.classList.remove('over');
      const f = e.dataTransfer.files[0];
      if (f) take(await f.text());
      else take(e.dataTransfer.getData('text'));
    });
    go.addEventListener('click', () => take(paste.value));
    cancel.addEventListener('click', closePanel);
    paste.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); closePanel(); } });
    openPanel(drop, file, paste, make('div', { className: 'pb-form end' }, go, cancel));
  });

  moreBtn.addEventListener('click', () => {
    if (!panel.hidden && panel.dataset.menu) { closePanel(); return; }
    const name = selected;
    if (!name) return;
    const rename = button('Rename');
    const overwrite = button('Overwrite with current');
    const exp = button('Export .json');
    const del = button('Delete', 'danger');
    rename.addEventListener('click', () => openPanel(nameForm('Rename', name, (to) => {
      const at = list.findIndex((p) => p.name === name);
      list = renamePreset(list, name, to);
      selected = list[at].name;
      persist();
      say(`Renamed to “${selected}”`);
    })));
    overwrite.addEventListener('click', () => {
      list = replacePreset(list, name, getSettings());
      persist();
      closePanel();
      refresh();
      say(`Saved current settings to “${name}”`);
    });
    exp.addEventListener('click', () => {
      const p = list.find((q) => q.name === name);
      const url = URL.createObjectURL(new Blob([exportPreset(kind, p)], { type: 'application/json' }));
      const a = make('a', { href: url, download: `${name.replace(/[\\/:*?"<>|]+/g, '-')}.snake-preset.json` });
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      closePanel();
    });
    del.addEventListener('click', () => {
      const yes = button(`Delete “${name}”`, 'danger');
      const no = button('Cancel', 'ghost');
      yes.addEventListener('click', () => {
        list = removePreset(list, name);
        if (selected === name) selected = null;
        persist();
        closePanel();
        refresh();
        say(`Deleted “${name}”`);
      });
      no.addEventListener('click', closePanel);
      openPanel(make('div', { className: 'pb-form' }, yes, no));
    });
    openPanel(make('span', { className: 'pb-for', textContent: `“${name}”:` }), rename, overwrite, exp, del);
    panel.dataset.menu = '1';
  });

  refresh();
  return { refresh };
}

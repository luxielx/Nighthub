// NIGHTDECK World creator (full page in Create), world map, travel & shops for the RPG.

const REGION_KINDS = ['city', 'town', 'village', 'castle', 'forest', 'mountains', 'wilderness', 'ruins', 'dungeon', 'coast', 'sea', 'swamp', 'desert', 'tundra', 'underground', 'sky'];
const KIND_ICON = { city: '🏙', town: '🏘', village: '🛖', castle: '🏰', forest: '🌲', mountains: '⛰', wilderness: '🌾', ruins: '🏛', dungeon: '🕳', coast: '⚓', sea: '🌊', swamp: '🐸', desert: '🏜', tundra: '❄', underground: '⛏', sky: '☁' };
const DANGER = ['Safe', 'Low', 'Medium', 'High', 'Deadly'];
const BESTIARY = {
  city: ['Cutpurse gang', 'Hired thugs', 'Corrupt watchmen'], town: ['Drunken brawlers', 'Bandit lookouts'], village: ['Feral dogs', 'Desperate raiders'], castle: ['Castle guards', 'Knight errant'],
  forest: ['Dire wolves', 'Forest bandits', 'Giant spider'], mountains: ['Mountain troll', 'Rock wyrm', 'Hill raiders'], wilderness: ['Highwaymen', 'Wild boar'], ruins: ['Restless skeletons', 'Grave robbers', 'Cultists'],
  dungeon: ['Ghoul', 'Skeleton knight', 'Shadow stalker'], coast: ['Smugglers', 'Drowned dead'], sea: ['Pirates', 'Sea serpent'], swamp: ['Bog lurker', 'Swamp hag'], desert: ['Sand raiders', 'Giant scorpion'],
  tundra: ['Frost wolves', 'Ice wraith'], underground: ['Tunnel crawler', 'Deep dwellers'], sky: ['Harpies', 'Storm elemental'],
};
const WE = { w: null, sel: null };

// ---------- layout helpers ----------
function autoLayout(w, force = false) {
  const rs = w.regions || []; const n = rs.length;
  rs.forEach((r, i) => {
    r.kind ||= guessKind(r.name, true) || guessKind(r.desc || ''); r.danger ??= Math.min(4, Math.round(i * 4 / Math.max(1, n - 1)));
    if (force || r.x == null) { const a = (i / n) * Math.PI * 2 + 0.6, rad = i === 0 ? 0 : 26 + (i % 2) * 12; r.x = Math.round(50 + Math.cos(a) * rad * (i === 0 ? 0 : 1)); r.y = Math.round(50 + Math.sin(a) * rad * 0.8 * (i === 0 ? 0 : 1)); }
    if (r.shop === undefined) r.shop = ['city', 'town', 'village', 'castle', 'coast'].includes(r.kind);
  });
  if (force || !rs.some(r => r.links?.length)) autoRoads(w);
}
function guessKind(t, strict = false) {
  t = String(t || '').toLowerCase();
  const k = /(port|harbo|dock|wharf|pier)/.test(t) ? 'coast' : /(wood|grove|forest|thicket)/.test(t) ? 'forest' : /(peak|mount|crag|cliff|pass)/.test(t) ? 'mountains' : /(crypt|tomb|catacomb|cave|depths|dungeon)/.test(t) ? 'dungeon'
    : /(ruin|temple|shrine)/.test(t) ? 'ruins' : /(swamp|marsh|bog|fen)/.test(t) ? 'swamp' : /(market|quarter|district|capital|warrens|slum|city)/.test(t) ? 'city' : REGION_KINDS.find(x => t.includes(x));
  return k || (strict ? null : 'wilderness');
}
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
function autoRoads(w) {
  const rs = w.regions || []; rs.forEach(r => { r.links = []; });
  rs.forEach(r => { [...rs].filter(o => o !== r).sort((a, b) => dist(r, a) - dist(r, b)).slice(0, 2).forEach(o => { if (!r.links.includes(o.name)) r.links.push(o.name); if (!o.links.includes(r.name)) o.links.push(r.name); }); });
}
const regionOf = (w, name) => (w?.regions || []).find(r => r.name.toLowerCase() === String(name || '').toLowerCase());
const travelDays = (a, b) => Math.max(1, Math.round(dist(a, b) / 16));

// ---------- map component ----------
function mapHtml(w, { here = null, editable = false } = {}) {
  const rs = w.regions || [];
  const lines = []; const seen = new Set();
  rs.forEach(r => (r.links || []).forEach(n => { const o = regionOf(w, n); if (!o) return; const k = [r.name, o.name].sort().join('|'); if (seen.has(k)) return; seen.add(k);
    lines.push(`<line x1="${r.x}" y1="${r.y}" x2="${o.x}" y2="${o.y}" class="road"/>`); }));
  const hereR = regionOf(w, here);
  return `<div class="wmap ${editable ? 'edit' : ''}" style="${w.map ? `background-image:url('${w.map}')` : ''}">
    <svg viewBox="0 0 100 100" preserveAspectRatio="none">${lines.join('')}</svg>
    ${rs.map((r, i) => { const reach = hereR && (hereR.links || []).some(n => n.toLowerCase() === r.name.toLowerCase());
      return `<button class="pin ${hereR === r ? 'here' : ''} ${reach ? 'reach' : ''} d${r.danger || 0}" data-pin="${i}" style="left:${r.x}%;top:${r.y}%" title="${esc(r.name)}"><i>${KIND_ICON[r.kind] || '📍'}</i><b>${esc(r.name)}</b></button>`; }).join('')}
    ${!w.map ? '<div class="wmap-empty">No map art yet</div>' : ''}</div>`;
}
function bindMapDrag(box, w, onChange) {
  box.querySelectorAll('.pin').forEach(p => {
    p.onpointerdown = (e) => { e.preventDefault(); p.setPointerCapture(e.pointerId); const rect = box.querySelector('.wmap').getBoundingClientRect(); let moved = false;
      p.onpointermove = (ev) => { moved = true; const r = w.regions[+p.dataset.pin]; r.x = Math.max(2, Math.min(98, Math.round((ev.clientX - rect.left) / rect.width * 100))); r.y = Math.max(3, Math.min(97, Math.round((ev.clientY - rect.top) / rect.height * 100))); p.style.left = r.x + '%'; p.style.top = r.y + '%'; };
      p.onpointerup = () => { p.onpointermove = null; if (moved) onChange(true); else onChange(false, +p.dataset.pin); }; };
  });
}

// ---------- full-page World editor ----------
function crType(t) {
  document.querySelectorAll('[data-ct]').forEach(b => b.classList.toggle('on', b.dataset.ct === t));
  $('#view-create .create').hidden = t !== 'char'; $('#worldEd').hidden = t !== 'world'; const se = $('#storyEd'); if (se) se.hidden = t !== 'story';
  if (t === 'world' && !WE.w) openWorldEditor(null, false);
  if (t === 'story' && typeof renderStudio === 'function' && !$('#storyEd').innerHTML) renderStudio();
}
async function openWorldEditor(id = null, go = true) {
  if (go) { show('create'); }
  document.querySelectorAll('[data-ct]').forEach(b => b.classList.toggle('on', b.dataset.ct === 'world'));
  $('#view-create .create').hidden = true; $('#worldEd').hidden = false; const se = $('#storyEd'); if (se) se.hidden = true;
  await listWorlds();
  WE.w = id ? JSON.parse(JSON.stringify(await getWorld(id))) : { name: '', tagline: '', genre: '', tone: '', lore: '', rules: { currency: 'gold', magic: '', tech: '', danger: 2, diff: 'normal' }, regions: [], factions: [], npcs: [], start: { region: '', hook: '' } };
  WE.w.rules ||= { currency: 'gold', magic: '', tech: '', danger: 2, diff: 'normal' }; WE.sel = null;
  if (WE.w.regions?.length) autoLayout(WE.w);
  renderWorldEditor();
}
openWorldBuilder = (id) => openWorldEditor(id);   // the old pop-up builder now opens the full editor

function renderWorldEditor() {
  const w = WE.w, el = $('#worldEd'), R0 = w.rules;
  const facOpts = (sel) => `<option value="">—</option>` + (w.factions || []).map(f => `<option ${f.name === sel ? 'selected' : ''}>${esc(f.name)}</option>`).join('');
  el.innerHTML = `<div class="wed-in">
    <div class="chead"><h1>${w.id ? 'Editing ' + esc(w.name) : 'New world'}</h1><div class="grow"></div>
      <select id="weLoad" class="vsel"><option value="">Open a world…</option>${WORLDS.map(x => `<option value="${x.id}" ${x.id === w.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select>
      <button class="ghost" id="weNew">＋ Blank</button>${w.id ? '<button class="ghost" id="weDel" title="Move to trash">🗑</button>' : ''}<button class="primary" id="weSave">💾 Save world</button></div>
    <div class="panel"><h2>// IDEA <small>let the AI draft everything, then make it yours</small></h2>
      <div class="chips">${Object.keys(GENRES).map(g => `<button class="chip ${w.genre === g ? 'on' : ''}" data-wg="${esc(g)}">${esc(g)}</button>`).join('')}</div>
      <textarea id="weIdea" rows="2" placeholder="e.g. A floating archipelago where storms carry magic, and I'm a disgraced sky-captain"></textarea>
      <div class="row"><button class="primary" id="weGen">✨ ${w.name && w.lore && !w.regions.length ? 'Fill in the rest' : w.regions.length ? 'Regenerate world' : 'Generate world'}</button><span class="hint" id="weSt">${w.name && w.lore ? 'Leave the idea empty to keep your name and lore and only generate what is missing. Type an idea to start over.' : ''}</span></div></div>
    <div class="wed-grid">
      <div class="panel"><h2>// BASICS</h2>
        <label class="glabel">Name<input id="we_name" value="${esc(w.name)}"></label>
        <label class="glabel">Tagline<input id="we_tagline" value="${esc(w.tagline || '')}"></label>
        <label class="glabel">Tone<input id="we_tone" value="${esc(w.tone || '')}" placeholder="grim, witty, romantic…"></label>
        <label class="glabel">Lore<textarea id="we_lore" rows="7">${esc(w.lore || '')}</textarea></label>
        <div class="row"><button class="ghost sm" id="weCover">🎨 ${w.cover ? 'Redo' : 'Make'} cover art</button></div>
        ${w.cover ? `<img class="wcover" src="${w.cover}" data-zoom>` : ''}</div>
      <div class="panel"><h2>// RULES</h2>
        <label class="glabel">Currency<input id="we_currency" value="${esc(R0.currency || 'gold')}"></label>
        <label class="glabel">Magic<textarea id="we_magic" rows="2" placeholder="none / rare and feared / everyday spells…">${esc(R0.magic || '')}</textarea></label>
        <label class="glabel">Technology<textarea id="we_tech" rows="2" placeholder="swords and sail / steam / cyberware…">${esc(R0.tech || '')}</textarea></label>
        <label class="glabel">How dangerous<select id="we_danger">${DANGER.map((d, i) => `<option value="${i}" ${+R0.danger === i ? 'selected' : ''}>${d}</option>`).join('')}</select></label>
        <label class="glabel">Default difficulty<select id="we_diff">${Object.entries(RPG_DIFF).map(([k, v]) => `<option value="${k}" ${R0.diff === k ? 'selected' : ''}>${v.name}</option>`).join('')}</select></label>
        <label class="glabel">Starting region<select id="we_start">${(w.regions || []).map(r => `<option ${r.name === w.start?.region ? 'selected' : ''}>${esc(r.name)}</option>`).join('')}</select></label>
        <label class="glabel">Opening hook<textarea id="we_hook" rows="3">${esc(w.start?.hook || '')}</textarea></label></div>
    </div>
    <div class="panel"><h2>// ART DIRECTION <small>every picture of this world and its stories follows these rules</small></h2>
      ${ART_FIELDS.map(([k, n, ph]) => `<label class="glabel">${n}<input data-art="${k}" value="${esc(w.art?.[k] || '')}" placeholder="${esc(ph)}"></label>`).join('')}
      <div class="row wrap"><button class="ghost sm" id="weArt">✨ ${w.art ? 'Redo' : 'Suggest'} art direction</button><span class="hint" id="weArtSt"></span></div></div>
    <div class="panel"><h2>// CONFLICT <small>what is going wrong, and what happens if nobody acts</small></h2>
      <label class="glabel">Central conflict<textarea id="we_conflict" rows="2">${esc(w.conflict || '')}</textarea></label>
      <label class="glabel">Threat clock <small class="hint">moves to the next stage every <input id="we_clockdays" type="number" min="1" max="60" value="${+w.clockDays || 4}" style="width:56px;display:inline-block;padding:2px 6px"> in-game days · the GM knows the current stage</small></label>
      ${[0, 1, 2].map(k => `<input data-ck="${k}" value="${esc((w.clock || [])[k] || '')}" placeholder="${['Soon…', 'Later…', 'The catastrophe…'][k]}" style="margin-top:4px">`).join('')}
      <label class="glabel" style="margin-top:8px">Naming style<input id="we_naming" value="${esc(w.naming || '')}" placeholder="e.g. Japanese-sounding, clan names first"></label></div>
    <div class="panel"><h2>// MAP <small>drag pins to move · click a pin to edit it · roads connect regions for travel</small></h2>
      <div id="weMap">${mapHtml(w, { editable: true })}</div>
      <div class="row wrap"><button class="ghost sm" id="weMapArt">🎨 ${w.map ? 'Redo' : 'Paint'} map art</button><button class="ghost sm" id="weRoads">🛤 Auto roads</button><button class="ghost sm" id="weLayout">🔀 Re-arrange pins</button><span class="hint" id="weMapSt"></span></div></div>
    <div class="panel"><h2>// REGIONS <small>${(w.regions || []).length}</small></h2><div class="stylelist">${(w.regions || []).map((r, i) => `
      <div class="stylerow wreg ${WE.sel === i ? 'on' : ''}" id="wreg${i}"><div style="flex:1">
        <div class="row wrap"><input data-rf="name" data-ri="${i}" value="${esc(r.name)}" style="flex:1;min-width:140px">
          <select data-rf="kind" data-ri="${i}">${REGION_KINDS.map(k => `<option ${k === r.kind ? 'selected' : ''}>${k}</option>`).join('')}</select>
          <select data-rf="danger" data-ri="${i}">${DANGER.map((d, k) => `<option value="${k}" ${+r.danger === k ? 'selected' : ''}>⚠ ${d}</option>`).join('')}</select>
          <select data-rf="faction" data-ri="${i}" title="Controlled by">${facOpts(r.faction)}</select>
          <label class="switch sm"><input type="checkbox" data-rf="shop" data-ri="${i}" ${r.shop ? 'checked' : ''}><span></span>🛒 Shop</label></div>
        <textarea data-rf="desc" data-ri="${i}" rows="2" style="margin-top:6px">${esc(r.desc || '')}</textarea>
        <div class="row wrap" style="margin-top:6px"><input data-rf="landmark" data-ri="${i}" value="${esc(r.landmark || '')}" placeholder="🏛 landmark" style="flex:1;min-width:140px"><input data-rf="rumor" data-ri="${i}" value="${esc(r.rumor || '')}" placeholder="👂 rumor (quest hook)" style="flex:1;min-width:140px"></div>
        <input data-rf="secret" data-ri="${i}" value="${esc(r.secret || '')}" placeholder="🔒 secret (GM only)" style="margin-top:6px">
        <input data-rf="links" data-ri="${i}" value="${esc((r.links || []).join(', '))}" placeholder="roads to (comma separated)" style="margin-top:6px"></div>
        <div class="sr"><button class="ghost sm" data-rx="${i}">✕</button></div></div>`).join('')}</div>
      <button class="ghost sm" id="weAddReg">＋ Add region</button></div>
    <div class="wed-grid">
      <div class="panel"><h2>// FACTIONS</h2><div class="stylelist">${(w.factions || []).map((f, i) => `<div class="stylerow"><div style="flex:1">
        <input data-ff="name" data-fi="${i}" value="${esc(f.name)}"><textarea data-ff="desc" data-fi="${i}" rows="2" style="margin-top:6px" placeholder="goal and methods">${esc(f.desc || '')}</textarea>
        <input data-ff="leader" data-fi="${i}" value="${esc(f.leader || '')}" placeholder="leader" style="margin-top:6px">
        <input data-ff="wants_player" data-fi="${i}" value="${esc(f.wants_player || '')}" placeholder="🤝 what they ask of outsiders" style="margin-top:6px">
        <input data-ff="rival" data-fi="${i}" value="${esc(f.rival || '')}" placeholder="⚔ rival" style="margin-top:6px">
        <input data-ff="secret" data-fi="${i}" value="${esc(f.secret || '')}" placeholder="🔒 secret (GM only)" style="margin-top:6px"></div><div class="sr"><button class="ghost sm" data-fx="${i}">✕</button></div></div>`).join('')}</div>
        <button class="ghost sm" id="weAddFac">＋ Add faction</button></div>
      <div class="panel"><h2>// PEOPLE <small>more appear during play</small></h2><div class="stylelist">${(w.npcs || []).map((n, i) => { const c = npcCard(n);
        return `<div class="stylerow"><div class="npcrow" style="flex:1">${c?.avatar ? `<img src="${c.avatar}" data-zoom>` : `<div class="ini">${esc((n.name || '?')[0])}</div>`}<div style="flex:1">
          <input data-nf="name" data-ni="${i}" value="${esc(n.name)}" placeholder="name"> <input data-nf="role" data-ni="${i}" value="${esc(n.role || '')}" placeholder="role" style="margin-top:4px">
          <input data-nf="look" data-ni="${i}" value="${esc(n.look || '')}" placeholder="look" style="margin-top:4px">
          <input data-nf="want" data-ni="${i}" value="${esc(n.want || '')}" placeholder="🎯 wants" style="margin-top:4px"><input data-nf="secret" data-ni="${i}" value="${esc(n.secret || '')}" placeholder="🔒 secret (GM only)" style="margin-top:4px"><small class="hint" id="wnst${i}"></small></div></div>
          <div class="sr">${n.sketch === false ? '<span class="pill ok">full</span>' : `<button class="ghost sm" data-nfull="${i}">✨ Full character</button>`}<button class="ghost sm" data-nx="${i}">✕</button></div></div>`; }).join('')}</div>
        <div class="row wrap"><button class="ghost sm" id="weAddNpc">＋ Add person</button><button class="ghost sm" id="weMoreNpc">✨ Suggest 3 more</button></div></div>
    </div>
    <div class="panel"><h2>// LOREBOOK <small>${(w.lorebook || []).length} entries · the GM only reads an entry when its keywords come up in the chat</small></h2>
      <div class="stylelist">${(w.lorebook || []).map((e, i) => `<div class="stylerow"><div style="flex:1">
        <div class="row wrap"><select data-lf="kind" data-li="${i}">${LORE_KINDS.map(k => `<option ${k === e.kind ? 'selected' : ''}>${k}</option>`).join('')}</select>
          <input data-lf="title" data-li="${i}" value="${esc(e.title || '')}" placeholder="title" style="flex:1;min-width:140px">
          <input data-lf="keys" data-li="${i}" value="${esc((e.keys || []).join(', '))}" placeholder="trigger words, comma separated" style="flex:1;min-width:160px"></div>
        <textarea data-lf="text" data-li="${i}" rows="2" style="margin-top:6px">${esc(e.text || '')}</textarea></div><div class="sr"><button class="ghost sm" data-lx="${i}">✕</button></div></div>`).join('')}</div>
      <div class="row wrap"><button class="ghost sm" id="weAddLore">＋ Add entry</button><button class="ghost sm" id="weMoreLore">✨ Suggest 4 more</button></div></div>
    <div class="row end" style="margin:10px 0 40px">${w.id ? '<button class="ghost" id="wePlay">▶ Start an adventure here</button>' : ''}<button class="primary" id="weSave2">💾 Save world</button></div>
  </div>`;
  bindWorldEditor();
}
function readWorldEditor() {
  const w = WE.w, v = (id) => $('#' + id)?.value?.trim() ?? '';
  Object.assign(w, { name: v('we_name'), tagline: v('we_tagline'), tone: v('we_tone'), lore: v('we_lore') });
  Object.assign(w.rules, { currency: v('we_currency') || 'gold', magic: v('we_magic'), tech: v('we_tech'), danger: +v('we_danger'), diff: v('we_diff') || 'normal' });
  w.start = { ...(w.start || {}), region: v('we_start'), hook: v('we_hook'), place: v('we_start') };
  document.querySelectorAll('[data-rf]').forEach(x => { const r = w.regions[+x.dataset.ri]; if (!r) return; const f = x.dataset.rf;
    r[f] = f === 'shop' ? x.checked : f === 'danger' ? +x.value : f === 'links' ? x.value.split(',').map(s => s.trim()).filter(Boolean) : x.value.trim(); });
  document.querySelectorAll('[data-ff]').forEach(x => { const f = w.factions[+x.dataset.fi]; if (f) f[x.dataset.ff] = x.value.trim(); });
  document.querySelectorAll('[data-nf]').forEach(x => { const n = w.npcs[+x.dataset.ni]; if (n) n[x.dataset.nf] = x.value.trim(); });
  if ($('#we_conflict')) { w.conflict = v('we_conflict'); w.naming = v('we_naming'); w.clock = [...document.querySelectorAll('[data-ck]')].map(x => x.value.trim()).filter(Boolean); w.clockDays = Math.max(1, Math.min(60, +v('we_clockdays') || 4)); }
  if (document.querySelector('[data-art]')) { w.art = {}; document.querySelectorAll('[data-art]').forEach(x => w.art[x.dataset.art] = x.value.trim()); if (!w.art.style) w.art = null; }
  w.lorebook ||= [];
  document.querySelectorAll('[data-lf]').forEach(x => { const e = w.lorebook[+x.dataset.li]; if (!e) return; const f = x.dataset.lf;
    e[f] = f === 'keys' ? x.value.split(',').map(k => k.trim().toLowerCase()).filter(Boolean) : x.value.trim(); });
}
function bindWorldEditor() {
  const w = WE.w, re = () => { readWorldEditor(); renderWorldEditor(); };
  const st = (t) => { const e = $('#weSt'); if (e) e.textContent = t; };
  $('#weLoad').onchange = () => $('#weLoad').value && openWorldEditor($('#weLoad').value, false);
  $('#weNew').onclick = () => openWorldEditor(null, false);
  document.querySelectorAll('[data-wg]').forEach(b => b.onclick = () => { w.genre = b.dataset.wg; document.querySelectorAll('[data-wg]').forEach(x => x.classList.toggle('on', x === b)); });
  $('#weGen').onclick = async () => {
    readWorldEditor(); const b = $('#weGen'); b.disabled = true; st('Dreaming up a world… (~1 min, 5 steps)');
    const keep = !$('#weIdea').value.trim() && w.name && w.lore ? { name: w.name, tagline: w.tagline, tone: w.tone, lore: w.lore } : null;   // fill in the rest, keep your basics
    try { const g = await aiWorld($('#weIdea').value.trim(), w.genre, st, keep);
      Object.assign(w, worldExtras(g), { name: g.name || w.name, tagline: g.tagline || '', tone: g.tone || '', lore: g.lore || '', factions: (g.factions || []).map(f => ({ ...f })),
        regions: g.regions.map(r => ({ ...r })), npcs: [...(w.npcs || []).filter(n => n.sketch === false), ...(g.npcs || []).map(n => ({ ...n, sketch: true }))] });
      w.rules = { ...w.rules, ...g.rules };
      w.start = { region: (g.regions.find(r => r.name === g.start?.region) || g.regions.find(r => (r.danger || 0) <= 1) || g.regions[0])?.name || '', hook: g.start?.hook || '' }; w.map = null;
      autoLayout(w, true); renderWorldEditor(); st('Edit anything, then save. Paint the map art when the regions look right.'); }
    catch (e) { st('⚠️ ' + e.message); b.disabled = false; }
  };
  $('#weAddReg').onclick = () => { readWorldEditor(); w.regions.push({ name: 'New region', kind: 'wilderness', danger: 1, desc: '', x: 50, y: 50, links: [], shop: false }); renderWorldEditor(); };
  document.querySelectorAll('[data-rx]').forEach(b => b.onclick = () => { readWorldEditor(); const r = w.regions.splice(+b.dataset.rx, 1)[0]; w.regions.forEach(o => { o.links = (o.links || []).filter(n => n !== r.name); }); renderWorldEditor(); });
  $('#weAddFac').onclick = () => { readWorldEditor(); w.factions.push({ name: 'New faction', desc: '' }); renderWorldEditor(); };
  document.querySelectorAll('[data-fx]').forEach(b => b.onclick = () => { readWorldEditor(); w.factions.splice(+b.dataset.fx, 1); renderWorldEditor(); });
  $('#weArt').onclick = async () => { readWorldEditor(); const b = $('#weArt'); b.disabled = true; $('#weArtSt').textContent = 'The art director is thinking…';
    try { w.art = await aiArt(w); renderWorldEditor(); } catch (e) { $('#weArtSt').textContent = '⚠️ ' + e.message; b.disabled = false; } };
  $('#weAddLore').onclick = () => { readWorldEditor(); w.lorebook.push({ title: '', kind: 'other', keys: [], text: '' }); renderWorldEditor(); };
  document.querySelectorAll('[data-lx]').forEach(b => b.onclick = () => { readWorldEditor(); w.lorebook.splice(+b.dataset.lx, 1); renderWorldEditor(); });
  $('#weMoreLore').onclick = async () => { readWorldEditor(); const b = $('#weMoreLore'); b.disabled = true; b.textContent = 'Thinking…';
    try { const have = new Set(w.lorebook.map(e => e.kind)), want = LORE_KINDS.filter(k => k !== 'other' && !have.has(k)).concat(['creature', 'mystery', 'history']).slice(0, 4);
      const j = await strictJSON('You write lorebook entries for an RPG world. All adults. One JSON object only. Never use double quotes inside strings. ' + CLICHE,
        `World: ${w.name}. ${w.tagline}\nLore: ${w.lore.slice(0, 700)}\nConflict: ${w.conflict || '-'}\nRegions: ${w.regions.map(r => r.name).join(', ')}\nFactions: ${w.factions.map(f => f.name).join(', ')}\nExisting entries: ${w.lorebook.map(e => e.title).join(', ') || 'none'}\n\n` +
        `Add 4 NEW entries, kinds: ${want.join(', ')}. {"lorebook":[{"title":"","kind":"${LORE_KINDS.join('|')}","keys":["2-4 trigger words"],"text":"2-3 concrete sentences"}]}`, 900, 0.9, j => Array.isArray(j.lorebook) && j.lorebook.length);
      j.lorebook.filter(e => e?.title && e?.text).slice(0, 4).forEach(e => w.lorebook.push({ title: e.title, kind: LORE_KINDS.includes(e.kind) ? e.kind : 'other', keys: (Array.isArray(e.keys) ? e.keys : []).map(k => String(k).toLowerCase().trim()).filter(Boolean), text: e.text })); }
    catch (e) { toast(e.message); }
    renderWorldEditor(); };
  $('#weAddNpc').onclick = () => { readWorldEditor(); w.npcs.push({ name: '', role: '', look: '', sketch: true }); renderWorldEditor(); };
  document.querySelectorAll('[data-nx]').forEach(b => b.onclick = () => { readWorldEditor(); w.npcs.splice(+b.dataset.nx, 1); renderWorldEditor(); });
  $('#weMoreNpc').onclick = async () => { readWorldEditor(); const b = $('#weMoreNpc'); b.disabled = true; b.textContent = 'Thinking…';
    try { const j = await jsonLLM('You add memorable people to an RPG world. All adults. One JSON object only.', `World: ${w.name}. ${w.tagline}\nLore: ${w.lore.slice(0, 600)}\nRegions: ${w.regions.map(r => r.name).join(', ')}\nFactions: ${w.factions.map(f => f.name).join(', ')}\nExisting people: ${w.npcs.map(n => n.name).join(', ')}\n\nAdd 3 NEW distinct people (mixed genders, at least one woman) tied to the regions and factions. ${w.naming ? 'Naming style: ' + w.naming + '. ' : ''}${CLICHE} {"npcs":[{"name":"","role":"","look":"8-14 words","personality":"8-14 words incl. a flaw","want":"","secret":"","faction":"a faction or none"}]}`, 700, 0.9);
      (j.npcs || []).filter(n => n?.name && !isMinor(n)).slice(0, 3).forEach(n => w.npcs.push({ ...n, sketch: true })); } catch (e) { toast(e.message); }
    renderWorldEditor(); };
  document.querySelectorAll('[data-nfull]').forEach(b => b.onclick = async () => { readWorldEditor(); if (!w.id) { await putWorld(w); } const i = +b.dataset.nfull; b.disabled = true;
    try { await makeFullCharacter(w, w.npcs[i], 'ask', (t) => { const s = $('#wnst' + i); if (s) s.textContent = t; }); renderWorldEditor(); } catch (e) { toast('⚠️ ' + e.message); b.disabled = false; } });
  // map
  bindMapDrag($('#weMap'), w, (moved, i) => { if (!moved && i != null) { readWorldEditor(); WE.sel = i; renderWorldEditor(); document.getElementById('wreg' + i)?.scrollIntoView({ behavior: 'smooth', block: 'center' }); } });
  $('#weRoads').onclick = () => { readWorldEditor(); autoRoads(w); renderWorldEditor(); };
  $('#weLayout').onclick = () => { readWorldEditor(); autoLayout(w, true); renderWorldEditor(); };
  $('#weMapArt').onclick = async () => { readWorldEditor(); const b = $('#weMapArt'); b.disabled = true; $('#weMapSt').textContent = 'Painting the map… (~40 s)';
    try { const kinds = [...new Set(w.regions.map(r => r.kind))].join(', ');
      const o = await genDialog({ kind: 'image', ctx: 'world', title: `🗺 Map of ${w.name || 'this world'}`, final: true, art: { model: 'anime' }, style: 'anime', ideas: false, hide: ['face'], size: '1216x832', go: '🗺 Paint the map',
        base: `masterpiece, best quality, (old map:1.2), top-down view, hand-drawn cartography, painted parchment, ${w.genre || 'fantasy'} world, ${w.tone || ''} mood, ${kinds}, detailed terrain, no text`, neg: 'text, letters, words, labels, watermark, signature, people, person, character, 1girl, 1boy, frame, border, compass rose' });
      if (!o) { b.disabled = false; $('#weMapSt').textContent = ''; return; }
      const res = await runImages({ ...o, count: 1 }, () => {});
      if (res[0]?.url) { w.map = res[0].url; renderWorldEditor(); } } catch (e) { toast('⚠️ ' + e.message); b.disabled = false; } };
  $('#weCover').onclick = async () => { readWorldEditor(); const b = $('#weCover'); b.disabled = true; b.textContent = 'Painting…';
    try { const o = await genDialog({ kind: 'image', ctx: 'world', title: `🖼 Cover of ${w.name || 'this world'}`, art: w.artStyle || null, ideas: false, hide: ['face'], size: '1216x832', go: '🖼 Paint the cover',
        base: `scenery, no humans, ${w.tagline || w.name}, ${w.genre || ''}, ${w.tone || ''}, epic landscape, dramatic lighting, wide shot`, neg: '1girl, people, text' });
      if (!o) { b.disabled = false; b.textContent = `🎨 ${w.cover ? 'Redo' : 'Make'} cover art`; return; }
      const res = await runImages({ ...o, count: 1 }, () => {});
      if (res[0]?.url) { w.cover = res[0].url; renderWorldEditor(); } } catch (e) { toast('⚠️ ' + e.message); b.disabled = false; } };
  // save / play / delete
  const save = async () => { readWorldEditor(); if (!w.name) return toast('Give the world a name'); autoLayout(w); await putWorld(w); await listWorlds(); renderDeckWorlds(); toast(`🌍 ${w.name} saved`); renderWorldEditor(); };
  $('#weSave').onclick = save; $('#weSave2').onclick = save;
  const pl = $('#wePlay'); if (pl) pl.onclick = async () => { await save(); openAdventureSheet(w.id); };
  const del = $('#weDel'); if (del) del.onclick = async () => { if (del.dataset.armed !== '1') { del.dataset.armed = '1'; del.textContent = 'Delete? tap again'; return; }
    await fetch('/api/worlds/' + w.id, { method: 'DELETE' }); delete WCACHE[w.id]; await listWorlds(); renderDeckWorlds(); toast('World moved to trash'); openWorldEditor(null, false); };
  document.querySelectorAll('#worldEd [data-zoom]').forEach(x => x.onclick = () => zoom(x.src, 'IMG'));
}

// ---------- Deck: world cards ----------
async function renderDeckWorlds() {
  const box = $('#deckWorlds'); if (!box) return; if (!WORLDS.length) await listWorlds();
  const sort = S.charSort || 'recent';
  const list = [...WORLDS].sort((a, b) => sort === 'az' || sort === 'type' ? a.name.localeCompare(b.name) : (b.updated || 0) - (a.updated || 0));
  box.innerHTML = list.map(w => `<div class="dchar wcard" data-wid="${w.id}">${w.cover ? `<img src="${w.cover}">` : '<div class="ini">🌍</div>'}<button class="cmore" data-wmore="${w.id}" title="More">⋯</button><b>${esc(w.name)}</b><small>${w.regions || 0} regions · ${w.npcs} people</small></div>`).join('')
    + `<div class="dchar add" data-newworld><div class="ini">＋</div><b>New world</b><small>Build a setting</small></div>`;
  box.querySelectorAll('[data-wid]').forEach(t => t.onclick = () => { const w = WORLDS.find(x => x.id === t.dataset.wid);
    const advs = chars.filter(c => c.data?.extensions?.nightdeck?.rpg?.world === w.id);
    sheet(`<h3>🌍 ${esc(w.name)}</h3><p class="hint">${esc(w.tagline || '')}${w.updated ? ' · edited ' + new Date(w.updated).toLocaleDateString() : ''}</p>
      <div class="pwrlist">
        <button class="pwr" id="dwPlay"><b>▶ Start a new adventure</b></button>
        ${advs.map(c => `<button class="pwr" data-adv="${esc(c.file)}"><b>⏵ Continue: ${esc(c.name)}</b></button>`).join('')}
        <button class="pwr" id="dwWarp"><b>💠 Warp</b><small>Recruit this world's people with Stellar Jade</small></button><button class="pwr" id="dwEdit"><b>✏ Edit world</b></button>
        <button class="pwr danger" id="dwDel"><b>🗑 Delete world</b><small>Goes to the trash folder (data\\trash). Adventures already started in it keep working until you delete them too.</small></button>
      </div>`);
    $('#dwEdit').onclick = () => { closeSheet(); openWorldEditor(w.id); }; $('#dwWarp').onclick = () => { closeSheet(); openWarp('world:' + w.id); }; $('#dwPlay').onclick = () => openAdventureSheet(w.id);
    document.querySelectorAll('[data-adv]').forEach(b => b.onclick = () => { closeSheet(); openChar(chars.find(c => c.file === b.dataset.adv)); });
    $('#dwDel').onclick = async () => { const b = $('#dwDel'); if (b.dataset.armed !== '1') { b.dataset.armed = '1'; b.querySelector('b').textContent = `Really delete ${w.name}? Tap again`; return; }
      await fetch('/api/worlds/' + w.id, { method: 'DELETE' }); delete WCACHE[w.id]; await listWorlds(); renderDeckWorlds(); closeSheet(); toast(`${w.name} moved to trash`); };
  });
  box.querySelector('[data-newworld]').onclick = () => openWorldEditor(null);
}

// ---------- in-game: travel & shops ----------
function hereRegion() { const w = curWorld(); if (!w?.regions?.length) return null; const h = R(); if (!h.loc || !regionOf(w, h.loc)) h.loc = (regionOf(w, w.start?.region) || w.regions[0]).name; return regionOf(w, h.loc); }
function openTravel() {
  const w = curWorld(); const here = hereRegion(); if (!w || !here) return toast('This world has no map');
  sheet(`<h3>🗺 ${esc(w.name)} · you are in ${esc(here.name)}</h3><p class="hint">Glowing pins are reachable by road. Travel takes days, and the roads can be dangerous.</p>
    <div id="trMap">${mapHtml(w, { here: here.name })}</div><div id="trInfo" class="hint" style="margin-top:8px">${esc(here.desc || '')}</div>`);
  $('#trMap').querySelectorAll('.pin').forEach(p => p.onclick = () => { const r = w.regions[+p.dataset.pin];
    if (r === here) return; const reach = (here.links || []).some(n => n.toLowerCase() === r.name.toLowerCase());
    $('#trInfo').innerHTML = `<b>${KIND_ICON[r.kind] || ''} ${esc(r.name)}</b> · ${r.kind} · danger ${DANGER[r.danger || 0]}${r.faction ? ' · ' + esc(r.faction) : ''}<br>${esc(r.desc || '')}<br>` +
      (reach ? `<button class="primary sm" id="trGo" style="margin-top:8px">Travel there · ${travelDays(here, r)} day(s)</button>` : '<i>No road from here. Travel through a connected region.</i>');
    const go = $('#trGo'); if (go) go.onclick = () => { closeSheet(); travel(r); }; });
}
async function travel(to) {
  const w = curWorld(), h = R(), from = hereRegion(); if (!from || busy || h.enemy) return toast(h.enemy ? 'You cannot leave in the middle of a fight' : 'Busy');
  const days = travelDays(from, to), danger = Math.max(from.danger || 0, to.danger || 0) + (+w.rules?.danger || 0) / 2;
  let encounter = null; const notes = [], night = (d0) => d0 === days - 1 && isNight();
  for (let d0 = 0; d0 < days && !encounter; d0++) if (Math.random() < 0.08 + danger * 0.08 + DF().dc * 0.02 + (night(d0) ? 0.1 : 0)) { encounter = makeFoe(to, from); encounter.day = d0 + 1; }
  // you set off now and arrive in the late afternoon of the last day (same-day trips just take hours)
  const t0 = T().min; advanceTime(days * 1440 - t0 + 960 + Math.floor(Math.random() * 120), notes);
  h.loc = to.name; ensureState().location = to.name;
  if (typeof earnJade === 'function') earnJade('region', 45, 'reg:' + to.name, 'New region: ' + to.name);
  if (encounter) h.enemy = encounter;
  systemLine(`🗺 ${S.user} travels from ${from.name} to ${to.name} (${days} day${days > 1 ? 's' : ''}).` + (encounter ? ` On day ${encounter.day}: ⚔ ${encounter.n} attack on the road!` : ` The journey is uneventful; they arrive at ${clockStr()}, ${period()[1]}.`) + (notes.length ? ' ' + notes.join(' ') : ''));
  saveChat(); renderHud(); renderMsgs(); await narrateShort();
}
function makeFoe(to, from = to) {   // a random enemy that fits the place (and the world's own creatures)
  const w = curWorld(), h = R(), own = (w?.lorebook || []).filter(e => e.kind === 'creature').map(e => e.title), base = BESTIARY[to?.kind] || BESTIARY[from?.kind] || ['Bandits'];
  const pool = own.length && Math.random() < 0.5 ? own : base, L = h.lvl, dg = to?.danger || 1;
  const e = { n: pool[Math.floor(Math.random() * pool.length)], hp: Math.round((8 + L * 4 + dg * 2) * DF().foe), atk: Math.round((2 + Math.floor(L / 2) + Math.floor(dg / 2)) * Math.sqrt(DF().foe)), def: 10 + Math.floor(L / 2) + Math.floor(dg / 2) + Math.round(DF().dc / 2) };
  e.max = e.hp; return e;
}
// a shop's stock, by code: the world's technology and magic decide the goods, the place's danger decides how good they get
const SHOP = {
  blade: { weapon: [['Iron dagger', 1], ['Hunting bow', 2], ['Spear', 2], ['Short sword', 2], ['Steel longsword', 3], ['War axe', 3], ['Masterwork blade', 4]], armor: [['Wooden shield', 1], ['Padded jacket', 1], ['Leather armor', 2], ['Chain shirt', 3], ['Steel breastplate', 4]] },
  gun: { weapon: [['Brass knuckles', 1], ['Flintlock pistol', 2], ['Cavalry sabre', 2], ['Revolver', 3], ['Hunting rifle', 3], ['Repeating rifle', 4]], armor: [['Duster coat', 1], ['Leather vest', 1], ['Reinforced vest', 2], ['Steel-plated coat', 3], ['Armored greatcoat', 4]] },
  future: { weapon: [['Stun baton', 1], ['Pulse pistol', 2], ['Shock knife', 2], ['Mono-edge blade', 3], ['Plasma carbine', 3], ['Rail rifle', 4]], armor: [['Armored jacket', 1], ['Ballistic weave', 2], ['Riot plating', 3], ['Exo-plate', 4], ['Shield emitter', 4]] },
};
const HEAL = { magic: [['Minor healing draught', 6], ['Healing potion', 12], ['Greater healing elixir', 20]], plain: [['Bandages', 6], ['Field medicine', 12], ["Surgeon's kit", 20]], future: [['Med-patch', 6], ['Stim injector', 12], ['Nano-heal shot', 20]] };
const GOODS = { plain: ['Rope', 'Lantern', 'Lockpicks', 'Map of the region', 'Travel rations', 'Whetstone'], magic: ['Scroll of light', 'Warding charm', 'Rune of finding'], future: ['Signal jammer', 'Grapple line', 'Data spike'], sea: ['Spyglass', 'Fishing net'] };
function stockShop(w, here) {
  const t = `${w.rules?.tech || ''} ${w.genre || ''} ${w.tone || ''}`.toLowerCase(), magic = !!(w.rules?.magic && !/^\s*(none|no magic|-)/i.test(w.rules.magic));
  const tech = /cyber|neon|laser|plasma|implant|space|starship|android|future/.test(t) ? 'future' : /gun|rifle|pistol|musket|steam|revolver|industrial/.test(t) ? 'gun' : 'blade';
  const top = Math.min(4, 2 + (+here.danger || 0)), ok = (l) => l.filter(([, v]) => v <= top), pickN = (l, n) => [...l].sort(() => Math.random() - 0.5).slice(0, n);
  const heal = tech === 'future' ? HEAL.future : magic ? HEAL.magic : HEAL.plain, goods = [...GOODS.plain, ...(magic ? GOODS.magic : []), ...(tech === 'future' ? GOODS.future : []), ...(/coast|sea/.test(here.kind || '') ? GOODS.sea : [])];
  const stock = [...pickN(ok(SHOP[tech].weapon), 2).map(([n, v]) => ({ n, t: 'weapon', v, p: 8 + v * 12 })), ...pickN(ok(SHOP[tech].armor), 2).map(([n, v]) => ({ n, t: 'armor', v, p: 8 + v * 12 })),
    ...pickN(heal, 2).map(([n, v]) => ({ n, t: 'potion', v, p: 3 + v })), ...pickN(goods, 1).map(n => ({ n, t: 'item', v: 0, p: 5 + Math.floor(Math.random() * 20) }))];
  const keeper = (w.npcs || []).find(n => n.home === here.name && /shop|merchant|trader|smith|vendor|keeper|apothecar/i.test(n.role || ''));
  return { keeper: keeper ? `${keeper.name}, ${keeper.role}` : 'the shopkeeper', stock };
}
async function openShop() {
  const w = curWorld(), here = hereRegion(), h = R(); if (!here?.shop) return toast('No shop here');
  if (isNight()) { sheet(`<h3>🛒 ${esc(here.name)}</h3><p class="hint">${period()[2]} ${clockStr()}: the shutters are down. Shops open again in the morning.</p><div class="row end"><button class="primary" id="shopWait">🕒 Rest or wait…</button></div>`); $('#shopWait').onclick = restSheet; return; }
  const cur$ = w.rules?.currency || 'gold';
  if (!here.stock?.length) {
    sheet(`<h3>🛒 ${esc(here.name)}</h3><p class="hint">Opening the shop…</p>`);
    Object.assign(here, stockShop(w, here)); await putWorld(w);
  }
  here.stock = here.stock.map(it => ({ ...it, p: Math.max(it.p, it.t === 'weapon' || it.t === 'armor' ? 8 + it.v * 12 : it.t === 'potion' ? 3 + it.v : it.p) }));
  const repv = here.faction ? (h.rep?.[here.faction] || 0) : 0;
  const mult = Math.max(0.6, Math.min(1.8, (1 + DF().dc * 0.05) * (1 - repv / 200)));
  const price = (it) => Math.max(1, Math.round(it.p * mult));
  const sellPrice = (it) => Math.max(1, Math.round((it.t === 'potion' ? 4 + it.v : it.t === 'item' ? 6 : 10 + it.v * 15) * 0.4));
  sheet(`<h3>🛒 ${esc(here.name)} · 🪙 ${h.gold} ${esc(cur$)}</h3>${here.keeper ? `<p class="hint">Shopkeeper: ${esc(here.keeper)}${repv ? ` · your standing with ${esc(here.faction)}: ${repv > 0 ? '+' : ''}${repv}` : ''}</p>` : ''}
    <p class="hint" style="margin:6px 0 2px">Buy</p><div class="stylelist">${here.stock.map((it, k) => `<div class="stylerow"><div><b>${esc(it.n)}</b><p class="hint">${it.t}${it.v ? (it.t === 'potion' ? ' · heals ' + it.v : ' · +' + it.v) : ''}</p></div><div class="sr"><button class="ghost sm" data-buy="${k}" ${h.gold < price(it) ? 'disabled' : ''}>${price(it)} ${esc(cur$)}</button></div></div>`).join('')}</div>
    <p class="hint" style="margin:10px 0 2px">Sell</p><div class="stylelist">${h.inv.filter(i => i.n !== h.eq.w && i.n !== h.eq.a).map(i => `<div class="stylerow"><div><b>${esc(i.n)}${i.q > 1 ? ' ×' + i.q : ''}</b></div><div class="sr"><button class="ghost sm" data-sell="${esc(i.n)}">+${sellPrice(i)} ${esc(cur$)}</button></div></div>`).join('') || '<p class="hint">Nothing to sell (equipped gear is kept).</p>'}</div>`);
  document.querySelectorAll('[data-buy]').forEach(b => b.onclick = () => { const it = here.stock[+b.dataset.buy], pr = price(it); if (h.gold < pr) return;
    h.gold -= pr; const ex = item(it.n); if (ex) ex.q = (ex.q || 1) + 1; else h.inv.push({ n: it.n, t: it.t, v: it.v, q: 1 }); saveChat(); renderHud(); toast(`Bought ${it.n}`); openShop(); });
  document.querySelectorAll('[data-sell]').forEach(b => b.onclick = () => { const i = item(b.dataset.sell); if (!i) return; h.gold += sellPrice(i); i.q = (i.q || 1) - 1; if (i.q <= 0) h.inv.splice(h.inv.indexOf(i), 1); saveChat(); renderHud(); openShop(); });
}

// wiring
document.querySelectorAll('[data-ct]').forEach(b => b.onclick = () => crType(b.dataset.ct));
listWorlds().then(renderDeckWorlds);
setTimeout(() => { if (typeof renderDeckStories === 'function') renderDeckStories(); }, 0);
setInterval(() => { if (typeof renderDeckStories === 'function' && ST.list.some(x => ['writing', 'painting', 'queued'].includes(x.status)) && !$('#view-deck')?.hidden) renderDeckStories(); }, 15000);

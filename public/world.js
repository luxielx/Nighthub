// NIGHTDECK World Builder: worlds for the text RPG, with people that can become full characters at any time.

let WORLDS = [];
const WCACHE = {};
const GENRES = { 'Dark fantasy': 'grim medieval kingdoms, monsters, old gods', 'High fantasy': 'elves, magic academies, dragons, heroic quests', 'Cyberpunk': 'neon megacity, corporations, implants, street gangs',
  'Isekai': 'summoned into a game-like world with guilds, ranks and dungeons', 'Wuxia / xianxia': 'martial sects, cultivation, jade mountains, blood feuds', 'Post-apocalypse': 'ruined cities, scavengers, mutants, factions fighting over water',
  'Pirates': 'island ports, crews, sea monsters, buried treasure', 'Cosmic horror': 'fog, cults, forbidden books, sanity at stake', 'Space opera': 'starships, alien empires, smugglers, ancient relics' };
const newId = () => 'w' + Date.now().toString(36);
async function listWorlds() { try { WORLDS = await fetch('/api/worlds').then(r => r.json()); } catch (e) { WORLDS = []; } return WORLDS; }
async function getWorld(id) { if (!id) return null; if (WCACHE[id]) return WCACHE[id]; try { const w = await fetch('/api/worlds/' + id).then(r => r.ok ? r.json() : null); if (w) WCACHE[id] = w; return w; } catch (e) { return null; } }
async function putWorld(w) { w.id ||= newId(); WCACHE[w.id] = w; await fetch('/api/worlds/' + w.id, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(w) }); return w; }
const curWorldId = () => cur?.data?.extensions?.nightdeck?.rpg?.world || null;
const curWorld = () => WCACHE[curWorldId()] || null;
const npcCard = (n) => n?.file ? chars.find(c => c.file === n.file) : null;

// ---------- AI: world & people ----------
// built in 3 small steps: one big JSON reply gets cut off or broken, small ones are reliable
async function strictJSON(system, user, max, temp, check, tries = 2) {
  let last;
  for (let i = 0; i < tries; i++) {
    try { const t = await llmOnce(system, user, max, temp); const j = JSON.parse(t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1)); if (check(j)) return j; last = new Error('incomplete answer'); }
    catch (e) { last = e; }
  }
  throw last;
}
async function aiWorld(premise, genre, onStep, keep = null) {
  const sys = 'You are a worldbuilder for a mature text RPG. All characters are adults. Output ONE valid JSON object only, no other text. Never use double quotes inside strings.';
  const g0 = `Genre: ${genre || 'any'}${GENRES[genre] ? ' (' + GENRES[genre] + ')' : ''}\nPlayer's idea: ${premise || '(surprise me)'}`;
  onStep?.(keep ? '1/3 · Rules for your world…' : '1/3 · Lore and rules…');
  const a = keep ? { ...keep, ...(await strictJSON(sys, `World: ${keep.name}. ${keep.tagline || ''}\nLore: ${keep.lore}\n\nReturn {"magic":"one sentence: how magic works here or none","tech":"one sentence: technology level","currency":"name of the money","tone":"3-5 words"}`, 300, 0.7, j => j.tech || j.magic).catch(() => ({}))), tone: keep.tone || undefined } : await strictJSON(sys, `${g0}\n\nReturn {"name":"world name","tagline":"one line hook","tone":"3-5 words","lore":"80-120 words: history, what is wrong right now, what makes it special",` +
    `"magic":"one sentence: how magic works here or none","tech":"one sentence: technology level","currency":"name of the money"}`, 600, 0.9, j => j.name && j.lore);
  const ctx = `World: ${a.name}. ${a.tagline}\nTone: ${a.tone}\nLore: ${a.lore}`;
  onStep?.('2/3 · Regions and factions…');
  const b = await strictJSON(sys, `${ctx}\n\nReturn {"regions":[{"name":"","kind":"city|town|village|castle|forest|mountains|wilderness|ruins|dungeon|coast|sea|swamp|desert|tundra|underground|sky","danger":0,"desc":"one sentence"}],` +
    `"factions":[{"name":"","desc":"one sentence: goal and methods","leader":"name"}]}\nGive 5-7 regions (danger 0 safe .. 4 deadly; mix safe hubs and dangerous places) and 3-4 factions.`, 900, 0.85, j => Array.isArray(j.regions) && j.regions.length >= 3);
  onStep?.('3/3 · People and the opening…');
  const c = await strictJSON(sys, `${ctx}\nRegions: ${b.regions.map(r => r.name).join(', ')}\nFactions: ${(b.factions || []).map(f => f.name).join(', ')}\n\n` +
    `Return {"npcs":[{"name":"","role":"","look":"5-10 words","personality":"5-10 words","home":"one of the regions"}],"start":{"region":"one of the regions (a safe one)","hook":"one or two sentences that kick off the adventure"}}\n` +
    `Give 4-6 memorable people, mixed genders, at least two women, tied to the factions.`, 800, 0.9, j => Array.isArray(j.npcs) && j.npcs.length >= 2);
  return { name: a.name, tagline: a.tagline, tone: a.tone, lore: a.lore, rules: { magic: a.magic || '', tech: a.tech || '', currency: a.currency || 'gold' },
    regions: b.regions.filter(r => r?.name).map(r => ({ name: r.name, kind: REGION_KINDS_OK(r.kind), danger: Math.max(0, Math.min(4, +r.danger || 0)), desc: r.desc || '' })),
    factions: (b.factions || []).filter(f => f?.name), npcs: c.npcs.filter(n => n?.name), start: c.start || {} };
}
const REGION_KINDS_OK = (k) => ['city', 'town', 'village', 'castle', 'forest', 'mountains', 'wilderness', 'ruins', 'dungeon', 'coast', 'sea', 'swamp', 'desert', 'tundra', 'underground', 'sky'].includes(String(k).toLowerCase()) ? String(k).toLowerCase() : undefined;
async function aiPerson(w, sketch) {
  return jsonLLM('You create detailed RPG characters. All characters are adults (18+). Output one JSON object only.',
    `World: ${w.name}. ${w.tagline || ''} Tone: ${w.tone || ''}\nLore: ${(w.lore || '').slice(0, 500)}\nCharacter sketch: ${sketch.name}, ${sketch.role || ''}. Look: ${sketch.look || '?'}. Personality: ${sketch.personality || '?'}\n\n` +
    `Return {"name":"","gender":"female|male|other","age":"number 18+","appearance":"2-3 sentences","personality":"2-3 sentences incl. flaws and what wins her/him over",` +
    `"speech":"how they talk, one sentence","background":"3-4 sentences tied to the world, with a secret or a want","image_tags":"15-25 Danbooru tags for their look: 1girl/1boy, hair, eyes, body, outfit",` +
    `"first_mes":"their opening line when meeting the player: *action* and \\"dialogue\\", 2-3 sentences"}`, 700, 0.85);
}
async function makeFullCharacter(w, npc, withPortrait, onStep) {
  onStep?.('Writing character…');
  const p = await aiPerson(w, npc);
  const age = Math.max(18, parseInt(p.age, 10) || 25);
  const data = { name: p.name || npc.name, description: `${p.appearance || ''}\n\n${p.background || ''}`.trim(), personality: `${p.personality || ''}\nSpeech: ${p.speech || ''}`.trim(),
    scenario: `${w.name}: ${w.tagline || ''}`, first_mes: p.first_mes || `*${npc.name} looks you over.*`, mes_example: '', tags: ['npc', w.name], creator_notes: `Created in the world "${w.name}"`,
    extensions: { nightdeck: { world: w.id, role: npc.role || '', age, image_tags: String(p.image_tags || npc.look || '').replace(/_/g, ' ') } } };
  let avatar = null;
  if (withPortrait) {
    onStep?.('Painting portrait…');
    const styleId = styleById(S.style).id, tags = data.extensions.nightdeck.image_tags;
    const res = await runImages({ pos: `${stylePos(styleId)}, solo, ${tags}, upper body, portrait, looking at viewer, detailed background`, neg: styleNeg(styleId), w: 832, h: 1216, count: 1, style: styleId }, () => {});
    avatar = res[0]?.url || null;
  }
  onStep?.('Saving…');
  const r = await fetch('/api/cards/save', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ data, avatar, file: npc.file || null, overwrite: !!npc.file }) }).then(r => r.json());
  if (r.error) throw new Error(r.error);
  Object.assign(npc, { name: data.name, file: r.file, sketch: false, look: npc.look || (p.appearance || '').slice(0, 80) });
  await putWorld(w); await loadChars();
  return r.file;
}

// ---------- prompt block (compact) ----------
function worldBlock() {
  const w = curWorld(); if (!w) return '';
  const party = new Set((R().party || []).map(x => x.toLowerCase()));
  const people = (w.npcs || []).slice(-14).map(n => `${n.name} (${[n.role, n.look].filter(Boolean).join(', ')})${party.has(n.name.toLowerCase()) ? ' [in party]' : ''}`).join('; ');
  const ru = w.rules || {};
  return `[World: ${w.name}] ${w.tagline || ''} Tone: ${w.tone || '-'}\nLore: ${(w.lore || '').slice(0, 600)}\n` +
    (ru.magic || ru.tech ? `Rules: magic: ${ru.magic || '-'}; technology: ${ru.tech || '-'}; currency: ${ru.currency || 'gold'}\n` : '') +
    `Regions: ${(w.regions || []).map(r => r.name).join(', ')} | Factions: ${(w.factions || []).map(f => `${f.name} (${(f.desc || '').slice(0, 60)})`).join('; ')}\n` +
    (people ? `Known people (reuse them, keep them consistent): ${people}` : '');
}
function partyMembers() {   // [{name, card|null, sketch}]
  const w = curWorld();
  return (R().party || []).map(name => { const card = chars.find(c => c.name.toLowerCase() === name.toLowerCase()); const sk = (w?.npcs || []).find(n => n.name.toLowerCase() === name.toLowerCase()); return { name, card: card || npcCard(sk), sketch: sk }; });
}

// ---------- on the go: people introduced by the story ----------
async function worldLearn(j, notes) {
  const w = curWorld(); if (!w) return;
  let changed = false;
  for (const p of (Array.isArray(j.new_people) ? j.new_people : []).slice(0, 3)) {
    const name = String(p?.name || '').trim(); if (name.length < 2 || name.length > 40 || /^(you|player|the |a |an )/i.test(name) || name.toLowerCase() === S.user.toLowerCase()) continue;
    if ((w.npcs || []).some(n => n.name.toLowerCase() === name.toLowerCase())) continue;
    (w.npcs ||= []).push({ name, role: String(p.role || '').slice(0, 40), look: String(p.look || '').slice(0, 80), sketch: true, met: Date.now() }); changed = true;
    notes.push(`👤 New character: ${name}${p.role ? ' (' + p.role + ')' : ''}`);
  }
  const join = String(j.joins_party || '').trim();
  if (join && !(R().party || []).some(x => x.toLowerCase() === join.toLowerCase()) && (w.npcs || []).some(n => n.name.toLowerCase() === join.toLowerCase())) { (R().party ||= []).push(join); notes.push(`🤝 ${join} joins your party`); }
  const leave = String(j.leaves_party || '').trim();
  if (leave && (R().party || []).some(x => x.toLowerCase() === leave.toLowerCase())) { R().party = R().party.filter(x => x.toLowerCase() !== leave.toLowerCase()); notes.push(`👋 ${leave} leaves your party`); }
  if (changed) await putWorld(w);
}

// ---------- roster (👥) ----------
async function openRoster() {
  const w = curWorld();
  if (!w) return sheet('<h3>👥 People</h3><p class="hint">This adventure has no world file. Start a new adventure from a world to track people.</p>');
  const party = new Set((R().party || []).map(x => x.toLowerCase()));
  const row = (n, i) => { const c = npcCard(n), inP = party.has(n.name.toLowerCase());
    return `<div class="stylerow ${inP ? 'on' : ''}"><div class="npcrow">${c?.avatar ? `<img src="${c.avatar}" data-zoom>` : `<div class="ini">${esc(n.name[0])}</div>`}<div><b>${esc(n.name)}</b> <small>${esc(n.role || '')}</small><p class="hint">${esc(n.look || '')}${n.sketch ? ' · sketch' : ' · full character'}</p></div></div>
      <div class="sr"><div class="row wrap end">
        ${n.sketch ? `<button class="primary sm" data-full="${i}">✨ Make full character</button>` : `<button class="ghost sm" data-chat="${i}">💬 Chat 1-on-1</button>${!c?.avatar ? `<button class="ghost sm" data-port="${i}">🎨 Portrait</button>` : ''}`}
        <button class="ghost sm" data-party="${i}">${inP ? 'Leave party' : '🤝 Recruit'}</button></div><small class="hint" id="npcst${i}"></small></div></div>`; };
  sheet(`<h3>👥 People of ${esc(w.name)}</h3><p class="hint">Everyone the story has introduced. Sketches are quick notes; make them full characters (card + portrait) to give them depth, or chat with them 1-on-1.</p>
    <div class="stylelist">${(w.npcs || []).map(row).join('') || '<p class="hint">Nobody yet.</p>'}</div>
    <div class="row"><input id="npcNew" placeholder="Add someone: name, role (e.g. Mira, blacksmith's daughter)" style="flex:1"><button class="ghost" id="npcAdd">＋ Add</button></div>`);
  const busyBtn = (b, t) => { b.disabled = true; b.textContent = t; };
  document.querySelectorAll('[data-full]').forEach(b => b.onclick = async () => { const i = +b.dataset.full; busyBtn(b, 'Working…');
    try { await makeFullCharacter(w, w.npcs[i], true, (t) => { const s = $('#npcst' + i); if (s) s.textContent = t; }); toast(`✓ ${w.npcs[i].name} is now a full character`); openRoster(); } catch (e) { toast('⚠️ ' + e.message); b.disabled = false; b.textContent = '✨ Make full character'; } });
  document.querySelectorAll('[data-port]').forEach(b => b.onclick = async () => { const i = +b.dataset.port; busyBtn(b, 'Painting…');
    try { await makeFullCharacter(w, w.npcs[i], true, (t) => { const s = $('#npcst' + i); if (s) s.textContent = t; }); openRoster(); } catch (e) { toast('⚠️ ' + e.message); } });
  document.querySelectorAll('[data-party]').forEach(b => b.onclick = () => { const n = w.npcs[+b.dataset.party]; const h = R(); h.party ||= [];
    if (party.has(n.name.toLowerCase())) h.party = h.party.filter(x => x.toLowerCase() !== n.name.toLowerCase());
    else { if (h.party.length >= 3) return toast('Party is full (3 companions)'); h.party.push(n.name); chatState.director = { text: `${n.name} agrees to travel with ${S.user} from now on. Show it briefly.`, keep: false }; }
    saveChat(); renderHud(); openRoster(); });
  document.querySelectorAll('[data-chat]').forEach(b => b.onclick = () => { const c = npcCard(w.npcs[+b.dataset.chat]); if (c) { closeSheet(); openChar(c); } });
  $('#npcAdd').onclick = async () => { const v = $('#npcNew').value.trim(); if (!v) return; const [name, ...role] = v.split(','); (w.npcs ||= []).push({ name: name.trim(), role: role.join(',').trim(), look: '', sketch: true }); await putWorld(w); openRoster(); };
  document.querySelectorAll('#sheet [data-zoom]').forEach(x => x.onclick = () => zoom(x.src, 'IMG'));
}

// ---------- World Builder ----------
function linesToList(t) { return t.split('\n').map(l => l.trim()).filter(Boolean).map(l => { const k = l.indexOf(':'); return k > 0 ? { name: l.slice(0, k).trim(), desc: l.slice(k + 1).trim() } : { name: l, desc: '' }; }); }
const listToLines = (a) => (a || []).map(x => `${x.name}: ${x.desc || ''}`).join('\n');
async function openWorldBuilder(id = null, then = null) {
  const w = id ? await getWorld(id) : { name: '', tagline: '', tone: '', lore: '', regions: [], factions: [], npcs: [], start: { place: '', hook: '' } };
  sheet(`<h3>🌍 ${id ? 'Edit world' : 'Build a world'}</h3>
    <div class="chips">${Object.keys(GENRES).map(g => `<button class="chip" data-genre="${esc(g)}">${esc(g)}</button>`).join('')}</div>
    <label class="glabel">Your idea <small>(a few words is enough, or leave empty for a surprise)</small><textarea id="wbIdea" rows="2" placeholder="e.g. A floating city where magic is rationed and I'm a smuggler of spell-crystals"></textarea></label>
    <div class="row"><button class="primary" id="wbGen">✨ ${id ? 'Regenerate with AI' : 'Generate world'}</button><span class="hint" id="wbSt"></span></div>
    <div id="wbForm" ${id ? '' : 'hidden'}>
      <label class="glabel">Name<input id="wbName"></label>
      <label class="glabel">Tagline<input id="wbTag"></label>
      <label class="glabel">Tone<input id="wbTone"></label>
      <label class="glabel">Lore<textarea id="wbLore" rows="5"></textarea></label>
      <label class="glabel">Regions <small>(one per line: Name: description)</small><textarea id="wbReg" rows="4"></textarea></label>
      <label class="glabel">Factions <small>(one per line: Name: goal and methods)</small><textarea id="wbFac" rows="3"></textarea></label>
      <label class="glabel">Starting place<input id="wbPlace"></label>
      <label class="glabel">Opening hook<textarea id="wbHook" rows="2"></textarea></label>
      <p class="hint" style="margin:8px 0 4px">Key people <small>(more appear automatically as the story goes)</small></p>
      <div id="wbNpcs" class="stylelist"></div>
      <label class="switch"><input type="checkbox" id="wbFull"><span></span> Make them full characters with portraits now (about 1 minute each)</label>
    </div>
    <div class="row end"><button class="ghost" id="wbCancel">Cancel</button><button class="primary" id="wbSave" ${id ? '' : 'disabled'}>💾 Save world</button></div>`);
  let genre = '';
  const fill = () => {
    $('#wbName').value = w.name || ''; $('#wbTag').value = w.tagline || ''; $('#wbTone').value = w.tone || ''; $('#wbLore').value = w.lore || '';
    $('#wbReg').value = listToLines(w.regions); $('#wbFac').value = listToLines(w.factions); $('#wbPlace').value = w.start?.place || ''; $('#wbHook').value = w.start?.hook || '';
    $('#wbNpcs').innerHTML = (w.npcs || []).map((n, i) => `<div class="stylerow"><div style="flex:1"><input data-nn="${i}" value="${esc(n.name)}" style="width:40%"> <input data-nr="${i}" value="${esc(n.role || '')}" placeholder="role" style="width:55%">
      <input data-nl="${i}" value="${esc(n.look || '')}" placeholder="look" style="width:97%;margin-top:4px"></div><div class="sr">${n.sketch === false ? '<span class="pill ok">full</span>' : ''}<button class="ghost sm" data-nx="${i}">✕</button></div></div>`).join('')
      + '<button class="ghost sm" id="wbAddNpc">＋ Add person</button>';
    document.querySelectorAll('[data-nx]').forEach(b => b.onclick = () => { read(); w.npcs.splice(+b.dataset.nx, 1); fill(); });
    $('#wbAddNpc').onclick = () => { read(); w.npcs.push({ name: 'New person', role: '', look: '', sketch: true }); fill(); };
    $('#wbForm').hidden = false; $('#wbSave').disabled = false;
  };
  const read = () => {
    if ($('#wbForm').hidden) return;
    Object.assign(w, { name: $('#wbName').value.trim(), tagline: $('#wbTag').value.trim(), tone: $('#wbTone').value.trim(), lore: $('#wbLore').value.trim(),
      regions: linesToList($('#wbReg').value), factions: linesToList($('#wbFac').value), start: { place: $('#wbPlace').value.trim(), hook: $('#wbHook').value.trim() } });
    (w.npcs || []).forEach((n, i) => { const g = (a) => document.querySelector(`[data-${a}="${i}"]`)?.value?.trim(); n.name = g('nn') || n.name; n.role = g('nr') ?? n.role; n.look = g('nl') ?? n.look; });
  };
  if (id) fill();
  document.querySelectorAll('[data-genre]').forEach(b => b.onclick = () => { genre = b.dataset.genre; document.querySelectorAll('[data-genre]').forEach(x => x.classList.toggle('on', x === b)); });
  $('#wbGen').onclick = async () => {
    const b = $('#wbGen'); b.disabled = true; $('#wbSt').textContent = 'Dreaming up a world… (~20 s)';
    try { const g = await aiWorld($('#wbIdea').value.trim(), genre);
      Object.assign(w, { name: g.name || 'Unnamed world', tagline: g.tagline || '', tone: g.tone || '', lore: g.lore || '', regions: g.regions || [], factions: g.factions || [], start: g.start || {},
        npcs: [...(w.npcs || []).filter(n => n.sketch === false), ...(g.npcs || []).map(n => ({ name: n.name, role: n.role, look: n.look, personality: n.personality, sketch: true }))], genre });
      fill(); $('#wbSt').textContent = 'Edit anything you like, then save.'; }
    catch (e) { $('#wbSt').textContent = '⚠️ ' + e.message + ' · try again'; }
    b.disabled = false;
  };
  $('#wbCancel').onclick = closeSheet;
  $('#wbSave').onclick = async () => {
    read(); if (!w.name) return toast('Give the world a name');
    const b = $('#wbSave'); b.disabled = true; b.textContent = 'Saving…'; await putWorld(w);
    if ($('#wbFull').checked) {
      const todo = w.npcs.filter(n => n.sketch !== false);
      for (let i = 0; i < todo.length; i++) { $('#wbSt').textContent = ''; b.textContent = `Creating ${todo[i].name} (${i + 1}/${todo.length})…`; try { await makeFullCharacter(w, todo[i], true); } catch (e) { toast(`⚠️ ${todo[i].name}: ${e.message}`); } }
    }
    toast(`🌍 ${w.name} saved`); closeSheet(); await listWorlds(); if (then) then(w.id); else openAdventureSheet(w.id);
  };
}

// ---------- New adventure (choose a world) ----------
async function openAdventureSheet(worldId = null) {
  await listWorlds();
  const w = worldId ? await getWorld(worldId) : null;
  const solo = chars.filter(c => !isGroup(c) && !isAdventureCard(c));
  const people = w ? (w.npcs || []) : [];
  const sel = new Set();
  sheet(`<h3>⚔ New adventure</h3>
    <label class="glabel">World<select id="advWorld"><option value="">— pick a world —</option>${WORLDS.map(x => `<option value="${x.id}" ${x.id === worldId ? 'selected' : ''}>${esc(x.name)} · ${x.npcs} people</option>`).join('')}<option value="__new">🌍 Build a new world…</option><option value="__quick">⚡ Quick start (no world file)</option></select></label>
    ${w ? `<p class="hint"><b>${esc(w.tagline || '')}</b> ${esc((w.lore || '').slice(0, 220))}… <a href="#" id="advEditW">edit world</a></p>` : ''}
    <label class="glabel">Difficulty<select id="advDiff">${Object.entries(RPG_DIFF).map(([k, v]) => `<option value="${k}" ${k === (w?.rules?.diff || 'normal') ? 'selected' : ''}>${v.name}: ${v.desc}</option>`).join('')}</select></label>
    <label class="glabel">Your class<select id="advCls">${Object.entries(CLASSES).map(([k, c]) => `<option value="${k}">${c.name}: ${Object.entries(c.st).map(([s, v]) => s + v).join(' ')}, ${c.hp} HP, skill ${c.skill}</option>`).join('')}</select></label>
    <p class="hint" style="margin-bottom:4px">Start with companions (optional, up to 2) — more can join during the story</p>
    <div class="gpick">${people.map(n => { const c = npcCard(n); return `<button class="gpc" data-ap="${esc(n.name)}">${c ? avatarHtml(c) : `<div class="ini">${esc(n.name[0])}</div>`}<b>${esc(n.name)}</b><small>${esc(n.role || '')}</small></button>`; }).join('')}
      ${solo.filter(c => !c.data?.extensions?.nightdeck?.world).map(c => `<button class="gpc" data-ap="${esc(c.name)}">${avatarHtml(c)}<b>${esc(c.name)}</b><small>guest</small></button>`).join('')}</div>
    <div class="row end"><button class="ghost" id="advCancel">Cancel</button><button class="primary" id="advGo" ${w || !WORLDS.length ? '' : ''}>Start adventure</button></div>`);
  $('#advWorld').onchange = () => { const v = $('#advWorld').value; if (v === '__new') openWorldBuilder(null); else if (v === '__quick' || !v) { if (v === '__quick') quickAdventure(); } else openAdventureSheet(v); };
  const ew = $('#advEditW'); if (ew) ew.onclick = (e) => { e.preventDefault(); openWorldBuilder(w.id); };
  document.querySelectorAll('[data-ap]').forEach(b => b.onclick = () => { const f = b.dataset.ap; if (sel.has(f)) sel.delete(f); else if (sel.size < 2) sel.add(f); b.classList.toggle('on', sel.has(f)); });
  $('#advCancel').onclick = closeSheet;
  $('#advGo').onclick = async () => {
    if (!w) return toast('Pick or build a world first');
    const cls = $('#advCls').value, diff = $('#advDiff').value, party = [...sel], b = $('#advGo'); b.disabled = true; b.textContent = 'Writing the opening…';
    // guests from outside the world join the roster as known people
    for (const name of party) if (!(w.npcs || []).some(n => n.name === name)) { const c = chars.find(x => x.name === name); (w.npcs ||= []).push({ name, role: 'companion from afar', look: (c?.data?.extensions?.nightdeck?.image_tags || '').slice(0, 80), file: c?.file, sketch: false }); }
    await putWorld(w);
    let opening = '';
    try { opening = await llmOnce('You are the Game Master of a text RPG. Write vivid, concise openings in second person, present tense.',
      `World: ${w.name}. ${w.tagline}\nLore: ${(w.lore || '').slice(0, 500)}\nStart: ${w.start?.region || w.start?.place || ''}. ${w.start?.hook || ''}\nPlayer: ${S.user}, a ${CLASSES[cls].name}.${party.length ? ' Companions: ' + party.join(', ') + '.' : ''}\nWrite the opening scene in 2 short paragraphs and end with a hook and a choice. No tags.`, 300, 0.9); } catch (e) {}
    const file = 'Adventure_' + Date.now().toString(36) + '.json';
    const card = { spec: 'chara_card_v2', spec_version: '2.0', data: { name: `${w.name} · ${CLASSES[cls].name}`, description: w.tagline || w.name, personality: '', scenario: w.lore || '', first_mes: opening.trim() || `*${w.start?.hook || 'Your adventure begins.'}*`, tags: ['adventure', 'rpg'],
      extensions: { nightdeck: { rpg: { world: w.id, setting: `${w.name}: ${w.tagline}`, cls, diff, companions: party } } } } };
    await fetch('/api/characters?file=' + encodeURIComponent(file), { method: 'POST', body: JSON.stringify(card) });
    closeSheet(); await loadChars(); const c = chars.find(x => x.file === file); if (c) openChar(c);
  };
}
function quickAdventure() {   // old one-click setup with preset settings
  sheet(`<h3>⚡ Quick adventure</h3><label class="glabel">World<select id="qaSet">${Object.entries(SETTINGS).map(([k, v]) => `<option value="${k}">${esc(v.slice(0, 70))}…</option>`).join('')}</select></label>
    <label class="glabel">Class<select id="qaCls">${Object.entries(CLASSES).map(([k, c]) => `<option value="${k}">${c.name}</option>`).join('')}</select></label>
    <div class="row end"><button class="ghost" id="qaCancel">Cancel</button><button class="primary" id="qaGo">Start</button></div>`);
  $('#qaCancel').onclick = closeSheet;
  $('#qaGo').onclick = async () => {   // build a world file from the preset so people get tracked too
    const b = $('#qaGo'); b.disabled = true; b.textContent = 'Building…';
    try { const g = await aiWorld(SETTINGS[$('#qaSet').value], ''); const w = await putWorld({ name: g.name, tagline: g.tagline, tone: g.tone, lore: g.lore, rules: g.rules, regions: g.regions || [], factions: g.factions || [], start: g.start || {}, npcs: (g.npcs || []).map(n => ({ ...n, sketch: true })) });
      await listWorlds(); openAdventureSheet(w.id); }
    catch (e) { toast('⚠️ ' + e.message); b.disabled = false; b.textContent = 'Start'; }
  };
}

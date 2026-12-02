// ---------- 📥 Import a card from the web (chub.ai…) or a file, work out what it really is, then build it with NIGHTDECK's own systems ----------
// Online "character cards" are often not one character: many are worlds, narrators, simulators or groups of girls in the same V2 format.
// So: fetch → read → decide (one girl / a world / several girls) → build: her card + look + art chain, or a full NIGHTDECK world with its people.
const IMP = { got: null, info: null, kind: null };
const impText = (c) => [c.description, c.personality, c.scenario, c.system_prompt, c.first_mes, c.creator_notes].filter(Boolean).join('\n\n');
const impBook = (c) => (c.character_book?.entries || c.entries && Object.values(c.entries) || []).filter(e => e && (e.content || e.text));
const impMac = (t, name, user = 'the player') => String(t || '').replace(/\{\{char\}\}|<BOT>/gi, name).replace(/\{\{user\}\}|<USER>/gi, user);
function impTokens(c) { return Math.round((impText(c).length + impBook(c).reduce((a, e) => a + String(e.content || '').length, 0)) / 4); }

function openImport() {
  sheet(`<h3>📥 Import a card</h3><p class="hint">Paste a chub.ai link (or a direct link to a card .png / .json), or pick a card file. NIGHTDECK reads it, works out whether it is one girl, a whole world or a group, and builds it with its own systems.</p>
    <div class="row"><input id="impUrl" placeholder="https://chub.ai/characters/creator/name" style="flex:1"><button class="primary" id="impGo">Read</button></div>
    <div class="row" style="margin-top:8px"><label class="ghost btnlike">📄 Pick a file<input type="file" id="impFile" accept=".png,.json" hidden></label></div>
    <p class="hint" id="impMsg"></p>`);
  $('#impGo').onclick = () => { const u = $('#impUrl').value.trim(); if (u) impLoad(() => fetch('/api/import/url', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url: u }) })); };
  $('#impUrl').onkeydown = (e) => { if (e.key === 'Enter') $('#impGo').click(); };
  $('#impFile').onchange = (e) => impFromFile(e.target.files[0]);
}
function impFromFile(f) { if (!f) return; if (!$('#impMsg')) openImport(); impLoad(() => fetch('/api/import/file', { method: 'POST', body: f })); }
async function impLoad(get) {
  const msg = $('#impMsg'); if (msg) msg.textContent = 'Reading the card…';
  const r = await get().then(r => r.json()).catch(e => ({ error: e.message }));
  if (r.error) { if (msg) msg.textContent = '⚠️ ' + r.error; else toast('⚠️ ' + r.error); return; }
  IMP.got = r; IMP.art = null; if (msg) msg.textContent = 'Working out what this card really is…';
  try { IMP.info = await impIdentify(r.card, r.meta || {}); } catch (e) { IMP.info = impGuess(r.card, r.meta || {}); IMP.info.why = 'Guessed from the text (the AI check failed: ' + e.message + ')'; }
  IMP.kind = IMP.info.kind; impReview();
}

// ----- what is it? -----
function impGuess(c, meta) {
  const t = impText(c), tags = (meta.tags || c.tags || []).map(x => String(x).toLowerCase()), book = impBook(c), why = [];
  let world = 0, group = 0;
  const tw = tags.filter(x => /scenario|rpg|world|narrator|simulator|setting|text adventure|game|dungeon|isekai|sandbox|open world/.test(x)); if (tw.length) { world += 2; why.push('tagged ' + tw.slice(0, 3).join(', ')); }
  if (tags.some(x => /multiple|group|harem|several/.test(x))) { group += 2; why.push('tagged as several characters'); }
  if (/\{\{char\}\}\s+(is|will be|acts? as|plays?|serves as)\s+(the |a |an )?(narrator|game ?master|gm|dungeon master|storyteller|world|system|simulator|setting)/i.test(t) || /\b(you are|act as) (the|a) (narrator|game ?master|storyteller)\b/i.test(t)) { world += 3; why.push('the card is a narrator, not a person'); }
  if (/\b(world|academy|kingdom|empire|city|simulator|rpg|isekai|realm|guild|dungeon|island|town|school)\b/i.test(c.name || '')) { world += 1; why.push('the name is a place'); }
  if (book.length >= 8) { world += 1; why.push(`${book.length} lorebook entries`); }
  const people = (t.match(/(^|\n)\s*(\[?character\(|name\s*[:=])/gi) || []).length; if (people >= 2) { group += 2; why.push(`${people} character profiles inside`); }
  const kind = world >= 3 && world >= group ? 'world' : group >= 2 ? 'group' : 'character';
  return { kind, why: why.join('; ') || 'reads like one person', gender: /\b(he|him|his)\b/i.test(t) && !/\b(she|her)\b/i.test(t) ? 'male' : 'female', age: null, minor: false, setting: { name: '', genre: '', modern: true, summary: '' }, women: [], men: [] };
}
async function impIdentify(c, meta) {
  const g = impGuess(c, meta), book = impBook(c);
  const j = await strictJSON('You sort roleplay character cards for an adult anime game. Many online cards are not one character: some are a narrator or game master, a whole world, a simulator, or several characters together. One JSON object only. Never use double quotes inside strings.',
    `Card name: ${c.name}\nTags: ${(meta.tags || c.tags || []).slice(0, 25).join(', ') || '-'}\nTagline: ${meta.tagline || c.creator_notes || '-'}\nClues found: ${g.why}\n\nCard text:\n${impText(c).slice(0, 5500)}\n` +
    (book.length ? `\nLorebook (${book.length} entries): ${book.slice(0, 25).map(e => `${(e.keys || e.key || []).slice?.(0, 2).join('/') || e.comment || ''}: ${String(e.content || '').slice(0, 120)}`).join(' | ')}\n` : '') +
    `\nDecide what this card is:\n- "character": ONE specific person the user talks to, even if she lives in a rich setting.\n- "world": {{char}} is a narrator, game master, system or simulator, or the card mainly describes a place or setting with many people.\n- "group": several specific named characters the user meets together (sisters, a party, a harem), no narrator.\n` +
    `Return {"kind":"character|world|group","why":"one short sentence","gender":"for one character: female|male|other; else none","age":25,"minor":false,"setting":{"name":"the world or place name, or empty","genre":"short genre","modern":true,"summary":"2-3 sentences about the setting"},"women":[{"name":"","age":25,"role":"","look":"8-14 words: hair, eyes, body, clothes","personality":"8-14 words"}],"men":["names of male characters"]}\n` +
    `age: her age if the card says it or implies it, else null. minor: true if the card makes the character (or any listed woman) under 18 or childlike. modern: true if people have smartphones. women: every named woman the card describes (for "character" just her), max 10.`,
    1100, 0.3, j => /character|world|group/.test(j.kind));
  j.women = (Array.isArray(j.women) ? j.women : []).filter(w => w?.name).slice(0, 10); j.men = Array.isArray(j.men) ? j.men : []; j.setting ||= {};
  j.why = [j.why, g.why !== 'reads like one person' ? `clues: ${g.why}` : ''].filter(Boolean).join(' · ');
  return j;
}
const impAdult = (w) => !(w.minor || (+w.age && +w.age < 18) || (typeof isMinor === 'function' && isMinor({ ...w, age: +w.age || 0 })));

// ----- review -----
function impReview() {
  const { card: c, image, meta = {} } = IMP.got, i = IMP.info, k = IMP.kind, book = impBook(c);
  const women = i.women.filter(impAdult), dropped = i.women.filter(w => !impAdult(w));
  const man = k === 'character' && /^m/i.test(i.gender || ''), young = k === 'character' && (i.minor || (+i.age && +i.age < 18));
  const KIND = { character: ['💗', 'One girl', 'Becomes her own card: you chat with her, she gets a look profile, our art chain, texts, dates, perks'], world: ['🌍', 'A world', 'Becomes a NIGHTDECK world: regions, factions, lorebook, its women as people you can meet, stories, banners'], group: ['👯', 'Several girls', 'Becomes a world built around them, and each girl gets her own card'] };
  const blocked = young ? 'This card makes her under 18 or childlike. NIGHTDECK only has adult characters, so she cannot be imported.' : man ? 'This card is a man. NIGHTDECK gives cards only to women. You can import it as a world instead: he stays a character in its stories.' : '';
  sheet(`<div class="imphead">${image ? `<img src="${image}">` : '<div class="ini">📄</div>'}<div><h3>${esc(c.name || 'Untitled')}</h3><small class="hint">${esc(meta.source || '')}${meta.creator ? ' · by ' + esc(meta.creator) : ''} · ~${impTokens(c).toLocaleString()} tokens${book.length ? ` · ${book.length} lorebook entries` : ''}${(c.alternate_greetings || []).length ? ` · ${c.alternate_greetings.length + 1} greetings` : ''}</small>
      <p class="hint">${esc(meta.tagline || String(c.creator_notes || '').slice(0, 160))}</p></div></div>
    <h4 class="hubsub">What it is</h4><p class="hint">Detected: <b>${KIND[i.kind][0]} ${KIND[i.kind][1]}</b>. ${esc(i.why || '')}</p>
    <div class="impkinds">${Object.entries(KIND).map(([id, [ic, n, d]]) => `<button class="impk ${k === id ? 'on' : ''}" data-ik="${id}"><b>${ic} ${n}</b><small>${d}</small></button>`).join('')}</div>
    ${k !== 'character' ? `<p class="hint">Women found: ${women.length ? women.map(w => `<b>${esc(w.name)}</b>${w.role ? ' (' + esc(w.role) + ')' : ''}`).join(', ') : 'none named (the world builder will create its own)'}${i.men.length ? ` · men (story characters only, no cards): ${esc(i.men.slice(0, 6).join(', '))}` : ''}${dropped.length ? ` · <span class="bad">left out, under 18: ${esc(dropped.map(w => w.name).join(', '))}</span>` : ''}</p>` : ''}
    ${blocked && k === 'character' ? `<p class="warnbox">${blocked}</p>` : ''}
    <div class="impopts">${k === 'character' ? `
      <label><input type="checkbox" id="ioRepaint" ${image ? '' : 'checked disabled'}> Repaint her in NIGHTDECK style (new face close-up; the original picture is kept in her gallery)</label>
      ${i.setting?.name || c.scenario ? `<label><input type="checkbox" id="ioWorld"> Also build her world${i.setting?.name ? ': ' + esc(i.setting.name) : ''} (regions, factions, lore, other people)</label>` : ''}
      <label><input type="checkbox" id="ioFill" checked> Then make what our features need (full body, Glimmer profile…)</label>`
    : `<label><input type="checkbox" id="ioCards" ${k === 'group' ? 'checked' : ''}> Make a full card + portrait for each woman now${women.length ? ` (${Math.min(women.length, 8)})` : ''}</label>
      <label><input type="checkbox" id="ioCover" ${image ? 'checked' : 'disabled'}> Use the card picture as the world cover</label>`}
    </div>
    <h4 class="hubsub">Art style</h4><div id="impArt"></div>
    <div class="row end"><button class="ghost" id="impBack">Back</button><button class="primary" id="impBuild" ${blocked && k === 'character' ? 'disabled' : ''}>${k === 'character' ? 'Import her' : 'Build the world'}</button></div>`);
  document.querySelectorAll('[data-ik]').forEach(b => b.onclick = () => { IMP.kind = b.dataset.ik; impReview(); });
  IMP.art ||= JSON.parse(JSON.stringify(S.artStyle || { model: S.style || 'anime' })); if (typeof artPicker === 'function') artPicker($('#impArt'), IMP.art, { title: 'Art style (type the card\'s game or look)' });
  $('#impBack').onclick = openImport;
  $('#impBuild').onclick = async () => {
    const o = { repaint: $('#ioRepaint')?.checked, world: $('#ioWorld')?.checked, fill: $('#ioFill')?.checked, cards: $('#ioCards')?.checked, cover: $('#ioCover')?.checked };
    sheet(`<h3>📥 Building ${esc(c.name)}</h3><div class="implog" id="impLog"></div>`, 'gen');
    const step = (t) => { const l = $('#impLog'); if (l) l.insertAdjacentHTML('beforeend', `<div>${esc(t)}</div>`); };
    try { if (IMP.kind === 'character') await impCharacter(c, image, i, o, step); else await impWorld(c, image, i, { ...o, women }, step); }
    catch (e) { step('⚠️ ' + e.message); $('#sheet').className = ''; }
  };
}

// ----- one girl -----
async function impCharacter(card, image, info, o, step) {
  const age = Math.max(20, +info.age || +card.extensions?.nightdeck?.age || 25);
  const data = JSON.parse(JSON.stringify(card)); delete data.avatar;
  data.extensions = { ...(data.extensions || {}), nightdeck: { ...(data.extensions?.nightdeck || {}), age, gender: 'female', artStyle: IMP.art || undefined, imported: { from: IMP.got.meta?.source || 'file', url: IMP.got.meta?.url || '', at: Date.now(), kind: 'character' } } };
  step('Saving her card…');
  const r = await fetch('/api/cards/save', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ data, avatar: image || null }) }).then(r => r.json()); if (r.error) throw new Error(r.error);
  await loadChars(); let c = chars.find(x => x.file === r.file); if (!c) throw new Error('saved, but the card did not load');
  step('Writing her look profile (age, body, hair, outfit)…'); await aiLook(c).catch(e => step('  look: ' + e.message));
  if (IMP.art?.model) { S.charStyle = { ...(S.charStyle || {}), [c.file]: IMP.art.model }; saveSettings(); }
  if (o.repaint || !image) {
    step('Painting her face close-up in NIGHTDECK style…');
    if (image) addToGallery?.([{ kind: 'img', url: image, prompt: 'original card picture' }], c.file);
    const styleId = styleById(S.style).id, tags = await charTags(c);
    const res = await runImages({ pos: `${stylePos(styleId)}, solo, 1girl, ${typeof portraitClean === 'function' ? portraitClean(tags) : tags}, (close-up, portrait, head and shoulders, face focus:1.2), looking at viewer, detailed eyes, simple background`, neg: styleNeg(styleId) + ', ' + LOOK_NEG, w: 832, h: 1216, count: 1, style: styleId }, () => {});
    if (res[0]?.url) { const s2 = await fetch('/api/cards/save', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ data: c.data, avatar: res[0].url, file: c.file, overwrite: true }) }).then(r => r.json()); if (s2.error) step('  ' + s2.error); }
    await loadChars(); c = chars.find(x => x.file === r.file) || c;
  }
  if (o.world) {
    const w = await impWorld(card, null, { ...info, women: [] }, { cards: false, cover: false, women: [], her: c }, step, true);
    const d = JSON.parse(JSON.stringify(c.data)); d.extensions.nightdeck.world = w.id;
    await fetch('/api/cards/save', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ data: d, file: c.file, overwrite: true }) }); await loadChars(); c = chars.find(x => x.file === r.file) || c;
  }
  step(`✓ ${c.name} is in. Chats, texts, dates, gifts and perks all work with her.`); toast(`📥 ${c.name} imported`);
  $('#sheet').className = '';
  setTimeout(async () => { if (o.fill && typeof openFillSheet === 'function') await openFillSheet(c); else { closeSheet(); openChar(c); } }, 900);
}

// ----- a world (or several girls) -----
async function impWorld(card, image, info, o, step, quiet = false) {
  const name0 = info.setting?.name || card.name;
  step('Reading the setting…');
  const src = impMac(impText(card), card.name).slice(0, 6000), book = impBook(card);
  const base = await strictJSON('You turn roleplay cards into a world bible for an adult anime RPG. All characters are adults. One JSON object only. Never use double quotes inside strings.',
    `Card: ${card.name}\n${src}\n${book.length ? 'Lorebook: ' + book.slice(0, 30).map(e => impMac(String(e.content || ''), card.name).slice(0, 200)).join(' | ').slice(0, 3000) : ''}\n\n` +
    `Write the world this card takes place in. Keep its own names for places, groups and rules. Return {"name":"${name0 ? 'the world name (e.g. ' + name0.replace(/"/g, '') + ')' : 'world name'}","tagline":"one punchy line","tone":"3-5 words","genre":"short genre","lore":"150-220 words: how this world works, daily life, what is going wrong now. Use the card's names."}`,
    900, 0.5, j => j.name && j.lore);
  const g = await aiWorld(base.lore, base.genre || info.setting?.genre || '', (t) => step('World builder ' + t), { name: base.name, tagline: base.tagline, tone: base.tone, lore: base.lore });
  if (IMP.art?.tags && g.art) g.art.style = `${IMP.art.tags}, ${g.art.style || ''}`.slice(0, 300);
  // the card's own people come first; the builder's extra people stay as background
  const own = (o.women || []).map(w => ({ name: w.name, gender: 'female', age: +w.age || undefined, role: w.role || '', look: w.look || '', personality: w.personality || '', want: '', secret: '', faction: '', home: '', sketch: true, fromCard: true }));
  if (o.her) own.unshift({ name: o.her.name, gender: 'female', role: info.women?.[0]?.role || 'the girl this world was imported with', look: '', personality: '', file: o.her.file, sketch: false, fromCard: true });
  const men = (info.men || []).slice(0, 6).map(n => ({ name: String(n), gender: 'male', role: 'from the card', sketch: true, fromCard: true }));
  const taken = new Set([...own, ...men].map(n => n.name.toLowerCase()));
  const npcs = [...own, ...men, ...(g.npcs || []).filter(n => !taken.has(String(n.name).toLowerCase())).map(n => ({ ...n, sketch: true }))];
  const lb = book.slice(0, 60).map(e => ({ title: String(e.comment || e.name || (e.keys || e.key || [])[0] || 'Entry').slice(0, 60), kind: 'other', keys: (e.keys || e.key || []).map(k => String(k).toLowerCase()).filter(k => k.length > 1).slice(0, 6), text: impMac(String(e.content || ''), card.name, 'the player').slice(0, 1200), fromCard: true }));
  const hook = card.first_mes ? impMac(card.first_mes, card.name, 'you').replace(/\s+/g, ' ').slice(0, 700) : '';
  let cover = null;
  if (o.cover && image) try { const { name } = await uploadToComfy(image, `world_${Date.now().toString(36)}.png`); cover = `/comfy/view?filename=${encodeURIComponent(name)}&type=input`; } catch (e) {}
  step('Saving the world…');
  const w = await putWorld({ ...worldExtras(g), name: g.name || base.name, tagline: g.tagline || base.tagline || '', tone: g.tone || base.tone || '', lore: g.lore || base.lore, genre: base.genre || '', regions: g.regions || [], factions: g.factions || [],
    start: { ...(g.start || {}), hook: hook || g.start?.hook || '' }, npcs, lorebook: [...lb, ...(g.lorebook || [])], cover, artStyle: IMP.art || null,
    ...(info.setting?.modern === true ? { device: { name: 'phone', how: '', images: true, video: true, modern: true } } : {}),
    imported: { from: IMP.got?.meta?.source || 'file', url: IMP.got?.meta?.url || '', at: Date.now(), card: card.name, kind: IMP.kind || 'world', phones: info.setting?.modern ?? null } });
  if (o.cards) {
    const list = npcs.filter(n => n.fromCard && n.gender === 'female' && !n.file).slice(0, 8);
    for (const [k, n] of list.entries()) { step(`Card ${k + 1}/${list.length}: ${n.name}`); try { await makeFullCharacter(w, n, true, (t) => step('  ' + t)); } catch (e) { step(`  ${n.name}: ${e.message}`); } }
  }
  if (quiet) { step(`✓ Her world "${w.name}" is ready`); return w; }
  step(`✓ "${w.name}" is ready: ${w.regions.length} regions, ${w.factions.length} factions, ${npcs.filter(n => n.gender === 'female').length} women, ${w.lorebook.length} lore entries.`);
  toast(`🌍 ${w.name} imported`); $('#sheet').className = '';
  if (typeof listWorlds === 'function') await listWorlds();
  setTimeout(() => { if (typeof worldHub === 'function') worldHub(w); }, 1200);
  return w;
}

// entry points: the ＋ next to Characters and the Make tab
(function () {
  const inp = document.getElementById('importCard'); if (inp) inp.onchange = (e) => { impFromFile(e.target.files[0]); e.target.value = ''; };
  const lab = inp?.closest('label'); if (lab) { lab.title = 'Import a card: link (chub.ai) or file'; lab.onclick = (e) => { if (e.target === inp) return; e.preventDefault(); openImport(); }; }
  const ct = document.querySelector('.crtype'); if (ct && !document.getElementById('mkImport')) { const b = document.createElement('button'); b.id = 'mkImport'; b.textContent = '📥 Import'; b.onclick = openImport; ct.prepend(b); }
})();

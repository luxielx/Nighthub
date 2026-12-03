// ---------- Story Studio: brief -> AI baseline (you check it) -> writers' room (background) -> art -> play ----------
// Stories live apart from worlds: a world can hold many stories.
const ST = { list: [], cur: null, rp: null, poll: null };
const LENGTHS = [[4, 'Short · 4 episodes (~30 min to build)'], [6, '6 episodes'], [8, '8 episodes'], [10, 'Season · 10 episodes (~1.5 h)'], [12, '12 episodes'], [16, '16 episodes'], [20, 'Epic · 20 episodes (3 h+)']];
const STAGE_ORDER = [['concept', 'Concept'], ['outline', 'Season outline'], ['cast', 'Cast'], ['foes', 'Enemies & bosses'], ['episodes', 'Episodes'], ['tableread', 'Table read'], ['artdir', 'Art direction'], ['assets', 'Art'], ['done', 'Ready']];
const stApi = (p = '', o) => fetch('/api/stories' + p, o).then(r => r.json());
const stPut = (id, b) => stApi('/' + id, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) });
async function listStories() { try { ST.list = await stApi(); } catch (e) { ST.list = []; } return ST.list; }

async function openStudio(id = null) {
  show('create'); crType('story');
  clearInterval(ST.poll); ST.poll = null;
  if (id) ST.cur = await stApi('/' + id); else ST.cur = null;
  renderStudio();
}
function studioBox() { return $('#storyEd'); }
async function renderStudio() {
  const box = studioBox(); if (!box) return;
  clearInterval(ST.poll); ST.poll = null;
  const s = ST.cur;
  if (!s) return renderStoryList();
  if (s.status === 'draft') return renderBrief();
  return renderProgress();
}

// ----- list -----
async function renderStoryList() {
  await listStories();
  studioBox().innerHTML = `<div class="panel"><h2>// STORIES <small>a writers' room plans the plot, checks it, then paints it · you stay free in play</small></h2>
    <div class="stylelist">${ST.list.map(x => `<div class="stylerow" data-sopen="${x.id}" style="cursor:pointer"><div><b>${esc(x.title || 'Untitled')}</b> ${statusPill(x)}<p class="hint">${esc(x.logline || '')}</p></div><div class="sr">${x.cover ? `<img src="${x.cover}" style="width:52px;height:74px;object-fit:cover;border-radius:8px">` : ''}</div></div>`).join('') || '<p class="hint">No stories yet.</p>'}</div>
    <div class="row end"><button class="ghost" id="stAfk">🌙 AFK mode</button><button class="primary" id="stNew">＋ New story</button></div></div>`;
  document.querySelectorAll('[data-sopen]').forEach(x => x.onclick = () => openStudio(x.dataset.sopen));
  $('#stAfk').onclick = () => openAfkSheet();
  $('#stNew').onclick = () => { ST.cur = { status: 'draft', episodes: 10, protagonist: { name: S.user }, art: { style: S.style || 'anime', full: true, face: addonOk('face') } }; renderBrief(); };
}
function statusPill(x) {
  const m = { draft: ['📝 Draft', ''], queued: ['⏳ Queued', ''], writing: [`✍ Writing ${x.progress?.pct ?? 0}%`, 'warn'], painting: [`🎨 Painting ${x.progress?.pct ?? 0}%`, 'warn'], paused: [`⏸ Paused ${x.progress?.pct ?? 0}%`, ''], shelved: [`💤 Not in queue ${x.progress?.pct ?? 0}%`, ''], error: ['⚠ Stopped', 'bad'], ready: ['✓ Ready', 'ok'] }[x.status] || [x.status, ''];
  return `<span class="pill ${m[1]}">${m[0]}${x.playable && x.status !== 'ready' ? ' · playable' : ''}</span>`;
}

// ----- brief + baseline -----
async function renderBrief() {
  const s = ST.cur; await listWorlds();
  const w = s.worldId ? await getWorld(s.worldId).catch(() => null) : null;
  ST.rp = rolePicker('st', () => ST.w, s.protagonist?.role || null); ST.w = w;
  const base = s.title ? s : null;
  studioBox().innerHTML = `<div class="panel"><h2>// 1 · THE BRIEF</h2>
      <label class="glabel">World<select id="stWorld"><option value="">— pick a world —</option>${WORLDS.map(x => `<option value="${x.id}" ${x.id === s.worldId ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}<option value="__new">🌍 Build a new world first…</option></select></label>
      ${w ? `<p class="hint">${esc(w.tagline || '')} · ${(w.regions || []).length} regions · ${(w.lorebook || []).length} lore entries</p>` : ''}
      <label class="glabel">Your idea <small class="hint">optional: a twist, a relationship, a genre, a feeling. Empty = surprise me</small><textarea id="stIdea" rows="2" placeholder="e.g. I'm a debt collector who falls for the woman I'm sent to ruin; slow-burn, political, betrayals">${esc(s.idea || '')}</textarea></label>
      <div class="row wrap"><label class="glabel" style="flex:2;min-width:180px">Length<select id="stLen">${LENGTHS.map(([n, t]) => `<option value="${n}" ${n === (+s.episodes || 10) ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
        <label class="glabel" style="flex:2;min-width:180px">Tone<input id="stTone" value="${esc(s.tone || '')}" placeholder="e.g. dark, romantic, witty"></label></div></div>
    <div class="panel"><h2>// 2 · YOU <small>the story is written around this character</small></h2>
      <label class="glabel">Name<input id="stName" value="${esc(s.protagonist?.name || S.user)}"></label>
      ${ST.rp.html}
      <label class="glabel">Your past <small class="hint">optional: the writers will use it (an old debt, a lost sister, a crime)</small><textarea id="stPast" rows="2">${esc(s.protagonist?.past || '')}</textarea></label></div>
    <div class="panel"><h2>// 3 · BASELINE <small>check this before the full story is written</small></h2>
      <div class="row wrap"><button class="primary" id="stSuggest">✨ ${base ? 'Another take' : 'Suggest a baseline'}</button><span class="hint" id="stSt"></span></div>
      <div id="stBase">${base ? baselineForm(s) : '<p class="hint">The AI proposes a title, premise, the three acts and the main cast. You can edit everything or ask for changes.</p>'}</div></div>
    <div class="panel"><h2>// 4 · ART</h2>
      <div class="row wrap"><label class="glabel" style="flex:1;min-width:180px">Style<select id="stStyle">${styleOptions(s.art?.style || S.style)}</select></label>
        <label class="glabel" style="flex:1;min-width:180px">💠 Stellar Jade<select id="stEco"><option value="on" ${s.economy === false ? '' : 'selected'}>On: earn jade by playing, warp for the cast</option><option value="off" ${s.economy === false ? 'selected' : ''}>Off</option></select></label>
        <label class="glabel" style="flex:1;min-width:180px">Amount<select id="stArt"><option value="full" ${s.art?.skip ? '' : 'selected'}>Full: portraits, expressions, places, enemies, title cards</option><option value="none" ${s.art?.skip ? 'selected' : ''}>No art (text only)</option></select></label>
        <label class="row" style="gap:6px;align-self:flex-end;margin-bottom:8px"><input type="checkbox" id="stCg" ${s.art?.cg ? 'checked' : ''}> Scene art too <small class="hint">(2 per episode, slow)</small></label></div>
      <p class="hint">${addonOk('face') ? '✓ Same face in every picture (face reference add-on installed).' : 'Tip: install the Face add-on (Settings → Add-ons) so characters keep the same face in every picture.'}</p></div>
    <div class="row end" style="margin:10px 0 40px"><button class="ghost" id="stBack">← Stories</button>${s.id ? '<button class="ghost danger" id="stDel">🗑 Delete</button>' : ''}<button class="primary" id="stWrite" ${base ? '' : 'disabled'}>✍ Write the full story</button></div>`;
  ST.rp.bind();
  $('#stWorld').onchange = async () => { const v = $('#stWorld').value; readBrief(); if (v === '__new') { crType('world'); openWorldEditor(null, false); return; } s.worldId = v || null; renderBrief(); };
  $('#stBack').onclick = () => { readBrief(); ST.cur = null; renderStudio(); };
  const del = $('#stDel'); if (del) del.onclick = () => deleteStory(s, del);
  $('#stSuggest').onclick = () => suggestBaseline();
  bindBaseline();
  $('#stWrite').onclick = () => writeStory();
}
function baselineForm(s) {
  return `<label class="glabel">Title<input id="sb_title" value="${esc(s.title || '')}"></label>
    <label class="glabel">Logline<input id="sb_logline" value="${esc(s.logline || '')}"></label>
    <label class="glabel">Premise<textarea id="sb_premise" rows="4">${esc(s.premise || '')}</textarea></label>
    <label class="glabel">Central question<input id="sb_question" value="${esc(s.question || '')}"></label>
    ${[0, 1, 2].map(i => `<label class="glabel">Act ${i + 1}<textarea data-sbact="${i}" rows="2">${esc((s.acts || [])[i] || '')}</textarea></label>`).join('')}
    <label class="glabel">Main cast</label>
    <div class="stylelist">${(s.cast || []).map((c, i) => `<div class="stylerow"><div style="flex:1"><div class="row wrap"><input data-sbc="name" data-i="${i}" value="${esc(c.name)}" placeholder="name" style="flex:1;min-width:120px"><input data-sbc="role" data-i="${i}" value="${esc(c.role)}" placeholder="role" style="flex:1;min-width:120px"></div>
      <input data-sbc="hook" data-i="${i}" value="${esc(c.hook)}" placeholder="one line: why they matter" style="margin-top:6px"></div><div class="sr"><button class="ghost sm" data-sbx="${i}">✕</button></div></div>`).join('')}</div>
    <div class="row wrap"><button class="ghost sm" id="sbAddC">＋ Character</button></div>
    <label class="glabel" style="margin-top:10px">Ask for changes <small class="hint">e.g. "make the rival a woman", "less war, more intrigue", "act 2 should end with a betrayal"</small></label>
    <div class="row"><input id="sbAdjust" style="flex:1" placeholder="what to change…"><button class="ghost" id="sbApply">↻ Apply</button></div>`;
}
function bindBaseline() {
  const s = ST.cur;
  document.querySelectorAll('[data-sbx]').forEach(b => b.onclick = () => { readBrief(); s.cast.splice(+b.dataset.sbx, 1); $('#stBase').innerHTML = baselineForm(s); bindBaseline(); });
  const add = $('#sbAddC'); if (add) add.onclick = () => { readBrief(); (s.cast ||= []).push({ name: '', role: '', hook: '' }); $('#stBase').innerHTML = baselineForm(s); bindBaseline(); };
  const ap = $('#sbApply'); if (ap) ap.onclick = () => { const t = $('#sbAdjust').value.trim(); if (!t) return toast('Write what to change'); suggestBaseline(t); };
}
function readBrief() {
  const s = ST.cur; if (!s || !$('#stLen')) return s;
  s.idea = $('#stIdea').value.trim(); s.episodes = +$('#stLen').value; s.tone = $('#stTone').value.trim() || s.tone;
  s.protagonist = { name: $('#stName').value.trim() || S.user, role: ST.rp.read() || s.protagonist?.role || null, past: $('#stPast').value.trim() };
  s.economy = $('#stEco').value !== 'off';
  s.art = { style: $('#stStyle').value, skip: $('#stArt').value === 'none', full: $('#stArt').value === 'full', cg: !!$('#stCg')?.checked, face: addonOk('face'), pos: stylePos($('#stStyle').value), neg: styleNeg($('#stStyle').value) };
  if ($('#sb_title')) {
    s.title = $('#sb_title').value.trim(); s.logline = $('#sb_logline').value.trim(); s.premise = $('#sb_premise').value.trim(); s.question = $('#sb_question').value.trim();
    s.acts = [...document.querySelectorAll('[data-sbact]')].map(x => x.value.trim());
    document.querySelectorAll('[data-sbc]').forEach(x => { const c = s.cast[+x.dataset.i]; if (c) c[x.dataset.sbc] = x.value.trim(); });
    s.cast = (s.cast || []).filter(c => c.name);
  }
  return s;
}
// the AI baseline pitch (used by the Studio and by AFK mode)
async function aiBaseline(s, w, me, adjust = '') {
  const j = await aiBaseline0(s, w, me, adjust);
  // the story centres on women: keep at most 2 men in the pitch (the model likes to reuse male faction leaders)
  const isMan = (c) => /^m(ale)?$|^man$/i.test(String(c?.gender || (w.npcs || []).find(n => n.name === c?.name)?.gender || '').trim());
  let men = 0; if (Array.isArray(j.cast)) j.cast = j.cast.filter(c => !isMan(c) || ++men <= 2);
  return j;
}
async function aiBaseline0(s, w, me, adjust = '') {
  const prev = adjust && s.title ? `\nCURRENT BASELINE: ${JSON.stringify({ title: s.title, logline: s.logline, premise: s.premise, question: s.question, tone: s.tone, acts: s.acts, cast: s.cast })}\nThe player wants these changes: ${adjust}\nKeep what works, change what was asked.` : '';
  return strictJSON(`You are the head writer pitching an anime-style interactive story (like a gripping Korean webnovel or a seasonal anime) to the player who will star in it. The player is the protagonist and stays free; the plot is what the world pushes toward. ${CLICHE} One JSON object only. Never use double quotes inside strings.`,
      `World: ${w.name}. ${w.tagline || ''}\nLore: ${(w.lore || '').slice(0, 700)}\nConflict: ${w.conflict || '-'}\nRegions: ${(w.regions || []).map(r => r.name).join(', ')}\nFactions: ${(w.factions || []).map(f => f.name + ': ' + (f.desc || '').slice(0, 60)).join(' | ')}\nKnown people: ${(w.npcs || []).slice(0, 12).map(n => n.name + ' (' + [n.gender, n.role].filter(Boolean).join(', ') + ')').join(', ')}\n\n` +
      `Protagonist: ${s.protagonist.name} (a man: he/him; never write him as a woman), ${me.name}. ${typeof roleText === "function" ? roleText(me) : me.concept}${s.protagonist.past ? ' Past: ' + s.protagonist.past : ''}\nPlayer's idea: ${s.idea || '(surprise me)'}\nTone wanted: ${s.tone || 'any'}\nLength: ${s.episodes} episodes${prev}\n\n` +
      `Return {"title":"","logline":"one sentence hook","premise":"90-140 words: the situation, what the protagonist wants, what stands in the way, why now","question":"the central dramatic question","tone":"3-5 words",` +
      `"acts":["act 1 in one or two sentences","act 2 (escalation, no spoilers of the final twist)","act 3 (the direction of the climax, not the ending)"],"cast":[{"name":"","gender":"female|male","role":"","hook":"one line: why they matter to the protagonist"}]}\n` +
      `4-6 cast members besides the protagonist (never list the protagonist; use some known people of the world), all adults, no two with the same name. The story centres on women: at least 4 cast members are women; at most 2 men, as rivals, villains or side figures. The title must be new: never the world's name. Tie the plot to the protagonist's past if given.`, 1300, adjust ? 0.8 : 0.95, j => j.title && j.premise && Array.isArray(j.acts));
}
async function suggestBaseline(adjust = '') {
  const s = readBrief(), w = ST.w; if (!w) return toast('Pick a world first');
  const b = $('#stSuggest'), st = (t) => { const e = $('#stSt'); if (e) e.textContent = t; }; b.disabled = true; st(adjust ? 'Reworking the baseline…' : 'The head writer is pitching an idea… (~30 s)');
  try {
    let me = s.protagonist.role; if (!me) { me = await ST.rp.get(); s.protagonist.role = me; }
    const j = await aiBaseline(s, w, me, adjust);
    Object.assign(s, { title: j.title, logline: j.logline || '', premise: j.premise, question: j.question || '', tone: j.tone || s.tone, acts: j.acts.slice(0, 3), cast: (j.cast || []).filter(c => c?.name && !isMinor(c) && c.name.toLowerCase() !== s.protagonist.name.toLowerCase() && !/protagonist|the player/i.test(c.role || '')).slice(0, 6) });
    await saveDraft();
    st(''); $('#stBase').innerHTML = baselineForm(s); bindBaseline(); $('#stWrite').disabled = false; b.textContent = '✨ Another take';
  } catch (e) { st('⚠️ ' + e.message); }
  b.disabled = false;
}
async function saveDraft() {
  const s = ST.cur, body = { title: s.title, logline: s.logline, premise: s.premise, question: s.question, tone: s.tone, acts: s.acts, cast: s.cast, episodes: s.episodes, protagonist: s.protagonist, art: s.art, artStyle: s.artStyle || null, worldId: s.worldId, idea: s.idea, economy: s.economy !== false };
  if (!s.id) { const r = await stApi('', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); s.id = r.id; }
  else await stPut(s.id, body);
}
async function writeStory() {
  const s = readBrief();
  if (!s.worldId) return toast('Pick a world first'); if (!s.title || !s.premise) return toast('Make a baseline first');
  const b = $('#stWrite'); b.disabled = true;
  if (!s.protagonist.role) { b.textContent = 'Creating your character…'; try { s.protagonist.role = await ST.rp.get(); } catch (e) { b.disabled = false; b.textContent = '✍ Write the full story'; return toast('⚠️ ' + e.message); } }
  await saveDraft();
  await stApi(`/${s.id}/start`, { method: 'POST' });
  toast('✍ The writers\' room is at work. You can keep playing; it waits while you chat.');
  ST.cur = await stApi('/' + s.id); renderStudio(); renderDeckStories();
}
async function deleteStory(s, btn) {
  if (btn.dataset.armed !== '1') { btn.dataset.armed = '1'; btn.textContent = 'Really delete? Tap again'; return; }
  if (s.id) await stApi('/' + s.id, { method: 'DELETE' });
  toast('Story moved to trash'); ST.cur = null; renderStudio(); renderDeckStories();
}

// ----- progress / ready (spoiler-free) -----
function renderProgress() {
  const s = ST.cur, stage = s.progress?.stage || 'concept', si = STAGE_ORDER.findIndex(x => x[0] === stage), running = ['writing', 'painting', 'queued'].includes(s.status);
  studioBox().innerHTML = `<div class="panel stprog">
      ${s.cover ? `<img class="stcover" src="${s.cover}">` : ''}
      <h2>${esc(s.title)} ${statusPill(s)}</h2><p class="hint">${esc(s.logline || '')}</p>
      <div class="pbar big"><i style="width:${s.progress?.pct || 0}%"></i></div>
      <p><b>${esc(s.progress?.label || '')}</b></p>
      <div class="ststages">${STAGE_ORDER.map(([k, n], i) => `<span class="${i < si || s.status === 'ready' ? 'done' : i === si ? 'now' : ''}">${i < si || s.status === 'ready' ? '✓' : i === si ? '●' : '○'} ${n}</span>`).join('')}</div>
      ${s.error ? `<p class="err">⚠ ${esc(s.error)}</p>` : ''}
      ${s.review?.avg ? `<p class="hint">Editor's final score: <b>${s.review.avg.toFixed(1)}/5</b></p>` : ''}
      <details><summary class="hint">Writers' room log (spoiler-free)</summary><div class="stlog">${(s.log || []).slice().reverse().map(l => `<div><small>${new Date(l.t).toLocaleTimeString()}</small> ${esc(l.msg)}</div>`).join('')}</div></details>
    </div>
    <div class="row wrap end" style="margin:10px 0 40px">
      <button class="ghost" id="stBack">← Stories</button>
      <button class="ghost danger" id="stDel">🗑 Delete</button>
      <button class="ghost" id="stPeek">👁 Peek (spoilers)</button>
      ${s.status === 'ready' ? '<button class="ghost" id="stRedoArt">🎨 Redo art</button>' : ''}
      ${running ? '<button class="ghost" id="stPause">⏸ Pause</button>' : s.status !== 'ready' ? '<button class="ghost" id="stResume">▶ Resume</button>' : ''}
      ${s.playable ? '<button class="ghost" id="stClone">🔁 Clone</button>' : ''}
      ${s.playable ? '<button class="primary" id="stPlay">▶ Play</button>' : ''}</div>`;
  $('#stBack').onclick = () => { ST.cur = null; renderStudio(); };
  $('#stDel').onclick = () => deleteStory(s, $('#stDel'));
  $('#stPeek').onclick = () => peekStory(s);
  const pa = $('#stPause'); if (pa) pa.onclick = async () => { await stApi(`/${s.id}/pause`, { method: 'POST' }); toast('Pausing after the current step…'); };
  const re = $('#stResume'); if (re) re.onclick = async () => { await stApi(`/${s.id}/start`, { method: 'POST' }); refreshStudio(); };
  const ra = $('#stRedoArt'); if (ra) ra.onclick = async () => { if (ra.dataset.armed !== '1') { ra.dataset.armed = '1'; ra.textContent = 'Repaint everything? Tap again'; return; } await stApi(`/${s.id}/rewrite`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ stage: 'artdir' }) }); refreshStudio(); };
  const pl = $('#stPlay'); if (pl) pl.onclick = () => startStory(s.id);
  const cl = $('#stClone'); if (cl) cl.onclick = () => cloneStory(s);
  if (running) ST.poll = setInterval(refreshStudio, 4000);
}
async function refreshStudio() {
  const box = $('#storyEd'); if (!ST.cur?.id || !box || box.hidden || !box.offsetParent) { clearInterval(ST.poll); ST.poll = null; return; }
  const open = document.querySelector('.stprog details')?.open;
  ST.cur = await stApi('/' + ST.cur.id).catch(() => ST.cur); renderStudio();
  if (open) { const d = document.querySelector('.stprog details'); if (d) d.open = true; }
}
async function peekStory(s) {
  sheet(`<h3>👁 Peek behind the curtain</h3><p class="hint">This shows the whole plan: twists, secrets and endings. It can spoil the story for you.</p><div class="row end"><button class="ghost" id="pkNo">Keep it a surprise</button><button class="primary" id="pkYes">Show me</button></div>`);
  $('#pkNo').onclick = closeSheet;
  $('#pkYes').onclick = async () => {
    const { bible = {}, assets = {} } = await stApi(`/${s.id}/bible`);
    const c = bible.concept || {};
    sheet(`<h3>📖 ${esc(s.title)}</h3>
      ${c.logline ? `<p><b>${esc(c.logline)}</b></p><p class="hint">Theme: ${esc(c.theme || '')} · Antagonist: ${esc(c.antagonist?.name || '')}, wants ${esc(c.antagonist?.want || '')}</p>
      <p class="hint">Endings: ${(c.endings || []).map(e => `<b>${esc(e.name)}</b> (${esc(e.condition || '')})`).join(' · ')}</p>
      <p class="hint">Mysteries: ${(c.mysteries || []).map(m => `${esc(m.secret)} <small>(ep ${m.reveal_ep})</small>`).join(' · ')}</p>` : ''}
      ${(bible.episodes || bible.outline || []).map(e => e ? `<details><summary><b>Ep ${e.n} · ${esc(e.title || '')}</b> ${e.score ? `<small>${(+e.score).toFixed(1)}/5</small>` : ''}</summary>
        ${assets.cards?.[e.n] ? `<img src="${assets.cards[e.n]}" style="width:100%;border-radius:10px;margin:6px 0">` : ''}
        <p class="hint">${esc(e.opening || e.summary || '')}</p>${(e.beats || []).map((b, i) => `<div><small>${i + 1}.</small> ${esc(b.step)}</div>`).join('')}
        ${e.choice?.question ? `<p class="hint">Choice: ${esc(e.choice.question)}</p>` : ''}<p class="hint">Cliffhanger: ${esc(e.cliffhanger || '')}</p></details>` : '').join('')}
      ${(bible.cast || []).length ? `<h3 style="margin-top:12px">Cast</h3><div class="stylelist">${bible.cast.map(c => `<div class="stylerow"><div>${c.portrait ? `<img src="${c.portrait}" style="width:44px;height:44px;border-radius:50%;object-fit:cover;float:left;margin-right:8px">` : ''}<b>${esc(c.name)}</b> <small>${esc(c.role || '')} · ${esc(c.importance || '')}${c.kit ? ' · ' + esc(c.kit.element || '') + ' ' + esc(c.kit.class || '') : ''}</small>
        <p class="hint">${esc(c.personality || '')}</p>${c.secret ? `<p class="hint">🔒 ${esc(c.secret)}</p>` : ''}</div></div>`).join('')}</div>` : ''}
      ${(assets.gallery || []).length ? `<h3 style="margin-top:12px">Scene art</h3><div class="row wrap">${assets.gallery.map(g => `<img src="${g.url}" style="width:31%;border-radius:8px">`).join('')}</div>` : ''}
      <div class="row end"><button class="primary" id="pkClose">Close</button></div>`);
    $('#pkClose').onclick = closeSheet;
  };
}

// ----- Deck row -----
async function renderDeckStories() {
  const box = $('#deckStories'); if (!box) return;
  await listStories();
  box.innerHTML = ST.list.map(x => `<div class="dchar scard" data-sid="${x.id}">${x.cover ? `<img src="${x.cover}">` : '<div class="ini">📖</div>'}<b>${esc(x.title || 'Untitled')}</b><small>${statusPill(x)}</small></div>`).join('')
    + `<div class="dchar add" data-newstory><div class="ini">＋</div><b>New story</b><small>Writers' room</small></div>`;
  box.querySelectorAll('[data-sid]').forEach(el => el.onclick = () => storyMenu(ST.list.find(x => x.id === el.dataset.sid)));
  box.querySelector('[data-newstory]').onclick = () => { openStudio(null).then(() => $('#stNew')?.click()); };
}
function storyMenu(x) {
  const plays = chars.filter(c => c.data?.extensions?.nightdeck?.rpg?.story === x.id);
  sheet(`<h3>📖 ${esc(x.title)}</h3><p class="hint">${esc(x.logline || '')}</p>
    <div class="pwrlist">
      ${x.playable ? '<button class="pwr" id="smPlay"><b>▶ New playthrough</b></button>' : ''}
      ${plays.map(c => `<button class="pwr" data-splay="${c.file}"><b>💬 Continue: ${esc(c.name)}</b><small>${esc(c.data?.extensions?.nightdeck?.rpg?.role?.name || '')}</small></button>`).join('')}
      ${x.status === 'ready' || x.playable ? '<button class="pwr" id="smWarp"><b>💠 Warp</b><small>Recruit the cast with Stellar Jade</small></button>' : ''}
      <button class="pwr" id="smOpen"><b>${x.status === 'draft' ? '📝 Continue the brief' : '📊 Writers\' room'}</b></button>
      ${x.playable ? '<button class="pwr" id="smClone"><b>🔁 Clone story</b><small>A fresh copy to replay from episode 1, maybe as another hero</small></button>' : ''}
    </div>`);
  const pl = $('#smPlay'); if (pl) pl.onclick = () => { closeSheet(); startStory(x.id); };
  document.querySelectorAll('[data-splay]').forEach(b => b.onclick = () => { closeSheet(); openChar(chars.find(c => c.file === b.dataset.splay)); });
  $('#smOpen').onclick = () => { closeSheet(); openStudio(x.id); };
  const sw = $('#smWarp'); if (sw) sw.onclick = () => { closeSheet(); openWarp('story:' + x.id); };
  const sc = $('#smClone'); if (sc) sc.onclick = () => cloneStory(x);
}

// ----- start a playthrough -----
async function startStory(id) {
  toast('Opening episode 1…');
  const P = await stApi(`/${id}/play`), w = await getWorld(P.worldId).catch(() => null);
  if (!w) return toast('⚠️ The world of this story is missing');
  const e1 = P.episodes[0] || {}, me = P.protagonist?.role ? normRole({ ...P.protagonist.role, stats: P.protagonist.role.st, weapon: P.protagonist.role.gear?.[0], armor: P.protagonist.role.gear?.[1], move: { ...P.protagonist.role.move, name: P.protagonist.role.move?.n } }) : null;
  // cast cards join the world's roster so the existing systems (speech rows, portraits, voice) find them
  for (const c of P.cast) if (c.file && !(w.npcs || []).some(n => n.name === c.name)) (w.npcs ||= []).push({ name: c.name, role: c.role, file: c.file, sketch: false, story: id });
  await putWorld(w);
  const startMin = 8 * 60 + Math.floor(Math.random() * 480), seasonOff = Math.floor(Math.random() * 120), when = `${hhmm(startMin)}, ${period(startMin)[1]}, ${SEASONS[Math.floor(seasonOff / 30) % 4]}`;
  let opening = '';
  try { opening = await polishedScene(P, 1, `Write the opening scene of episode 1. Setting: ${e1.opening || ''} Time: ${when}. First beat (make it start happening, do not resolve it): ${e1.beats?.[0]?.step || ''}`, me); } catch (e) {}
  const pname = P.protagonist?.name || S.user;
  const file = 'Adventure_' + Date.now().toString(36) + '.json';
  const card = { spec: 'chara_card_v2', spec_version: '2.0', data: { name: `${P.title} · ${me?.name || pname}`, description: P.title, personality: '', scenario: w.lore || '', first_mes: opening.trim() || `*${e1.opening || 'The story begins.'}*`, tags: ['adventure', 'story'],
    extensions: { nightdeck: { cover: P.assets?.cover || null, rpg: { world: w.id, story: id, setting: `${w.name}: ${w.tagline}`, role: me, diff: w.rules?.diff || 'normal', companions: [], startMin, seasonOff } } } } };
  await fetch('/api/characters?file=' + encodeURIComponent(file), { method: 'POST', body: JSON.stringify(card) });
  await loadChars(); const c = chars.find(x => x.file === file); if (c) { await openChar(c); episodeCard(P, 1, 'start', true); }
}

// ----- 🔁 clone: the same written story (plan, cast, art) as a new entry, to replay it from the start or as another hero -----
async function cloneStory(x) {
  const full = await stApi('/' + x.id).catch(() => x), p = full.protagonist || {}, r = p.role || {};
  sheet(`<h3>🔁 Clone "${esc(x.title)}"</h3><p class="hint">A copy of the whole story: every episode, the cast and the pictures. Play it again from episode 1 with different choices, or as someone else. The original and its playthroughs stay as they are.</p>
    <label>Title<input id="clT" value="${esc(x.title + ' (replay)')}"></label>
    <label>Your name in it<input id="clN" value="${esc(p.name || '')}"></label>
    <label>Your role<input id="clR" value="${esc(r.name || '')}"></label>
    <label>Who you are (one line)<input id="clC" value="${esc(r.concept || '')}"></label>
    <div class="row end"><button class="ghost" id="clNo">Cancel</button><button class="primary" id="clGo">🔁 Clone</button></div>`);
  $('#clNo').onclick = closeSheet;
  $('#clGo').onclick = async () => {
    const body = { title: $('#clT').value.trim(), protagonist: { name: $('#clN').value.trim() || p.name, role: { name: $('#clR').value.trim() || r.name, concept: $('#clC').value.trim() || r.concept } } };
    const c = await stApi(`/${x.id}/clone`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(e => ({ error: e.message }));
    if (!c?.id) return toast('⚠️ ' + (c?.error || 'Could not clone'));
    closeSheet(); toast(`🔁 "${c.title}" is ready to play`); renderDeckStories(); if (ST.cur) { ST.cur = await stApi('/' + c.id); renderStudio(); }
  };
}

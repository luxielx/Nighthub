// ---------- ⏸ One queue for everything the AI does: see it, pause all of it (and get the GPU back), delete with everything that belongs ----------
const TASKS = { list: [], seq: 0, bg: 0, fg: 0 };
// what your own AI request is, for the queue list ("Rin is replying", "Texting Rin"…)
function fgLabel() { try { const t = [...TASKS.list].reverse().find(x => !x.bg); if (t) return t.label;
  if (typeof PHONE !== 'undefined' && PHONE.open && PHONE.file) return `Texting ${chars.find(c => c.file === PHONE.file)?.name || 'her'}`;
  if (typeof busy !== 'undefined' && busy && typeof who === 'function' && who()) return `${who().name} is replying`; } catch (e) {} return 'Your request'; }
const _fetchQ = window.fetch.bind(window);
window.fetch = (u, o = {}) => { try { if (typeof u === 'string' && u.startsWith('/')) { o = { ...o, headers: { ...(o.headers || {}), 'x-nd-build': '35', ...(u.startsWith('/kobold') && TASKS.bg > 0 && TASKS.fg === 0 ? { 'x-nd-bg': '1', 'x-nd-label': encodeURIComponent([...TASKS.list].reverse().find(t => t.bg)?.label || 'Background AI work') } : u.startsWith('/kobold') ? { 'x-nd-label': encodeURIComponent(fgLabel()) } : {}) } }; } } catch (e) {} return _fetchQ(u, o); };
const QPAUSED = () => !!(typeof WORK !== 'undefined' && WORK.qp);
async function qpWait(label) { while (QPAUSED()) { if (label) TASKS.cur = label; await sleep(2000); } }
// wrap a function so every call shows up in the Control hub; background ones wait while the queue is paused
function trackTask(name, label, bg = false) {
  const fn = window[name]; if (typeof fn !== 'function' || fn.__tracked) return;
  const w = async function (...a) {
    const isBg = typeof bg === 'function' ? !!bg(...a) : bg, t = { id: ++TASKS.seq, label: typeof label === 'function' ? label(...a) : label, bg: isBg, t0: Date.now() };
    if (isBg && QPAUSED()) { t.waiting = true; TASKS.list.push(t); await qpWait(); t.waiting = false; } else TASKS.list.push(t);
    isBg ? TASKS.bg++ : TASKS.fg++; ctlKick();
    try { return await fn.apply(this, a); } finally { TASKS.list = TASKS.list.filter(x => x !== t); isBg ? TASKS.bg-- : TASKS.fg--; ctlKick(); }
  };
  w.__tracked = true; window[name] = w;
  try { eval(`${name} = window.${name}`); } catch (e) {}   // top-level function bindings follow the wrapper
}
let ctlKickT = 0; function ctlKick() { clearTimeout(ctlKickT); ctlKickT = setTimeout(() => { if (typeof CTL !== 'undefined' && CTL.data && $('#view-hub')?.offsetParent) ctlRender(CTL.data); }, 300); }
const qName = (c) => c?.name || 'her';
[['fillRun', 'Filling in missing content', true], ['genPost', (c) => `Glimmer post: ${qName(c)}`, (c, o) => !o?.now], ['socReplies', 'Glimmer replies', (o) => !o?.now], ['ensureProfiles', 'Glimmer profiles', true],
 ['devotedPing', 'A devoted girl texts you', true],
 ['herReply', (c, opener) => opener ? `${qName(c)} wants to text you` : `${qName(c)} is typing`, (c, opener) => !!opener], ['aiLook', (c) => `Look profile: ${qName(c)}`, false], ['planDate', (c) => `Planning a date with ${qName(c)}`, false],
 ['fillBody', (c) => `Full body: ${qName(c)}`, false],
 ['impCharacter', (card) => `Importing ${card?.name || 'a card'}`, false], ['impWorld', (card) => `Building a world from ${card?.name || 'a card'}`, false],
 ['aiWorld', 'World builder', false], ['makeFullCharacter', (w, n) => `Writing ${n?.name || 'a character'}'s card`, false], ['openFillSheet', 'Checking for missing content', false],
].forEach(([n, l, bg]) => trackTask(n, l, bg));
// pictures asked for by background work are marked so the server holds them while paused
const _jobRunQ = jobRun;
jobRun = async function (kind, workflow, onUpdate) {
  if (!(TASKS.bg > 0 && TASKS.fg === 0)) return _jobRunQ(kind, workflow, onUpdate);
  if (S.askPrompt && workflow?.['6']?.inputs?.text != null && typeof reviewPrompt === 'function') await reviewPrompt(workflow);
  const r = await fetch('/api/jobs', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind, workflow, bg: true, label: [...TASKS.list].reverse().find(t => t.bg)?.label || null }) });
  let j = await r.json(); if (!r.ok) throw new Error(j.error || 'Could not queue job');
  for (;;) { onUpdate?.(jobLabel(j)); if (j.state === 'done') return j.outputs || []; if (j.state === 'error') throw new Error(j.error); await sleep(1200); j = await fetch('/api/jobs/' + j.id).then(r => r.json()); }
};
// the fill-in loop waits between items too
const _fillMarkQ = fillMark;
fillMark = function (l) { _fillMarkQ(QPAUSED() ? '⏸ ' + l : l); };

// ----- pause / resume everything -----
async function queuePause(on, freeChat = false) {
  const r = await fetch('/api/queue/pause', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ on, freeChat }) }).then(r => r.json()).catch(() => null);
  if (!r) return toast('⚠️ Could not reach the server');
  WORK.qp = r.paused ? { since: Date.now(), freeChat: r.freeChat } : null;
  toast(on ? `⏸ Everything paused${freeChat ? ': GPU fully freed (chat AI stopped, it starts again when you chat)' : ': picture models unloaded from the GPU'}` : '▶ Queue resumed');
  renderWorkBar(); ctlRefresh?.();
}
function openPauseSheet() {
  sheet(`<h3>⏸ Pause everything</h3><p class="hint">The writers' room, story pictures, fill-ins, Glimmer posts and texts she starts all wait. A picture being drawn for them is stopped and goes back in line. What you ask for yourself (chat, a picture you request) still works.</p>
    <div class="pwrlist"><button class="pwr" id="qpSoft"><b>Pause and unload picture models</b><small>Frees most of the GPU; the chat AI stays ready</small></button>
    <button class="pwr" id="qpHard"><b>Pause and free the whole GPU</b><small>Also stops the chat, voice and vision AI (they start again when you use them). Use this for games or other apps.</small></button></div>`);
  $('#qpSoft').onclick = () => { closeSheet(); queuePause(true, false); };
  $('#qpHard').onclick = () => { closeSheet(); queuePause(true, true); };
}
// 🌙 silent mode: the queue keeps going, slowly and at low priority, so a small game has room
async function queueSilent(on, gap = 60, vram = true) {
  const r = await fetch('/api/queue/silent', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ on, gap, vram }) }).then(r => r.json()).catch(() => null);
  if (!r) return toast('⚠️ Could not reach the server');
  WORK.silent = r.silent; toast(on ? `🌙 Silent mode: one step every ${gap} s, low priority${vram ? ', VRAM given back between steps' : ''}` : '🌙 Silent mode off: full speed'); renderWorkBar(); ctlRefresh?.();
}
function openSilentSheet() {
  sheet(`<h3>🌙 Silent mode</h3><p class="hint">The queue keeps working, but slowly: a breather between every writing step and every picture, the AI programs at the lowest Windows priority, and (if you tick it) the GPU memory handed back between steps. Good for a small game. What you ask for yourself still runs at full speed.</p>
    <label class="glabel">Pause between steps<select id="slGap"><option value="30">30 s (faster)</option><option value="60" selected>1 minute</option><option value="120">2 minutes</option><option value="300">5 minutes (barely noticeable)</option></select></label>
    <label class="row" style="gap:8px;margin:10px 0"><input type="checkbox" id="slVram" checked style="width:auto"> Give the GPU memory back between steps (slower, more room for the game)</label>
    <div class="row end"><button class="primary" id="slGo">Turn on silent mode</button></div>`);
  $('#slGo').onclick = () => { closeSheet(); queueSilent(true, +$('#slGap').value, $('#slVram').checked); };
}
// 💤 idle life: passive things (she texts you first, Glimmer posts) happen only while you are away from the app for a bit
let lastInput = Date.now(); ['pointerdown', 'keydown', 'wheel', 'touchstart'].forEach(e => addEventListener(e, () => { lastInput = Date.now(); }, { passive: true }));
const idleLife = () => S.idleLife !== false && Date.now() - lastInput > 120e3;
function setIdleLife(on) { S.idleLife = on; saveSettings(); toast(on ? '💤 Idle life on: while you are away she may text you and post on Glimmer' : '💤 Idle life off: nothing happens on its own'); ctlRefresh?.(); }
let AFK_SRV = null;
async function afkStopEverywhere() { await afkPower({ action: 'awake', on: false }); toast('Outdated windows cannot start stories any more: reload or close them'); ctlRefresh?.(); }
// status from the server (polled with the work bar)
async function pollQP() { try { const st = await fetch('/api/status').then(r => r.json()); WORK.qp = st.queuePaused || null; WORK.silent = st.queueSilent || null; WORK.lq = st.lq || []; } catch (e) {} renderWorkBar(); }
const _renderWorkBarQ = renderWorkBar;
renderWorkBar = function () {
  _renderWorkBarQ(); const w = $('#wbWork'); if (!w) return;
  const n = TASKS.list.length, sp = w.querySelector('span');
  if (WORK.qp) { sp.textContent = `⏸ Everything paused${WORK.qp.freeChat ? ' · GPU free' : ''} · tap to resume`; w.classList.add('qpaused'); w.onclick = () => queuePause(false); }
  else { w.classList.remove('qpaused'); if (WORK.silent && !w.classList.contains('idle')) sp.textContent = '🌙 ' + sp.textContent; if (n && w.classList.contains('idle')) { sp.textContent = `✦ ${TASKS.list[TASKS.list.length - 1].label}${n > 1 ? ` · ${n - 1} more` : ''}`; w.classList.remove('idle'); } }
};
setInterval(pollQP, 5000); setTimeout(pollQP, 1200);
// while your reply waits its turn (a story step is finishing), say so in her bubble
setInterval(async () => {
  if (typeof msgs === 'undefined' || typeof busy === 'undefined' || !busy) return;
  const m = msgs.find(x => x.streaming && !x.text); if (!m) return;
  const st = await fetch('/api/status').then(r => r.json()).catch(() => null); const lq = st?.lq || [];
  const mine = lq.find(t => t.fg && t.state === 'waiting'), w = mine ? (lq.some(t => t.state === 'running' && !t.fg) ? 'In line: a background reply finishes first…' : 'In line: the story finishes its current step first…') : null;
  if ((m.wait || null) !== w && (w || /^In line/.test(m.wait || ''))) { m.wait = w; renderMsgs(); }
}, 1500);

// ----- the Control hub: pause bar on top, the AI tasks list -----
const _ctlRenderQ = ctlRender;
ctlRender = function (d) {
  _ctlRenderQ(d); const body = document.querySelector('#view-hub .ctlbody'); if (!body) return;
  const top = document.createElement('div'); top.className = 'qpbar';
  top.innerHTML = WORK.qp ? `<div><b>⏸ Everything is paused</b><small>since ${new Date(WORK.qp.since).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}${WORK.qp.freeChat ? ' · GPU fully freed' : ' · picture models unloaded'}</small></div><button class="primary" id="qpRes">▶ Resume</button>`
    : `<div><b>Queue</b><small>${[(d.room?.current ? 1 : 0) + (d.room?.line?.length || 0) ? `${(d.room?.current ? 1 : 0) + (d.room?.line?.length || 0)} stories` : '', (d.status?.jobs || []).filter(j => j.state !== 'done').length ? `${(d.status.jobs || []).filter(j => j.state !== 'done').length} pictures` : '', TASKS.list.length ? `${TASKS.list.length} AI tasks` : '', (d.status?.lq || []).length ? `${d.status.lq.length} waiting for the AI` : ''].filter(Boolean).join(' · ') || 'Nothing waiting'}</small></div><div class="row" style="gap:6px">${WORK.silent ? '<button class="primary" id="slOff">🌙 Silent: on · full speed</button>' : '<button class="ghost" id="slOn">🌙 Silent mode</button>'}<button class="ghost" id="qpGo">⏸ Pause everything</button></div>`;
  body.prepend(top);
  // background AI work waiting for its turn (her texts, Glimmer posts): run one next, or cancel it
  const lq = d.status?.lq || [];
  if (lq.length) { const lb = document.createElement('div');
    lb.innerHTML = `<h3>💬 AI work waiting</h3>${lq.map(t => `<div class="ctlitem ${t.state === 'running' ? 'now' : 'dim'}"><div class="ci"><b>${esc(t.label)}</b><small>${t.state === 'running' ? 'running now' : t.ahead ? 'next, before the story' : 'after the writers\' room'} · ${Math.round((Date.now() - t.since) / 60e3)} min</small></div>
      <div class="ca">${t.state === 'waiting' && !t.ahead ? `<button class="ghost sm" data-lqa="${t.id}">⬆ Run next</button>` : ''}${t.state === 'waiting' ? `<button class="ghost sm" data-lqc="${t.id}">✕</button>` : ''}</div></div>`).join('')}`;
    body.querySelector('.qpbar')?.after(lb);
    lb.querySelectorAll('[data-lqa]').forEach(b => b.onclick = async () => { await ctlPost(`/api/lq/${b.dataset.lqa}/ahead`); toast('Runs next; the story waits after its current step'); ctlRefresh(); });
    lb.querySelectorAll('[data-lqc]').forEach(b => b.onclick = async () => { await ctlPost(`/api/lq/${b.dataset.lqc}/cancel`); toast('Cancelled'); ctlRefresh(); }); }
  // pictures waiting in line: move one up
  body.querySelectorAll('[data-cancel]').forEach(b => { const j = (d.status?.jobs || []).find(x => x.id === b.dataset.cancel); if (!j || j.state !== 'queued' || b.parentElement.querySelector('[data-jfirst]')) return;
    const u = document.createElement('button'); u.className = 'ghost sm'; u.dataset.jfirst = j.id; u.textContent = '⬆ Next'; u.onclick = async () => { await ctlPost(`/api/jobs/${j.id}/first`); toast('That picture is next'); ctlRefresh(); }; b.before(u); });
  const pics = [...body.querySelectorAll('h3')].find(h => /Pictures/.test(h.textContent));
  const box = document.createElement('div');
  box.innerHTML = `<h3>✦ AI tasks</h3>${TASKS.list.length ? TASKS.list.map(t => `<div class="ctlitem ${t.waiting ? 'dim' : 'now'}"><div class="ci"><b>${esc(t.label)}</b><small>${t.waiting ? '⏸ waiting for Resume' : 'working'} · ${Math.round((Date.now() - t.t0) / 1000)} s${t.bg ? ' · background' : ''}</small></div>${t.label.startsWith('Filling') ? '<div class="ca"><button class="ghost sm" data-fstop>⏹ Stop</button></div>' : ''}</div>`).join('') : '<p class="hint">No text or helper tasks running.</p>'}`;
  if (pics) pics.before(box); else body.appendChild(box);
  body.querySelectorAll('.ctlitem').forEach(it => {   // every story in the queue: take it out, delete it, or drop its picture redos
    const id = it.querySelector('[data-open]')?.dataset.open, s = id && d.list.find(x => x.id === id); if (!s) return; const ca = it.querySelector('.ca'); if (!ca) return;
    if (s.redo?.length) { const b = document.createElement('button'); b.className = 'ghost sm'; b.textContent = '✕ Cancel redo'; b.onclick = async () => { if (!(await warnFirst(`Cancel ${s.redoN || s.redo.length} picture redo${s.redo.length > 1 ? 's' : ''} for "${s.title}"?`, ['The pictures stay as they are now.', ...s.redo.slice(0, 6)], 'Cancel redo'))) return ctlRefresh(); await ctlPost(`/api/stories/${id}/unredo`); toast('Redo cancelled'); ctlRefresh(); }; ca.appendChild(b); }
    const sy = document.createElement('button'); sy.className = 'ghost sm'; sy.textContent = '🎨'; sy.title = 'Change art style and redraw'; sy.onclick = () => openRestyle(s); ca.appendChild(sy);
    const rm = document.createElement('button'); rm.className = 'ghost sm'; rm.textContent = '✕ Remove'; rm.title = 'Take it out of the queue (the story is kept; Resume it any time from its hub)';
    rm.onclick = async () => { if (!(await warnFirst(`Take "${s.title}" out of the queue?`, ['Nothing is deleted: what is written and painted so far stays.', 'Any picture being drawn for it is stopped.', 'Resume it later from the story\'s hub (Writers\' room).'], 'Remove from queue'))) return ctlRefresh(); await ctlPost(`/api/stories/${id}/shelve`); toast(`"${s.title}" taken out of the queue`); ctlRefresh(); };
    const del = document.createElement('button'); del.className = 'ghost sm danger'; del.textContent = '🗑'; del.title = 'Delete the story (with its cast, pictures and queue items)'; del.onclick = async () => { await deleteStoryAll(s); ctlRefresh(); };
    const pz = ca.querySelector('[data-pause]'); if (pz && /Remove/.test(pz.textContent)) pz.remove(); ca.append(rm, del);
  });
  const r = $('#qpRes'); if (r) r.onclick = () => queuePause(false);
  const g = $('#qpGo'); if (g) g.onclick = openPauseSheet;
  const so = $('#slOn'); if (so) so.onclick = openSilentSheet; const sf = $('#slOff'); if (sf) sf.onclick = () => queueSilent(false);
  const aw = document.createElement('div'); aw.className = 'ctlitem';
  aw.innerHTML = `<div class="ci"><b>💤 Idle life: ${S.idleLife !== false ? 'on' : 'off'}</b><small>${S.idleLife !== false ? 'While you are away for 2+ minutes she may text you first and post on Glimmer. Never while you are using the app.' : 'Off: texts and Glimmer only answer you, nothing happens on its own.'}</small></div><div class="ca"><button class="ghost sm" id="awT">${S.idleLife !== false ? 'Turn off' : 'Turn on'}</button></div>`;
  top.after(aw); $('#awT').onclick = () => setIdleLife(S.idleLife === false);
  // AFK, as seen from every window: the one that makes new stories by itself
  const ghost = d.status?.afkGhost, afkOn = false;
  if (ghost) { const a = document.createElement('div'); a.className = 'ctlitem warn';
    a.innerHTML = `<div class="ci"><b>🌙 An old window is still running AFK mode</b><small>${afkOn ? `Running in ${AFK_SRV.runner === AFK_TAB ? 'this window' : 'another window (' + esc(AFK_SRV.device || 'PC') + ')'} · ${AFK_SRV.made || 0} made · ${esc(AFK_SRV.phase || '')}` : 'An outdated NIGHTDECK window (Chrome or phone) still runs the old AFK mode. It can no longer start stories; reload or close that window.'}</small></div><div class="ca"><button class="primary sm" id="afkAll">Let the PC sleep</button></div>`;
    aw.after(a); $('#afkAll').onclick = afkStopEverywhere; }
  box.querySelectorAll('[data-fstop]').forEach(b => b.onclick = () => { if (typeof FILL !== 'undefined') FILL.stop = true; toast('Stopping after the current item'); });
};

// ----- a new art style for a story that already exists -----
async function openRestyle(x) {
  const full = await fetch('/api/stories/' + x.id).then(r => r.json()).catch(() => ({})), w = x.worldId ? await getWorld(x.worldId) : null;
  const v = JSON.parse(JSON.stringify(full.artStyle || w?.artStyle || S.artStyle || { model: full.art?.style || S.style || 'anime' })); v.model ||= full.art?.style || 'anime';
  sheet(`<h3>🎨 Art style: ${esc(x.title)}</h3><p class="hint">Now: <b>${esc(typeof artLabel === 'function' ? artLabel(full.artStyle || { model: full.art?.style }) : full.art?.style || 'default')}</b>. Pick the new look, then tick what to redraw.</p><div id="rsPick"></div>
    <div class="row end"><button class="ghost" id="rsNo">Cancel</button><button class="primary" id="rsGo">Change and redraw</button></div>`);
  artPicker($('#rsPick'), v, { title: 'New art style' });
  $('#rsNo').onclick = closeSheet;
  // what to redraw: keep the pictures that are fine
  const bib = await fetch(`/api/stories/${x.id}/bible`).then(r => r.json()).catch(() => ({})), Q = bib?.assets?.queue || [];
  const KINDS = [['cover', 'Cover'], ['portrait', 'Portraits'], ['card', 'Episode title cards'], ['location', 'Locations'], ['foe', 'Enemies'], ['cg', 'Scene art']].filter(([k]) => Q.some(a => a.k === k));
  const girls = [...new Set(Q.filter(a => a.k === 'portrait').map(a => a.who))];
  $('#rsPick').insertAdjacentHTML('afterend', `<div class="rswhat"><b>Redraw</b> <button class="ghost sm" id="rsAll">all</button><button class="ghost sm" id="rsNone">none</button>
    <div class="rsk">${KINDS.map(([k, l]) => `<label><input type="checkbox" data-rk="${k}" checked> ${l} <small>(${Q.filter(a => a.k === k).length})</small></label>`).join('')}</div>
    ${girls.length ? `<div class="rsg"><small class="hint">Portraits of:</small> ${girls.map(g => `<label><input type="checkbox" data-rg="${esc(g)}" checked> ${esc(g)}</label>`).join('')}</div>` : ''}
    <p class="hint">Unticked pictures stay as they are. A redrawn portrait changes her face in every later picture of her.</p></div>`);
  const sel = () => { const kinds = [...document.querySelectorAll('[data-rk]:checked')].map(i => i.dataset.rk), who = [...document.querySelectorAll('[data-rg]:checked')].map(i => i.dataset.rg);
    return { kinds, who, n: Q.filter(a => kinds.includes(a.k) && (a.k !== 'portrait' || who.includes(a.who))).length }; };
  const upd = () => { const s = sel(); $('#rsGo').textContent = s.n ? `Change and redraw ${s.n}` : 'Change style only'; document.querySelector('.rsg')?.classList.toggle('off', !s.kinds.includes('portrait')); };
  document.querySelectorAll('[data-rk],[data-rg]').forEach(i => i.onchange = upd);
  $('#rsAll').onclick = () => { document.querySelectorAll('[data-rk],[data-rg]').forEach(i => i.checked = true); upd(); };
  $('#rsNone').onclick = () => { document.querySelectorAll('[data-rk],[data-rg]').forEach(i => i.checked = false); upd(); };
  upd();
  $('#rsGo').onclick = async () => {
    if (!modelOk(v.model)) return toast(`${modelName(v.model)} is not downloaded yet (Settings → Picture styles)`);
    const s = sel(), all = s.n === Q.length;
    if (!(await warnFirst(`${s.n ? 'Redraw' : 'Change the style of'} "${x.title}" in ${v.name || modelName(v.model)}?`, [s.n ? `${s.n} picture${s.n > 1 ? 's' : ''} drawn again (roughly ${Math.max(1, Math.round(s.n * 0.7))} min of GPU); the rest stay as they are.` : 'No picture is redrawn now: new pictures and later redos use the new style.', s.kinds.includes('portrait') && s.who.length ? 'The redrawn girls\' faces will change.' : 'Her faces stay the same.']))) return;
    closeSheet();
    const r = await fetch(`/api/stories/${x.id}/restyle`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ artStyle: v, model: v.model, pos: stylePos(v.model), neg: styleNeg(v.model), ...(all ? {} : { only: { kinds: s.kinds, who: s.who } }) }) }).then(r => r.json()).catch(e => ({ error: e.message }));
    toast(r.error ? '⚠️ ' + r.error : r.pictures ? `🎨 "${x.title}": redrawing ${r.pictures} pictures in the new style` : `🎨 "${x.title}": new art style saved`); ctlRefresh?.();
  };
}
// ----- delete with everything that belongs to it -----
const ndOf = (c) => c?.data?.extensions?.nightdeck || {};
async function deleteStoryAll(x, ask = true) {
  const cards = chars.filter(c => ndOf(c).story === x.id || ndOf(c).rpg?.story === x.id);
  if (ask && !(await warnFirst(`Delete "${x.title}"?`, [`${cards.length} card${cards.length === 1 ? '' : 's'} (its cast and your playthroughs) with their chats`, 'Its pictures, and any still waiting or being drawn', 'Its writers\' room work and its place in the queue', 'Its banner, jade and roster', 'Everything goes to the trash folder (data\\trash), nothing is wiped'], 'Delete story'))) return false;
  for (const c of cards) await fetch('/api/characters?file=' + encodeURIComponent(c.file), { method: 'DELETE' }).catch(() => {});
  const r = await fetch('/api/stories/' + x.id, { method: 'DELETE' }).then(r => r.json()).catch(() => ({}));
  await fetch('/api/jade?scope=' + encodeURIComponent('story:' + x.id), { method: 'DELETE' }).catch(() => {});
  if (ask) { await loadChars(); renderDeckStories?.(); toast(`"${x.title}" moved to trash: ${cards.length} cards, ${r.pictures || 0} pictures`); }
  return true;
}
async function deleteWorldAll(w) {
  const stories = (await fetch('/api/stories').then(r => r.json()).catch(() => [])).filter(s => s.worldId === w.id);
  const cards = chars.filter(c => (ndOf(c).world === w.id || ndOf(c).rpg?.world === w.id) && !stories.some(s => ndOf(c).story === s.id || ndOf(c).rpg?.story === s.id));
  if (!(await warnFirst(`Delete the world "${w.name}"?`, [`${stories.length} stor${stories.length === 1 ? 'y' : 'ies'} set in it, with their casts, pictures and queue items`, `${cards.length} card${cards.length === 1 ? '' : 's'} of its people and adventures, with their chats`, 'Its cover and other pictures', 'Its banners, jade and rosters', 'Everything goes to the trash folder (data\\trash)'], 'Delete world'))) return;
  for (const s of stories) await deleteStoryAll(s, false);
  for (const c of cards) await fetch('/api/characters?file=' + encodeURIComponent(c.file), { method: 'DELETE' }).catch(() => {});
  const r = await fetch('/api/worlds/' + w.id, { method: 'DELETE' }).then(r => r.json()).catch(() => ({}));
  delete WCACHE[w.id]; await listWorlds(); await loadChars(); renderDeckWorlds?.(); renderDeckStories?.(); closeSheet();
  toast(`"${w.name}" moved to trash: ${stories.length} stories, ${cards.length} cards, ${r.pictures || 0} pictures`);
}
const _worldHubQ = worldHub;
worldHub = function (w) {
  _worldHubQ(w); const b = $('#hDel'); if (!b) return;
  b.querySelector('small').textContent = 'With its stories, people, pictures and queue items (to the trash folder)';
  b.onclick = () => deleteWorldAll(w);
};
const _storyHubQ = storyHub;
storyHub = function (x) {
  _storyHubQ(x); if (!x) return;
  const body = document.querySelector('#sheet .sbody'); if (!body || $('#hSDel')) return;
  const d = document.createElement('div'); d.className = 'pwrlist'; d.style.marginTop = '10px';
  if (x.worldId && !WORLDS.some(w => w.id === x.worldId)) body.insertAdjacentHTML('beforeend', '<p class="hint warnline">Its world was deleted, so it cannot be played or resumed. Delete it below.</p>');
  const rs = document.createElement('div'); rs.className = 'pwrlist'; rs.style.marginTop = '10px';
  rs.innerHTML = '<button class="pwr" id="hSStyle"><b>🎨 Change art style</b><small>Pick a new look and redraw every picture of this story</small></button><button class="pwr" id="hSCg"><b>🖼 Add scene art</b><small>2 pictures of key moments per episode (optional, slow)</small></button>'; body.appendChild(rs);
  $('#hSStyle').onclick = () => openRestyle(x);
  $('#hSCg').onclick = async () => { const r = await fetch(`/api/stories/${x.id}/sceneart`, { method: 'POST' }).then(r => r.json()).catch(e => ({ error: e.message })); closeSheet(); toast(r.error ? '⚠️ ' + r.error : r.queued === 0 ? 'It already has its scene art' : '🖼 Scene art added to the queue'); ctlKick?.(); };
  d.innerHTML = '<button class="pwr danger" id="hSDel"><b>🗑 Delete story</b><small>With its cast, playthroughs, pictures and queue items (to the trash folder)</small></button>'; body.appendChild(d);
  $('#hSDel').onclick = async () => { closeSheet(); await deleteStoryAll(x); };
};
storyMenu = storyHub;
// the old studio delete does the full clean-up too
deleteStory = async function (s) { if (!s.id) { ST.cur = null; renderStudio(); return; } if (await deleteStoryAll(s)) { ST.cur = null; renderStudio(); } };

// ----- full pages keep the side tabs and the top bar; switching tabs closes them -----
const _showQ = show;
show = function (v, ...a) { $('#assetScr')?.remove(); if ($('#warpScr') && typeof closeWarp === 'function') closeWarp(); return _showQ(v, ...a); };

// ---------- ⚡ right now: she talks, acts, texts or posts the moment you ask (skips the queue) ----------
async function herNow() {
  if (!cur || isGroup() || busy) return;
  chatState.director = { text: `${cur.name} takes the initiative right now: she says or does something on her own (a new topic, an action, a tease, a question) without waiting for ${S.user}. Stay in the scene.`, keep: false };
  renderDirector?.(); streamReply();
}
async function textNow(c) {
  if (!c || PHONE.busy) return; PHONE.busy = true; renderPhone();
  try { const out = await herReply(c, false); if (!out.length) toast(`${c.name} has nothing to say right now`); } catch (e) { toast('⚠️ ' + e.message); }
  PHONE.busy = false; renderPhone(); phoneRefresh();
}
(function () {   // chat toolbar: ⚡ next to Picture
  const pic = document.getElementById('btnPic'); if (!pic || document.getElementById('btnNow')) return;
  const b = document.createElement('button'); b.id = 'btnNow'; b.title = 'She talks or acts right now, without waiting for you'; b.textContent = '⚡ Her move'; b.onclick = herNow; pic.after(b);
})();
const _renderPhoneN = renderPhone;
renderPhone = function () {   // phone thread: ⚡ she texts right now
  _renderPhoneN(); if (PHONE.view !== 'thread' || !PHONE.open) return;
  const meet = $('#phMeet'); if (!meet || $('#phNow')) return; const c = chars.find(x => x.file === PHONE.file);
  const b = document.createElement('button'); b.id = 'phNow'; b.className = meet.className; b.title = 'She texts you right now'; b.textContent = '⚡'; b.onclick = () => textNow(c); meet.before(b);
};

// ---------- one queue: everything that uses the AI or the GPU, in the order it will run ----------
const _ctlRenderU = ctlRender;
ctlRender = function (d) {
  _ctlRenderU(d); const body = document.querySelector('#view-hub .ctlbody'); if (!body) return;
  // take out the old per-type sections (writers' room, pictures, AI tasks, AI work waiting)
  const svcH = [...body.querySelectorAll('h3')].find(h => /AI services/.test(h.textContent)); if (!svcH) return;
  const first = body.querySelector('.qpbar'); let n = (body.querySelector('.ctlitem.warn') || body.querySelector('.qpbar + .ctlitem') || first)?.nextSibling;
  while (n && n !== svcH) { const nx = n.nextSibling; if (!(n.classList?.contains('qpbar') || n.querySelector?.('#awT') || n.querySelector?.('#afkAll'))) n.remove(); n = nx; }
  const st = d.status || {}, jobs = (st.jobs || []).filter(j => !['done', 'error'].includes(j.state)), lq = st.lq || [], room = d.room || {};
  const S_ = (id) => d.list.find(x => x.id === id), curS = room.current && S_(room.current.id), line = (room.line || []).map(S_).filter(Boolean);
  const rows = [];
  const row = (o) => rows.push(o);
  // running now
  if (curS) row({ k: 'story', run: true, icon: curS.status === 'painting' ? '🎨' : '✍', t: curS.title, sub: `${curS.redo?.length ? `🔁 redoing ${curS.redoN || curS.redo.length} picture${(curS.redoN || curS.redo.length) > 1 ? 's' : ''} · ` : ''}${curS.restyleN ? `🎨 new art style: ${curS.restyleN} left · ` : ''}${curS.progress?.stageName || ''} · ${curS.progress?.label || curS.status}`, pct: curS.progress?.pct, s: curS });
  jobs.filter(j => j.state !== 'queued').forEach(j => row({ k: 'pic', run: true, icon: j.kind === 'video' ? '🎬' : '🖼', t: j.storyRoom ? `${j.title || 'Story'}: ${j.label || 'picture'}` : 'Your picture', sub: `${j.phase || j.state}${j.steps ? ` ${j.step}/${j.steps}` : ''} · ${j.elapsed}s`, pct: j.steps ? Math.round(100 * j.step / j.steps) : null, j }));
  lq.filter(t => t.state === 'running').forEach(t => row({ k: 'ai', run: true, icon: t.fg ? '⭐' : '💬', t: t.label, sub: t.fg ? 'yours · running now' : 'running now', a: t }));
  TASKS.list.filter(t => !t.waiting).forEach(t => row({ k: 'task', run: true, icon: '✦', t: t.label, sub: `${t.bg ? 'background' : 'you asked'} · ${Math.round((Date.now() - t.t0) / 1000)} s`, task: t }));
  // then, in order
  lq.filter(t => t.state === 'waiting' && t.fg).forEach(t => row({ k: 'ai', icon: '⭐', t: t.label, sub: 'yours · runs next, right after the current step', a: t }));
  lq.filter(t => t.state === 'waiting' && t.ahead && !t.fg).forEach(t => row({ k: 'ai', icon: '💬', t: t.label, sub: 'next, before the story', a: t }));
  jobs.filter(j => j.state === 'queued').forEach(j => row({ k: 'pic', icon: '🖼', t: j.storyRoom ? `${j.title || 'Story'}: ${j.label || 'picture'}` : 'Your picture', sub: j.phase || 'waiting', j }));
  line.forEach(s => row({ k: 'story', icon: '⏳', t: s.title, sub: s.redo?.length ? `🔁 redo ${s.redoN || s.redo.length} picture${(s.redoN || s.redo.length) > 1 ? 's' : ''}: ${s.redo.slice(0, 3).join(', ')}${s.redo.length > 3 ? '…' : ''}` : `story · ${s.progress?.pct ?? 0}% · ${s.progress?.label || 'queued'}`, s }));
  lq.filter(t => t.state === 'waiting' && !t.ahead).forEach(t => row({ k: 'ai', icon: '💬', t: t.label, sub: 'after the stories', a: t }));
  const idle = d.list.filter(s => ['paused', 'error'].includes(s.status));
  const btn = (id, label, title = '') => `<button class="ghost sm" data-u="${id}" title="${esc(title)}">${label}</button>`;
  const html = rows.map((r, i) => {
    const acts = r.k === 'story' ? (r.run ? btn('open', 'Open') + btn('assets', '🖼') + btn('style', '🎨', 'Change art style') + btn('pause', '⏸', 'Pause') + btn('rm', '✕', 'Take out of the queue') + btn('del', '🗑', 'Delete')
        : (i > 0 && !rows[i - 1].run && rows[i - 1].k === 'story' ? '' : '') + btn('first', '⬆', 'Next in line') + btn('style', '🎨') + btn('rm', '✕', 'Take out of the queue') + btn('del', '🗑', 'Delete') + (r.s.redo?.length ? btn('unredo', '↺', 'Cancel the redo') : ''))
      : r.k === 'pic' ? (r.run ? '' : btn('jfirst', '⬆', 'Next')) + btn('jcancel', '✕', 'Cancel') + (r.j.story ? btn('jopen', 'Open') : '')
      : r.k === 'ai' ? (r.run ? '' : (r.a.ahead ? '' : btn('lqa', '⬆', 'Run next (the story waits)')) + btn('lqc', '✕', 'Cancel'))
      : r.task?.label?.startsWith('Filling') ? btn('fstop', '⏹') : '';
    return `<div class="ctlitem uq ${r.run ? 'now' : ''}" data-i="${i}"><span class="uqn">${r.run ? '▶' : i - rows.filter(x => x.run).length + 1}</span><div class="ci"><b>${r.icon} ${esc(r.t)}</b><small>${esc(r.sub || '')}</small>${r.pct != null ? `<div class="cbar"><i style="width:${r.pct}%"></i></div>` : ''}</div><div class="ca">${acts}</div></div>`;
  }).join('') || '<p class="hint">Nothing in the queue.</p>';
  const box = document.createElement('div');
  box.innerHTML = `<h3>Queue <small class="hint">top runs first</small></h3>${html}${idle.length ? `<details class="uqidle"><summary class="hint">Not in the queue (${idle.length})</summary>${idle.map(s => `<div class="ctlitem dim" data-sid="${s.id}"><div class="ci"><b>📖 ${esc(s.title)}</b><small>${s.status === 'error' ? '⚠ ' + esc(s.error || 'stopped') : 'Paused'} · ${s.progress?.pct ?? 0}%</small></div><div class="ca"><button class="ghost sm" data-resume2="${s.id}">▶ Resume</button><button class="ghost sm" data-rm2="${s.id}">✕</button><button class="ghost sm danger" data-del2="${s.id}">🗑</button></div></div>`).join('')}</details>` : ''}`;
  svcH.before(box);
  // ✓ finished work stays here until you clear it: see the result and where it went
  fetch('/api/done').then(r => r.json()).then(j => { const done = j.done || []; box.querySelector('.uqdone')?.remove(); if (!done.length) return;
    const ago = (t) => { const m = (Date.now() - t) / 6e4; return m < 1 ? 'just now' : m < 60 ? Math.round(m) + ' min ago' : m < 1440 ? Math.round(m / 60) + ' h ago' : Math.round(m / 1440) + ' d ago'; };
    const whereTxt = (x) => x.story ? 'in its story' : x.where?.place === 'glimmer' ? `Glimmer${x.where.char ? ' · ' + (chars.find(c => c.file === x.where.char)?.name || '') : ''}` : x.where?.place === 'phone' ? `Phone · ${chars.find(c => c.file === x.where.char)?.name || ''}` : x.where?.char ? `Chat with ${chars.find(c => c.file === x.where.char)?.name || 'her'}` : x.kind === 'text' ? '' : 'Gallery';
    const el = document.createElement('div'); el.className = 'uqdone';
    el.innerHTML = `<h3>✓ Completed <small class="hint">${done.length}</small> <button class="ghost sm" id="uqClear">Clear completed</button></h3>` + done.slice(0, 40).map((x, i) => { const o = (x.outputs || [])[0];
      return `<div class="ctlitem uqd ${x.ok ? '' : 'fail'}" data-di="${i}">${o ? (o.kind === 'vid' ? '<span class="uqth">🎬</span>' : `<img class="uqth" src="${o.url}" data-nozoom>`) : `<span class="uqth">${x.kind === 'text' ? '💬' : '⚠️'}</span>`}<div class="ci"><b>${x.ok ? '' : '⚠️ '}${esc(x.label || 'Done')}</b><small>${ago(x.t)}${whereTxt(x) ? ' · ' + esc(whereTxt(x)) : ''}${x.error ? ' · ' + esc(x.error.slice(0, 80)) : ''}</small></div>
        <div class="ca">${o ? '<button class="ghost sm" data-dv="1" title="See it">👁</button>' : ''}${x.story || x.where?.char ? '<button class="ghost sm" data-dw="1" title="Go where it is">📍</button>' : ''}<button class="ghost sm" data-dx="1" title="Remove from this list">✕</button></div></div>`; }).join('');
    box.appendChild(el);
    el.querySelector('#uqClear').onclick = async () => { await fetch('/api/done', { method: 'DELETE' }); ctlRefresh(); };
    el.querySelectorAll('.uqd').forEach(row => { const x = done[+row.dataset.di];
      row.querySelector('[data-dv]')?.addEventListener('click', () => { const o = x.outputs[0]; zoom(o.url, o.kind === 'vid' ? 'VIDEO' : 'IMG'); });
      row.querySelector('[data-dw]')?.addEventListener('click', async () => { if (x.story) return openStoryAssets(x.story); const c = chars.find(z => z.file === x.where.char); if (!c) return toast('She is not in your list any more');
        if (x.where.place === 'glimmer') { show('phone'); PHONE.view = 'social'; SOC.view = 'prof:' + c.file; renderPhone(); }
        else if (x.where.place === 'phone') { show('phone'); openThread(c.file); }
        else { await openChar(c); if (x.where.chat && x.where.chat !== curChat && typeof loadChat === 'function') await loadChat(x.where.chat).catch(() => {}); } });
      row.querySelector('[data-dx]').addEventListener('click', async () => { await fetch('/api/done?id=' + x.id, { method: 'DELETE' }); row.remove(); });
      row.querySelector('img.uqth')?.addEventListener('click', () => { const o = x.outputs[0]; zoom(o.url, 'IMG'); }); });
  }).catch(() => {});
  box.querySelectorAll('.uq').forEach(el => { const r = rows[+el.dataset.i]; el.querySelectorAll('[data-u]').forEach(b => b.onclick = async () => {
    const a = b.dataset.u, s = r.s;
    if (a === 'open') { openStudio(s.id); } else if (a === 'assets') openStoryAssets(s.id); else if (a === 'style') openRestyle(s);
    else if (a === 'pause') { await ctlPost(`/api/stories/${s.id}/pause`); toast('Paused'); }
    else if (a === 'rm') { if (await warnFirst(`Take "${s.title}" out of the queue?`, ['Nothing is deleted; resume it any time from its hub.'], 'Take out')) await ctlPost(`/api/stories/${s.id}/shelve`); }
    else if (a === 'del') await deleteStoryAll(s);
    else if (a === 'first') { await ctlPost(`/api/stories/${s.id}/first`); toast('Next in line'); }
    else if (a === 'unredo') await ctlPost(`/api/stories/${s.id}/unredo`);
    else if (a === 'jfirst') { await ctlPost(`/api/jobs/${r.j.id}/first`); toast('That picture is next'); }
    else if (a === 'jcancel') { if (await warnFirst('Cancel this picture?', [], 'Cancel picture')) await fetch('/api/jobs/' + r.j.id, { method: 'DELETE' }); }
    else if (a === 'jopen') openStoryAssets(r.j.story);
    else if (a === 'lqa') { await ctlPost(`/api/lq/${r.a.id}/ahead`); toast('Runs next; the story waits after its current step'); }
    else if (a === 'lqc') await ctlPost(`/api/lq/${r.a.id}/cancel`);
    else if (a === 'fstop') { FILL.stop = true; toast('Stopping after the current item'); }
    ctlRefresh(); }); });
  box.querySelectorAll('[data-resume2]').forEach(b => b.onclick = async () => { await ctlPost(`/api/stories/${b.dataset.resume2}/start`); ctlRefresh(); });
  box.querySelectorAll('[data-rm2]').forEach(b => b.onclick = async () => { await ctlPost(`/api/stories/${b.dataset.rm2}/shelve`); ctlRefresh(); });
  box.querySelectorAll('[data-del2]').forEach(b => b.onclick = async () => { const s = d.list.find(x => x.id === b.dataset.del2); if (s) await deleteStoryAll(s); ctlRefresh(); });
};
// ---------- 🧹 disk cleanup: how much space can go, then clear what you pick ----------
async function openCleanup() {
  sheet('<h3>🧹 Disk cleanup</h3><p class="hint">Looking at what takes space…</p>');
  const j = await fetch('/api/cleanup').then(r => r.json()).catch(e => ({ error: e.message })); if (j.error) return toast('⚠️ ' + j.error);
  const gb = (n) => n >= 1e9 ? (n / 1e9).toFixed(2) + ' GB' : (n / 1e6).toFixed(0) + ' MB';
  const render = (j) => sheet(`<h3>🧹 Disk cleanup</h3><p class="hint">${j.freeGB != null ? `Free on the NIGHTDECK drive: <b>${j.freeGB} GB</b>. ` : ''}Up to <b>${gb(j.total)}</b> can be cleared. Your models, characters, chats and stories are never touched here.</p>
    <div class="pwrlist">${j.items.map(x => `<label class="clrow"><input type="checkbox" data-cl="${x.id}" ${x.n > 0 && x.id !== 'trash' && x.id !== 'parked' ? 'checked' : ''} ${x.n ? '' : 'disabled'}><div><b>${esc(x.name)} · ${gb(x.n)}</b><small>${x.files} file${x.files === 1 ? '' : 's'} · ${esc(x.desc)}</small></div></label>`).join('')}</div>
    <p class="hint">Clearing deletes the files for good.</p><div class="row end"><button class="ghost" id="clNo">Close</button><button class="primary" id="clGo">Clear selected</button></div>`);
  render(j);
  const bind = () => { $('#clNo').onclick = closeSheet; $('#clGo').onclick = async () => {
    const ids = [...document.querySelectorAll('[data-cl]:checked')].map(i => i.dataset.cl); if (!ids.length) return toast('Nothing selected');
    if (!(await warnFirst('Delete the selected files for good?', ids.map(id => j.items.find(x => x.id === id)?.name).filter(Boolean), 'Clear'))) return openCleanup();
    sheet('<h3>🧹 Clearing…</h3>'); const r = await fetch('/api/cleanup', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ids }) }).then(r => r.json()).catch(e => ({ error: e.message }));
    if (r.error) return toast('⚠️ ' + r.error); toast(`🧹 Freed ${gb(r.freed || 0)}`); Object.assign(j, r); render(j); bind(); }; };
  bind();
}
const _ctlRenderCL = ctlRender;
ctlRender = function (d) { _ctlRenderCL(d); const body = document.querySelector('#view-hub .ctlbody'); if (!body || body.querySelector('#hubClean')) return;
  const b = document.createElement('div'); b.className = 'pwrlist'; b.style.margin = '10px 0'; b.innerHTML = '<button class="pwr" id="hubClean"><b>🧹 Disk cleanup</b><small>See how much space unused pictures, uploads, trash and old files take, and clear them</small></button>';
  body.appendChild(b); b.querySelector('#hubClean').onclick = openCleanup; };

// ---------- ⏸ One queue for everything the AI does: see it, pause all of it (and get the GPU back), delete with everything that belongs ----------
const TASKS = { list: [], seq: 0, bg: 0, fg: 0 };
const _fetchQ = window.fetch.bind(window);
window.fetch = (u, o = {}) => { try { if (typeof u === 'string' && u.startsWith('/')) { o = { ...o, headers: { ...(o.headers || {}), 'x-nd-build': '35' } }; } } catch (e) {} return _fetchQ(u, o); };
const QPAUSED = () => !!(typeof WORK !== 'undefined' && WORK.qp);
async function qpWait(label) { while (QPAUSED()) { if (label) TASKS.cur = label; await sleep(2000); } }
// wrap a function so every call shows up in the Control hub; background ones wait while the queue is paused
function trackTask(name, label, bg = false) {
  const fn = window[name]; if (typeof fn !== 'function' || fn.__tracked) return;
  const w = async function (...a) {
    const t = { id: ++TASKS.seq, label: typeof label === 'function' ? label(...a) : label, bg, t0: Date.now() };
    if (bg && QPAUSED()) { t.waiting = true; TASKS.list.push(t); await qpWait(); t.waiting = false; } else TASKS.list.push(t);
    bg ? TASKS.bg++ : TASKS.fg++; ctlKick();
    try { return await fn.apply(this, a); } finally { TASKS.list = TASKS.list.filter(x => x !== t); bg ? TASKS.bg-- : TASKS.fg--; ctlKick(); }
  };
  w.__tracked = true; window[name] = w;
  try { eval(`${name} = window.${name}`); } catch (e) {}   // top-level function bindings follow the wrapper
}
let ctlKickT = 0; function ctlKick() { clearTimeout(ctlKickT); ctlKickT = setTimeout(() => { if (typeof CTL !== 'undefined' && CTL.data && $('#view-hub')?.offsetParent) ctlRender(CTL.data); }, 300); }
const qName = (c) => c?.name || 'her';
[['fillRun', 'Filling in missing content', true], ['genPost', (c) => `Glimmer post: ${qName(c)}`, true], ['socReplies', 'Glimmer replies', true], ['ensureProfiles', 'Glimmer profiles', true],
 ['devotedPing', 'A devoted girl texts you', true],
 ['herReply', (c, opener) => opener ? `${qName(c)} texts you first` : `${qName(c)} is typing`, false], ['aiLook', (c) => `Look profile: ${qName(c)}`, false], ['planDate', (c) => `Planning a date with ${qName(c)}`, false],
 ['makeStickers', (c) => `Stickers: ${qName(c)}`, false], ['makeCutouts', (c) => `Cut-outs: ${qName(c)}`, false], ['fillBody', (c) => `Full body: ${qName(c)}`, false],
 ['impCharacter', (card) => `Importing ${card?.name || 'a card'}`, false], ['impWorld', (card) => `Building a world from ${card?.name || 'a card'}`, false],
 ['aiWorld', 'World builder', false], ['makeFullCharacter', (w, n) => `Writing ${n?.name || 'a character'}'s card`, false], ['openFillSheet', 'Checking for missing content', false],
].forEach(([n, l, bg]) => trackTask(n, l, bg));
// pictures asked for by background work are marked so the server holds them while paused
const _jobRunQ = jobRun;
jobRun = async function (kind, workflow, onUpdate) {
  if (!(TASKS.bg > 0 && TASKS.fg === 0)) return _jobRunQ(kind, workflow, onUpdate);
  if (S.askPrompt && workflow?.['6']?.inputs?.text != null && typeof reviewPrompt === 'function') await reviewPrompt(workflow);
  const r = await fetch('/api/jobs', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind, workflow, bg: true }) });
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
  if (on && typeof AFK !== 'undefined' && AFK?.on) { AFK.paused = true; }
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
// 🌙 AFK is one switch for every window and device: whoever turned it on runs it, anyone can see and stop it
const AFK_TAB = (() => { try { return sessionStorage.nd_tab ||= Math.random().toString(36).slice(2); } catch (e) { return Math.random().toString(36).slice(2); } })();
let AFK_SRV = null;
const _afkSaveQ = afkSave;
afkSave = function () {
  _afkSaveQ();
  if (AFK?.on && (!AFK.runner || AFK.runner === AFK_TAB)) { AFK.runner = AFK_TAB; try { localStorage.setItem(AFK_KEY, JSON.stringify(AFK)); } catch (e) {} }
  const mine = !AFK?.on || AFK.runner === AFK_TAB;
  if (mine) fetch('/api/kv/afk', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ doc: { state: AFK ? { on: !!AFK.on, runner: AFK.runner || null, phase: AFK.phase || '', made: (AFK.made || []).length, beat: Date.now(), device: navigator.userAgent.includes('Mobile') ? 'phone' : 'PC' } : null } }) }).catch(() => {});
};
const _afkRunQ = afkRun;
afkRun = async function () { if (AFK?.on && AFK.runner && AFK.runner !== AFK_TAB) return; if (AFK?.on && !AFK.runner) { AFK.runner = AFK_TAB; afkSave(); } return _afkRunQ(); };
async function afkSync() {
  const d = await fetch('/api/kv/afk').then(r => r.json()).catch(() => null); AFK_SRV = d?.state || null;
  if (AFK?.on && AFK.runner === AFK_TAB) { if (AFK_SRV && !AFK_SRV.on) { AFK.on = false; _afkSaveQ(); toast('🌙 AFK mode was stopped from another window'); } else afkSave(); }   // heartbeat
  else if (AFK?.on && AFK_SRV && !AFK_SRV.on) { AFK.on = false; _afkSaveQ(); }   // an old local copy: obey the shared switch
}
setInterval(afkSync, 30e3); setTimeout(afkSync, 1500);
async function afkStopEverywhere() { AFK_SRV = { ...(AFK_SRV || {}), on: false }; await fetch('/api/kv/afk', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ doc: { state: { on: false, beat: Date.now() } } }) }); if (AFK?.on) { AFK.on = false; _afkSaveQ(); } await afkPower({ action: 'awake', on: false }); toast('🌙 AFK mode stopped everywhere'); ctlRefresh?.(); }
// status from the server (polled with the work bar)
async function pollQP() { try { const st = await fetch('/api/status').then(r => r.json()); WORK.qp = st.queuePaused || null; WORK.silent = st.queueSilent || null; } catch (e) {} renderWorkBar(); }
const _renderWorkBarQ = renderWorkBar;
renderWorkBar = function () {
  _renderWorkBarQ(); const w = $('#wbWork'); if (!w) return;
  const n = TASKS.list.length, sp = w.querySelector('span');
  if (WORK.qp) { sp.textContent = `⏸ Everything paused${WORK.qp.freeChat ? ' · GPU free' : ''} · tap to resume`; w.classList.add('qpaused'); w.onclick = () => queuePause(false); }
  else { w.classList.remove('qpaused'); if (WORK.silent && !w.classList.contains('idle')) sp.textContent = '🌙 ' + sp.textContent; if (n && w.classList.contains('idle')) { sp.textContent = `✦ ${TASKS.list[TASKS.list.length - 1].label}${n > 1 ? ` · ${n - 1} more` : ''}`; w.classList.remove('idle'); } }
};
setInterval(pollQP, 5000); setTimeout(pollQP, 1200);

// ----- the Control hub: pause bar on top, the AI tasks list -----
const _ctlRenderQ = ctlRender;
ctlRender = function (d) {
  _ctlRenderQ(d); const body = document.querySelector('#view-hub .ctlbody'); if (!body) return;
  const top = document.createElement('div'); top.className = 'qpbar';
  top.innerHTML = WORK.qp ? `<div><b>⏸ Everything is paused</b><small>since ${new Date(WORK.qp.since).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}${WORK.qp.freeChat ? ' · GPU fully freed' : ' · picture models unloaded'}</small></div><button class="primary" id="qpRes">▶ Resume</button>`
    : `<div><b>Queue</b><small>${[(d.room?.current ? 1 : 0) + (d.room?.line?.length || 0) ? `${(d.room?.current ? 1 : 0) + (d.room?.line?.length || 0)} stories` : '', (d.status?.jobs || []).filter(j => j.state !== 'done').length ? `${(d.status.jobs || []).filter(j => j.state !== 'done').length} pictures` : '', TASKS.list.length ? `${TASKS.list.length} AI tasks` : ''].filter(Boolean).join(' · ') || 'Nothing waiting'}</small></div><div class="row" style="gap:6px">${WORK.silent ? '<button class="primary" id="slOff">🌙 Silent: on · full speed</button>' : '<button class="ghost" id="slOn">🌙 Silent mode</button>'}<button class="ghost" id="qpGo">⏸ Pause everything</button></div>`;
  body.prepend(top);
  const pics = [...body.querySelectorAll('h3')].find(h => /Pictures/.test(h.textContent));
  const box = document.createElement('div');
  box.innerHTML = `<h3>✦ AI tasks</h3>${TASKS.list.length ? TASKS.list.map(t => `<div class="ctlitem ${t.waiting ? 'dim' : 'now'}"><div class="ci"><b>${esc(t.label)}</b><small>${t.waiting ? '⏸ waiting for Resume' : 'working'} · ${Math.round((Date.now() - t.t0) / 1000)} s${t.bg ? ' · background' : ''}</small></div>${t.label.startsWith('Filling') ? '<div class="ca"><button class="ghost sm" data-fstop>⏹ Stop</button></div>' : ''}</div>`).join('') : '<p class="hint">No text or helper tasks running.</p>'}`;
  if (pics) pics.before(box); else body.appendChild(box);
  body.querySelectorAll('.ctlitem').forEach(it => {   // every story in the queue: take it out, delete it, or drop its picture redos
    const id = it.querySelector('[data-open]')?.dataset.open, s = id && d.list.find(x => x.id === id); if (!s) return; const ca = it.querySelector('.ca'); if (!ca) return;
    if (s.redo?.length) { const b = document.createElement('button'); b.className = 'ghost sm'; b.textContent = '✕ Cancel redo'; b.onclick = async () => { if (!(await warnFirst(`Cancel ${s.redo.length} picture redo${s.redo.length > 1 ? 's' : ''} for "${s.title}"?`, ['The pictures stay as they are now.', ...s.redo.slice(0, 6)], 'Cancel redo'))) return ctlRefresh(); await ctlPost(`/api/stories/${id}/unredo`); toast('Redo cancelled'); ctlRefresh(); }; ca.appendChild(b); }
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
  const ghost = d.status?.afkGhost, afkOn = AFK_SRV?.on && Date.now() - (AFK_SRV.beat || 0) < 120e3;
  if (afkOn || ghost) { const a = document.createElement('div'); a.className = 'ctlitem warn';
    a.innerHTML = `<div class="ci"><b>🌙 AFK mode is making new stories by itself</b><small>${afkOn ? `Running in ${AFK_SRV.runner === AFK_TAB ? 'this window' : 'another window (' + esc(AFK_SRV.device || 'PC') + ')'} · ${AFK_SRV.made || 0} made · ${esc(AFK_SRV.phase || '')}` : 'An older window still runs it (it keeps the PC awake and starts stories). Reload or close your other NIGHTDECK windows, or stop it here.'}</small></div><div class="ca"><button class="primary sm" id="afkAll">⏹ Stop AFK everywhere</button></div>`;
    aw.after(a); $('#afkAll').onclick = afkStopEverywhere; }
  box.querySelectorAll('[data-fstop]').forEach(b => b.onclick = () => { if (typeof FILL !== 'undefined') FILL.stop = true; toast('Stopping after the current item'); });
};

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
  d.innerHTML = '<button class="pwr danger" id="hSDel"><b>🗑 Delete story</b><small>With its cast, playthroughs, pictures and queue items (to the trash folder)</small></button>'; body.appendChild(d);
  $('#hSDel').onclick = async () => { closeSheet(); await deleteStoryAll(x); };
};
storyMenu = storyHub;
// the old studio delete does the full clean-up too
deleteStory = async function (s) { if (!s.id) { ST.cur = null; renderStudio(); return; } if (await deleteStoryAll(s)) { ST.cur = null; renderStudio(); } };

// ----- full pages keep the side tabs and the top bar; switching tabs closes them -----
const _showQ = show;
show = function (v, ...a) { $('#assetScr')?.remove(); if ($('#warpScr') && typeof closeWarp === 'function') closeWarp(); return _showQ(v, ...a); };

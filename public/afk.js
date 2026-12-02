// ---------- 🌙 AFK mode: build worlds + stories back to back while you are away, then shut the PC down ----------
// Runs in this page on the PC (keep NIGHTDECK open). The server keeps Windows awake while it runs.
// State lives in localStorage, so a page reload continues where it left off.
const AFK_KEY = 'nd_afk';
let AFK = (() => { try { return JSON.parse(localStorage.getItem(AFK_KEY)) || null; } catch (e) { return null; } })();
const afkSave = () => { try { localStorage.setItem(AFK_KEY, JSON.stringify(AFK)); } catch (e) {} renderAfkBar(); };
const afkPower = (b) => fetch('/api/power', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }).then(r => r.json()).catch(() => ({}));

async function toggleAfterQueue(on) {
  await fetch('/api/power', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'afterQueue', on }) });
  toast(on ? '⏻ The PC will shut down when the queue is done' : 'Shutdown after queue cancelled'); closeSheet();
}
document.addEventListener('click', (e) => { const b = e.target.closest?.('#afkAfterQ'); if (b) toggleAfterQueue(b.dataset.on !== '1'); });
async function openAfkSheet() {
  await listWorlds();
  const aq = (await fetch('/api/status').then(r => r.json()).catch(() => ({}))).afterQueue;
  sheet(`<h3>🌙 AFK mode</h3>
    <div class="pwrlist"><button class="pwr" id="afkAfterQ" data-on="${aq ? 1 : 0}"><b>${aq ? '✅ PC shuts down when the current queue is done' : '⏻ Just shut down when the current queue is done'}</b><small>${aq ? 'Tap to cancel.' : 'No new stories: finish what is writing and queued, then turn the PC off (2-minute warning). Works with this page closed.'}</small></button></div>
    <h4 class="hubsub">Or keep making new ones</h4><p class="hint">NIGHTDECK builds worlds and stories one after another while you are away (writers, critic and art), then shuts the PC down. Keep this page open on the PC; Windows is kept awake while it runs.</p>
    <div class="row wrap"><label class="glabel" style="flex:1;min-width:160px">Stop after<select id="afkMode"><option value="count">a number of stories</option><option value="time">a time limit</option></select></label>
      <label class="glabel" style="flex:1;min-width:120px" id="afkCountL">Stories<input id="afkCount" type="number" min="1" max="20" value="2"></label>
      <label class="glabel" style="flex:1;min-width:120px" id="afkHoursL" hidden>Hours<input id="afkHours" type="number" min="1" max="24" step="0.5" value="8"></label></div>
    <label class="glabel">World<select id="afkWorld"><option value="new">A new world for every story</option>${WORLDS.map(w => `<option value="${w.id}">${esc(w.name)}</option>`).join('')}</select></label>
    <label class="glabel">Ideas <small class="hint">one per line, used in order; empty = surprise me</small><textarea id="afkIdeas" rows="3" placeholder="cyberpunk Osaka with a yakuza princess&#10;wuxia sect war, I am a disgraced sword saint"></textarea></label>
    <div class="row wrap"><label class="glabel" style="flex:1;min-width:160px">Length<select id="afkLen">${LENGTHS.map(([n, t]) => `<option value="${n}" ${n === 4 ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
      <label class="glabel" style="flex:1;min-width:160px">Art<select id="afkArt"><option value="full">Full art</option><option value="none">Text only (much faster)</option></select></label></div>
    <label class="glabel">You <small class="hint">optional: who you want to be in every story; empty = the AI makes a fitting role each time</small><input id="afkWho" placeholder="e.g. a cocky mercenary with a soft spot for strays"></label>
    <label class="switch"><input type="checkbox" id="afkOff" checked><span></span> Shut the PC down when done (2 minutes to cancel)</label>
    <div class="row end"><button class="ghost" id="afkCancel">Cancel</button><button class="primary" id="afkGo">🌙 Start AFK mode</button></div>`);
  $('#afkMode').onchange = () => { const t = $('#afkMode').value === 'time'; $('#afkHoursL').hidden = !t; $('#afkCountL').hidden = t; };
  $('#afkCancel').onclick = closeSheet;
  $('#afkGo').onclick = () => {
    const mode = $('#afkMode').value;
    AFK = { on: true, mode, count: Math.max(1, +$('#afkCount').value || 1), until: Date.now() + (+$('#afkHours').value || 8) * 3600e3, world: $('#afkWorld').value,
      ideas: $('#afkIdeas').value.split('\n').map(x => x.trim()).filter(Boolean), episodes: +$('#afkLen').value, art: $('#afkArt').value, who: $('#afkWho').value.trim(),
      shutdown: $('#afkOff').checked, made: [], durations: [], phase: 'Starting…', started: Date.now(), current: null };
    afkSave(); closeSheet(); afkRun();
  };
}
function renderAfkBar() {
  let el = $('#afkBar');
  if (!AFK?.on) { el?.remove(); return; }
  if (!el) { el = document.createElement('div'); el.id = 'afkBar'; document.body.appendChild(el); }
  const goal = AFK.mode === 'count' ? `${AFK.made.length}/${AFK.count} stories` : `${AFK.made.length} done · until ${new Date(AFK.until).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
  el.innerHTML = `<b>🌙 AFK mode</b><span>${goal} · ${esc(AFK.phase || '')}</span><button id="afkStop">Stop</button>`;
  $('#afkStop').onclick = async () => { if (!confirm('Stop AFK mode? (the story being written keeps going)')) return; AFK.on = false; afkSave(); await afkPower({ action: 'awake', on: false }); toast('AFK mode stopped'); };
}
const afkWait = (ms) => new Promise(r => setTimeout(r, ms));
async function afkRun() {
  if (!AFK?.on || afkRun.busy) return; afkRun.busy = true;
  try {
    await afkPower({ action: 'awake', on: true });
    const avg = () => AFK.durations.length ? AFK.durations.reduce((a, b) => a + b, 0) / AFK.durations.length : (AFK.art === 'none' ? 50 : 100) * 60e3;
    while (AFK.on) {
      // finish the story already in progress (after a reload)
      if (AFK.current?.id) { await afkWatch(AFK.current.id); continue; }
      if (AFK.mode === 'count' && AFK.made.length >= AFK.count) break;
      if (AFK.mode === 'time' && Date.now() + avg() > AFK.until) break;
      const i = AFK.made.length, idea = AFK.ideas[i] || '';
      // 1. world
      let w;
      if (AFK.world === 'new') {
        AFK.phase = `Building world ${i + 1}…`; afkSave();
        const genre = idea ? '' : pick(Object.keys(GENRES))[0];
        const g = await aiWorld(idea, genre, (t) => { AFK.phase = `World ${i + 1}: ${t}`; afkSave(); });
        w = { ...worldExtras(g), name: g.name, tagline: g.tagline, tone: g.tone, lore: g.lore, genre, regions: g.regions || [], factions: g.factions || [], start: g.start || {}, npcs: (g.npcs || []).map(n => ({ ...n, sketch: true })) };
        if (typeof autoLayout === 'function') autoLayout(w);
        w = await putWorld(w);
      } else w = await getWorld(AFK.world);
      // 2. you + 3. baseline (the same AI pitch you would see in the Studio)
      AFK.phase = `Story ${i + 1}: who you are…`; afkSave();
      const me = (await aiRoles(w, AFK.who, 1))[0];
      AFK.phase = `Story ${i + 1}: pitching the baseline…`; afkSave();
      const s = { status: 'draft', worldId: w.id, idea, episodes: AFK.episodes, tone: '', protagonist: { name: S.user, role: me, past: '' }, economy: true,
        art: { style: S.style || 'anime', skip: AFK.art === 'none', full: AFK.art !== 'none', face: addonOk('face'), pos: stylePos(S.style || 'anime'), neg: styleNeg(S.style || 'anime') } };
      const j = await aiBaseline(s, w, me);
      Object.assign(s, { title: j.title, logline: j.logline || '', premise: j.premise, question: j.question || '', tone: j.tone || '', acts: (j.acts || []).slice(0, 3),
        cast: (j.cast || []).filter(c => c?.name && !isMinor(c) && c.name.toLowerCase() !== S.user.toLowerCase()).slice(0, 6) });
      // 4. hand it to the writers' room (server)
      const r = await fetch('/api/stories', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(s) }).then(r => r.json());
      await fetch(`/api/stories/${r.id}/start`, { method: 'POST' });
      AFK.current = { id: r.id, title: s.title, t0: Date.now() }; AFK.phase = `Writing "${s.title}"…`; afkSave();
      await afkWatch(r.id);
    }
  } catch (e) { AFK.phase = '⚠️ ' + e.message + ' (retrying in 1 min)'; afkSave(); afkRun.busy = false; if (AFK.on) setTimeout(afkRun, 60e3); return; }
  afkRun.busy = false;
  if (!AFK?.on) return;
  AFK.on = false; AFK.phase = 'Done'; afkSave(); await afkPower({ action: 'awake', on: false });
  if (typeof renderDeckStories === 'function') renderDeckStories();
  if (AFK.shutdown) afkShutdown(); else toast(`🌙 AFK mode finished: ${AFK.made.length} stories`);
}
async function afkWatch(id) {
  for (;;) {
    const s = await fetch('/api/stories/' + id).then(r => r.json()).catch(() => null);
    if (!AFK.on) return;
    if (!s || s.error === 'no such story') { AFK.current = null; afkSave(); return; }
    AFK.phase = `"${s.title}": ${s.progress?.label || s.status} (${s.progress?.pct ?? 0}%)`; afkSave();
    if (s.status === 'ready' || s.status === 'error') {
      AFK.made.push({ id, title: s.title, ok: s.status === 'ready' }); AFK.durations.push(Date.now() - (AFK.current?.t0 || Date.now())); AFK.current = null; afkSave(); return;
    }
    if (['paused', 'shelved'].includes(s.status)) { AFK.current = null; afkSave(); return; }   // you paused it: AFK leaves it alone
    await afkWait(20e3);
  }
}
async function afkShutdown() {
  const r = await afkPower({ action: 'shutdown', delay: 120 });
  sheet(`<h3>🌙 AFK mode finished</h3><p>${AFK.made.length} stor${AFK.made.length === 1 ? 'y' : 'ies'} ready: ${AFK.made.map(m => esc(m.title)).join(', ')}.</p><p class="hint">The PC shuts down in 2 minutes.</p>
    <div class="row end"><button class="primary" id="afkNoOff">Cancel shutdown</button></div>`);
  $('#afkNoOff').onclick = async () => { await afkPower({ action: 'cancel' }); closeSheet(); toast('Shutdown cancelled'); };
}
// resume after a reload
setTimeout(() => { if (AFK?.on) { renderAfkBar(); afkRun(); } }, 4000);

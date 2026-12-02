// ---------- 🌙 Batch: plan several stories once and add them to the queue (replaces the old AFK mode) ----------
// Only ever starts when you press the button. It plans each story (world, your role, the pitch) right away, puts it in the
// writers' room queue like any other story, and stops. Nothing is resumed after a reload. The queue (pause, silent mode,
// remove, delete) handles the rest; "shut down when the queue is done" turns the PC off at the end.
const AFK_KEY = 'nd_afk';
try { localStorage.removeItem(AFK_KEY); } catch (e) {}   // the old AFK kept itself alive here: gone
let AFK = null;   // kept for older code that checks it; the batch never turns it on
let afkSave = () => {};
const afkPower = (b) => fetch('/api/power', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }).then(r => r.json()).catch(() => ({}));
async function afkRun() {}
function renderAfkBar() { $('#afkBar')?.remove(); }
fetch('/api/kv/afk', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ doc: { state: { on: false, beat: Date.now() } } }) }).catch(() => {});
const BATCH = { on: false, stop: false, done: 0, total: 0, phase: '' };

async function toggleAfterQueue(on) {
  await afkPower({ action: 'afterQueue', on });
  toast(on ? '⏻ The PC will shut down when the queue is done' : 'Shutdown after queue cancelled'); closeSheet();
}
document.addEventListener('click', (e) => { const b = e.target.closest?.('#afkAfterQ'); if (!b) return; const on = b.dataset.on !== '1', m = on ? afkMaxPick() : null; toggleAfterQueue(on).then(() => m && afkMaximize(m)); });
async function openAfkSheet() {
  if (BATCH.on) return toast(`🌙 Already planning: ${BATCH.phase}`);
  await listWorlds();
  const aq = (await fetch('/api/status').then(r => r.json()).catch(() => ({}))).afterQueue;
  sheet(`<h3>🌙 AFK mode</h3>
    <p class="hint">Plan a few stories now (a world, who you are, the pitch) and put them in the writers' room queue. They are written one after another; pause, slow down (silent mode), remove or delete them from the Control hub. Nothing starts by itself later.</p>
    <div class="row wrap"><label class="glabel" style="flex:1;min-width:120px">Stories<input id="afkCount" type="number" min="1" max="20" value="2"></label>
      <label class="glabel" style="flex:2;min-width:180px">World<select id="afkWorld"><option value="new">A new world for every story</option>${WORLDS.map(w => `<option value="${w.id}">${esc(w.name)}</option>`).join('')}</select></label></div>
    <label class="glabel">Ideas <small class="hint">one per line, used in order; empty = surprise me</small><textarea id="afkIdeas" rows="3" placeholder="cyberpunk Osaka with a yakuza princess&#10;wuxia sect war, I am a disgraced sword saint"></textarea></label>
    <div class="row wrap"><label class="glabel" style="flex:1;min-width:160px">Length<select id="afkLen">${LENGTHS.map(([n, t]) => `<option value="${n}" ${n === 4 ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
      <label class="glabel" style="flex:1;min-width:160px">Art<select id="afkArt"><option value="full">Full art</option><option value="none">Text only (much faster)</option></select></label></div>
    <label class="glabel">You <small class="hint">optional: who you want to be in every story; empty = the AI makes a fitting role each time</small><input id="afkWho" placeholder="e.g. a cocky mercenary with a soft spot for strays"></label>
    <label class="switch"><input type="checkbox" id="afkOff" ${aq ? 'checked' : ''}><span></span> Shut the PC down when the whole queue is done (2 minutes to cancel)</label>
    <label class="glabel">…or at the latest at <small class="hint">optional: stops for the night even if stories are unfinished (they stay in the queue)</small><input id="afkBy" type="time"></label>
    <details class="afkmax" id="afkMaxD"><summary><b>🚀 Maximize the PC for the night</b> <small class="hint">close apps you don't need, High performance power plan</small></summary>
      <label class="switch"><input type="checkbox" id="afkMax"><span></span> Free up the PC when the stories are queued (and for "Only shut down…" below, right away)</label>
      <label class="switch"><input type="checkbox" id="afkPowerPlan" checked><span></span> High performance power plan until the queue is done</label>
      <label class="switch"><input type="checkbox" id="afkForce"><span></span> Force-close apps that don't close on their own after 10 s <small class="hint">(unsaved work in them is lost)</small></label>
      <p class="hint">Apps are asked to close politely first, like clicking their ✕. Windows, your GPU driver and NIGHTDECK's own AI services are never touched. Browsers are unticked: this page may be open in one.</p>
      <div id="afkApps" class="afkapps"><p class="hint">Looking at what is running…</p></div></details>
    <div class="row end"><button class="ghost" id="afkCancel">Cancel</button><button class="primary" id="afkGo">Plan and add to the queue</button></div>
    <div class="pwrlist" style="margin-top:12px"><button class="pwr" id="afkAfterQ" data-on="${aq ? 1 : 0}"><b>${aq ? '✅ PC shuts down when the queue is done' : '⏻ Only shut down when the current queue is done'}</b><small>${aq ? 'Tap to cancel.' : 'No new stories: finish what is queued, then turn the PC off. Works with this page closed.'}</small></button></div>`);
  afkPower({ action: 'afkApps' }).then(j => { const box = $('#afkApps'); if (!box) return; const apps = j?.apps || [];
    box.innerHTML = apps.length ? apps.map(a => `<label class="afkapp"><input type="checkbox" data-afkapp="${esc(a.name)}" ${a.pick ? 'checked' : ''}> <b>${esc(a.label)}</b> <small>${a.mb >= 1024 ? (a.mb / 1024).toFixed(1) + ' GB' : a.mb + ' MB'}${a.browser ? ' · browser' : ''}</small></label>`).join('') : '<p class="hint">Nothing big is running. 👍</p>'; });
  $('#afkCancel').onclick = closeSheet;
  $('#afkGo').onclick = () => {
    const o = { count: Math.max(1, Math.min(20, +$('#afkCount').value || 1)), world: $('#afkWorld').value, ideas: $('#afkIdeas').value.split('\n').map(x => x.trim()).filter(Boolean),
      episodes: +$('#afkLen').value, art: $('#afkArt').value, who: $('#afkWho').value.trim(), shutdown: $('#afkOff').checked, by: afkByTime($('#afkBy').value), maximize: afkMaxPick() };
    closeSheet(); planBatch(o);
  };
}
// plan the stories one by one and queue each as soon as it is planned (shows in the Control hub while it plans)
// what "Maximize the PC" should do (read from the AFK sheet), or null
function afkMaxPick() { if (!$('#afkMax')?.checked) return null; return { names: [...document.querySelectorAll('[data-afkapp]:checked')].map(i => i.dataset.afkapp), force: !!$('#afkForce')?.checked, power: !!$('#afkPowerPlan')?.checked }; }
async function afkMaximize(m) { if (!m) return; toast(`🚀 Freeing up the PC: closing ${m.names.length} app${m.names.length === 1 ? '' : 's'}${m.power ? ', High performance power plan' : ''}…`); const r = await afkPower({ action: 'afkFree', ...m }).catch(() => null); if (r?.closed) toast(`🚀 PC freed up${r.closed.length ? ': ' + r.closed.join(', ') : ''}`); }
function afkByTime(v) { if (!/^\d\d:\d\d$/.test(v || '')) return 0; const [h, m] = v.split(':').map(Number), d = new Date(); d.setHours(h, m, 0, 0); if (d < Date.now() + 10 * 60e3) d.setDate(d.getDate() + 1); return d.getTime(); }   // next time it is that o'clock
async function planBatch(o) {
  Object.assign(BATCH, { on: true, stop: false, done: 0, total: o.count, phase: 'Starting…' });
  toast(`🌙 Planning ${o.count} stor${o.count === 1 ? 'y' : 'ies'} for the queue. Keep this page open until they are all queued (a few minutes).`);
  const step = (t) => { BATCH.phase = t; if (typeof ctlKick === 'function') ctlKick(); };
  try {
    for (let i = 0; i < o.count && !BATCH.stop; i++) {
      const idea = o.ideas[i] || '';
      let w;
      if (o.world === 'new') {
        step(`Story ${i + 1} of ${o.count}: building its world…`);
        const genre = idea ? '' : pick(Object.keys(GENRES))[0];
        const g = await aiWorld(idea, genre, (t) => step(`Story ${i + 1} of ${o.count}: world ${t}`));
        w = { ...worldExtras(g), name: g.name, tagline: g.tagline, tone: g.tone, lore: g.lore, genre, regions: g.regions || [], factions: g.factions || [], start: g.start || {}, npcs: (g.npcs || []).map(n => ({ ...n, sketch: true })) };
        if (typeof autoLayout === 'function') autoLayout(w);
        w = await putWorld(w);
      } else w = await getWorld(o.world);
      if (BATCH.stop) break;
      step(`Story ${i + 1} of ${o.count}: who you are…`);
      const me = (await aiRoles(w, o.who, 1))[0];
      step(`Story ${i + 1} of ${o.count}: pitching the story…`);
      const sty = (w.artStyle?.model && STY.find(x => x.id === w.artStyle.model && x.installed)) ? w.artStyle.model : (S.style || 'anime');
      const s = { status: 'draft', worldId: w.id, idea, episodes: o.episodes, tone: '', protagonist: { name: S.user, role: me, past: '' }, economy: true, artStyle: w.artStyle || S.artStyle || null,
        art: { style: sty, skip: o.art === 'none', full: o.art !== 'none', face: addonOk('face'), pos: stylePos(sty), neg: styleNeg(sty) } };
      const j = await aiBaseline(s, w, me);
      Object.assign(s, { title: j.title, logline: j.logline || '', premise: j.premise, question: j.question || '', tone: j.tone || '', acts: (j.acts || []).slice(0, 3),
        cast: (j.cast || []).filter(c => c?.name && !isMinor(c) && c.name.toLowerCase() !== S.user.toLowerCase()).slice(0, 6) });
      if (BATCH.stop) break;
      const r = await fetch('/api/stories', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(s) }).then(r => r.json());
      await fetch(`/api/stories/${r.id}/start`, { method: 'POST' });
      BATCH.done++; step(`Queued "${s.title}"`); toast(`🌙 "${s.title}" added to the queue (${BATCH.done}/${o.count})`);
    }
    if (o.shutdown && BATCH.done) await afkPower({ action: 'afterQueue', on: true, by: o.by || 0 });
    if (o.maximize && BATCH.done) await afkMaximize(o.maximize);   // after planning: this page may live in a browser
    toast(BATCH.stop ? `🌙 Stopped: ${BATCH.done} stor${BATCH.done === 1 ? 'y' : 'ies'} queued` : `🌙 All ${BATCH.done} stories are in the queue${o.shutdown ? '; the PC shuts down when the queue is done' : ''}`);
  } catch (e) { toast(`⚠️ Planning stopped: ${e.message} (${BATCH.done} queued)`); }
  finally { BATCH.on = false; BATCH.phase = ''; if (typeof renderDeckStories === 'function') renderDeckStories(); if (typeof ctlRefresh === 'function') ctlRefresh(); }
}

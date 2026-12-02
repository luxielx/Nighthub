// ---------- Control Hub: everything NIGHTDECK is doing right now, with jump-to and safe controls ----------
const SVC_NAME = { kobold: 'Chat AI', comfy: 'Pictures (ComfyUI)', tts: 'Voice', vision: 'Vision (reads images)' };
const CTL = { open: false, timer: null, data: null };
async function ctlLoad() {
  const [stories, status, room, perf] = await Promise.all([
    fetch('/api/stories').then(r => r.json()).catch(() => []), fetch('/api/status').then(r => r.json()).catch(() => ({})),
    fetch('/api/storyroom').then(r => r.json()).catch(() => ({})), fetch('/api/perf').then(r => r.json()).catch(() => null)]);
  const list = stories.stories || stories;
  return { list: Array.isArray(list) ? list : [], status, room, perf };
}
// what would break if this is stopped (shown before any stop / switch)
function consequences(kind, d, extra = {}) {
  const out = [], st = d.status || {}, jobs = (st.jobs || []).filter(j => j.state !== 'done' && j.state !== 'error');
  const writing = d.list.find(s => s.id === d.room?.current?.id), queued = (d.room?.line || []).map(id => d.list.find(s => s.id === id)).filter(Boolean);
  const pics = jobs.map(j => j.storyRoom ? `"${j.title}": ${j.label || 'a story picture'}` : 'a picture you asked for in a chat');
  if (kind === 'kobold') {
    if (writing && !jobs.some(j => j.storyRoom)) out.push(`The writers' room is writing "${writing.title}" (${writing.progress?.label || writing.progress?.stageName || 'working'}). The step it is on stops and is redone from its start when the chat AI is back. Finished steps are kept.`);
    out.push('Chats, adventures and story play get no replies until the chat AI is started again.');
    if (queued.length) out.push(`${queued.length} queued stor${queued.length > 1 ? 'ies wait' : 'y waits'} until then.`);
  }
  if (kind === 'comfy') {
    if (pics.length) out.push(`${pics.length} picture${pics.length > 1 ? 's' : ''} in progress or waiting will be lost: ${pics.join('; ')}.`);
    if (jobs.some(j => j.storyRoom)) out.push('Story pictures that fail are marked failed; you can redo them later from that story\'s Assets.');
    out.push('Pictures, stickers and expressions cannot be made until it is started again.');
  }
  if (kind === 'tts') out.push('Voice replies stop until it is started again.');
  if (kind === 'vision') out.push('Characters cannot look at images you send until it is started again.');
  if (kind === 'job') { const j = extra.job; out.push(j.storyRoom ? `This picture for "${j.title}" (${j.label || 'story picture'}) is lost and marked failed. The writers' room moves on to the next one; redo it later from Assets.` : 'This picture is lost. Nothing else is affected.'); }
  if (kind === 'pause') {
    const s = extra.story;
    out.push(d.room?.current?.id === s.id ? `The step it is on (${s.progress?.label || 'current step'}) stops; when you resume, that step starts again from its beginning. Everything finished is kept.` : 'It leaves the queue; nothing it already made is lost. Resume puts it back at the end of the queue.');
    if (d.room?.current?.id === s.id && queued.length) out.push(`The next story in line, "${queued[0].title}", starts right away.`);
    if (st.afterQueue) out.push('The PC shuts down when the queue is done: a paused story does not count, so the PC may shut down without it.');
  }
  if (kind === 'model') {
    if (writing) out.push(`The writers' room is working on "${writing.title}". Switching reloads the chat AI (about 20 s); a step being written is redone.`);
    if (jobs.length) out.push(`${jobs.length} picture${jobs.length > 1 ? 's are' : ' is'} being made; the switch waits for the GPU, it does not cancel them.`);
    out.push('Your current chats keep their history; replies come from the new model.');
  }
  return out;
}
function warnFirst(title, items, okLabel = 'Stop anyway') {
  return new Promise(res => {
    sheet(`<h3>${esc(title)}</h3>${items.length ? `<ul class="ctlwarn">${items.map(i => `<li>${esc(i)}</li>`).join('')}</ul>` : '<p class="hint">Nothing else is affected.</p>'}
      <div class="row end"><button class="ghost" id="cwNo">Keep it running</button><button class="primary danger" id="cwYes">${esc(okLabel)}</button></div>`);
    $('#cwNo').onclick = () => { closeSheet(); res(false); }; $('#cwYes').onclick = () => { closeSheet(); res(true); };
  });
}
const ctlPost = (u, b) => fetch(u, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b || {}) }).then(r => r.json()).catch(() => ({}));
function ctlRender(d) {
  const el = $('#view-hub'); if (!el) return;
  const st = d.status || {}, svc = st.services || {}, jobs = (st.jobs || []).filter(j => j.state !== 'done');
  const cur = d.list.find(s => s.id === d.room?.current?.id), line = (d.room?.line || []).map(id => d.list.find(s => s.id === id)).filter(Boolean);
  const idle = d.list.filter(s => ['paused', 'error'].includes(s.status));
  const pct = (s) => s.progress?.pct ?? 0;
  const p = d.perf;
  const afk = typeof AFK !== 'undefined' && AFK?.on ? AFK : null;
  el.querySelector('.ctlbody').innerHTML = `
    ${p ? `<div class="ctlperf"><span>GPU <b>${p.gpu == null ? '–' : p.gpu.toFixed(0) + '%'}</b></span><span>VRAM <b>${p.vram == null ? '–' : (p.vram / 1e9).toFixed(1)}/${(p.vramTotal / 1e9).toFixed(0)} GB</b></span><span>CPU <b>${p.cpu == null ? '–' : p.cpu.toFixed(0) + '%'}</b></span><span>RAM <b>${(p.ramUsed / 1e9).toFixed(1)}/${(p.ramTotal / 1e9).toFixed(0)} GB</b></span></div>` : ''}
    <h3>✍ Writers' room</h3>
    ${cur ? `<div class="ctlitem now"><div class="ci"><b>${esc(cur.title)}</b><small>${esc(cur.progress?.stageName || '')} · ${esc(cur.progress?.label || cur.status)}${cur.redo?.length ? ` · 🔁 ${cur.redo.length} to redo` : ''}</small><div class="cbar"><i style="width:${pct(cur)}%"></i></div></div>
      <div class="ca"><button class="ghost sm" data-open="${cur.id}">Open</button><button class="ghost sm" data-assets="${cur.id}">🖼 Assets</button><button class="ghost sm" data-pause="${cur.id}">⏸ Pause</button></div></div>` : '<p class="hint">Not writing anything right now.</p>'}
    ${line.map((s, i) => `<div class="ctlitem"><div class="ci"><b>${i + 1}. ${esc(s.title)}</b><small>${s.redo?.length ? `🔁 Redo ${s.redo.length} picture${s.redo.length > 1 ? 's' : ''}: ${esc(s.redo.slice(0, 3).join(', '))}${s.redo.length > 3 ? ` +${s.redo.length - 3}` : ''}` : `Queued${s.playable ? ' · playable, redoing pictures' : ''} · ${pct(s)}%`}${s.progress?.label && !s.redo?.length ? ' · ' + esc(s.progress.label) : ''}</small></div>
      <div class="ca">${i ? `<button class="ghost sm" data-first="${s.id}">⬆ Next</button>` : ''}<button class="ghost sm" data-open="${s.id}">Open</button><button class="ghost sm" data-pause="${s.id}">⏸ Remove</button></div></div>`).join('')}
    ${idle.map(s => `<div class="ctlitem dim"><div class="ci"><b>${esc(s.title)}</b><small>${s.status === 'error' ? '⚠ ' + esc(s.error || 'stopped') : 'Paused'} · ${pct(s)}%</small></div>
      <div class="ca"><button class="ghost sm" data-resume="${s.id}">▶ Resume</button><button class="ghost sm" data-open="${s.id}">Open</button></div></div>`).join('')}
    <h3>🖼 Pictures</h3>
    ${jobs.length ? jobs.map(j => `<div class="ctlitem ${j.state === 'running' ? 'now' : ''}"><div class="ci"><b>${j.storyRoom ? esc(j.title || 'Story') + ': ' + esc(j.label || 'picture') : 'Chat picture'}</b>
      <small>${esc(j.phase || j.state)}${j.position > 1 ? ` · #${j.position} in line` : ''} · ${j.elapsed}s</small>${j.steps ? `<div class="cbar"><i style="width:${100 * j.step / j.steps}%"></i></div>` : ''}</div>
      <div class="ca">${j.story ? `<button class="ghost sm" data-assets="${j.story}">Open</button>` : ''}<button class="ghost sm" data-cancel="${j.id}">✕ Cancel</button></div></div>`).join('') : '<p class="hint">No pictures being made.</p>'}
    <h3>⚙ AI services</h3>
    ${Object.entries(SVC_NAME).map(([k, n]) => { const s = svc[k]?.state || (typeof svc[k] === 'string' ? svc[k] : 'stopped'), on = ['running', 'external', 'starting'].includes(s);
      return `<div class="ctlitem"><div class="ci"><b><span class="cdot ${on ? 'on' : s === 'paused' ? 'mid' : ''}"></span>${n}</b><small>${esc(s)}${k === 'kobold' && st.chatModel ? ' · ' + esc(st.chatModel) : ''}${s === 'paused' ? ' (lent the GPU to pictures; comes back by itself)' : ''}</small></div>
      <div class="ca">${on ? `<button class="ghost sm" data-svc="${k}" data-act="restart">↻ Restart</button><button class="ghost sm" data-svc="${k}" data-act="stop">⏹ Stop</button>` : `<button class="ghost sm" data-svc="${k}" data-act="start">▶ Start</button>`}</div></div>`; }).join('')}
    <h3>🌙 Automation</h3>
    <div class="ctlitem"><div class="ci"><b>AFK mode</b><small>${afk ? esc(AFK.phase || 'running') : 'Off'}</small></div><div class="ca">${afk ? '<button class="ghost sm" id="ctlAfkStop">⏹ Stop AFK</button>' : '<button class="ghost sm" id="ctlAfk">Set up</button>'}</div></div>
    <div class="ctlitem"><div class="ci"><b>Shut down after the queue</b><small>${st.afterQueue ? 'On: the PC turns off when the writers\' room is done' : 'Off'}</small></div><div class="ca"><button class="ghost sm" id="ctlAQ">${st.afterQueue ? 'Turn off' : 'Turn on'}</button></div></div>
    ${st.pcShutdownAt ? `<div class="ctlitem warn"><div class="ci"><b>⏻ The PC shuts down at ${new Date(st.pcShutdownAt).toLocaleTimeString()}</b></div><div class="ca"><button class="primary sm" id="ctlNoOff">Cancel shutdown</button></div></div>` : ''}`;
  const B = (sel, fn) => el.querySelectorAll(sel).forEach(b => b.onclick = () => fn(b));
  B('[data-open]', b => { closeCtl(); openStudio(b.dataset.open); });
  B('[data-assets]', b => { closeCtl(); openStoryAssets(b.dataset.assets); });
  B('[data-first]', async b => { await ctlPost(`/api/stories/${b.dataset.first}/first`); ctlRefresh(); });
  B('[data-resume]', async b => { await ctlPost(`/api/stories/${b.dataset.resume}/start`); ctlRefresh(); });
  B('[data-pause]', async b => { const s = d.list.find(x => x.id === b.dataset.pause); if (await warnFirst(`Pause "${s.title}"?`, consequences('pause', d, { story: s }), 'Pause it')) { await ctlPost(`/api/stories/${s.id}/pause`); toast('Paused'); } ctlRefresh(); });
  B('[data-cancel]', async b => { const j = jobs.find(x => x.id === b.dataset.cancel); if (await warnFirst('Cancel this picture?', consequences('job', d, { job: j }), 'Cancel picture')) { await fetch('/api/jobs/' + j.id, { method: 'DELETE' }); toast('Cancelled'); } ctlRefresh(); });
  B('[data-svc]', async b => { const k = b.dataset.svc, a = b.dataset.act;
    if (a !== 'start' && !(await warnFirst(`${a === 'stop' ? 'Stop' : 'Restart'} ${SVC_NAME[k]}?`, consequences(k, d), a === 'stop' ? 'Stop anyway' : 'Restart anyway'))) return ctlRefresh();
    await ctlPost(`/api/service/${k}/${a}`); toast(`${SVC_NAME[k]}: ${a}`); setTimeout(ctlRefresh, 800); });
  const on = (id, fn) => { const b = $('#' + id); if (b) b.onclick = fn; };
  on('ctlAfk', () => { closeCtl(); openAfkSheet(); });
  on('ctlAfkStop', async () => { if (await warnFirst('Stop AFK mode?', ['It stops starting new stories. The story being written now keeps going in the writers\' room; the PC will not shut down by itself.'], 'Stop AFK')) { AFK.on = false; afkSave?.(); afkPower?.({ action: 'awake', on: false }); toast('AFK mode stopped'); } ctlRefresh(); });
  on('ctlAQ', async () => { await ctlPost('/api/power', { action: 'afterQueue', on: !st.afterQueue }); ctlRefresh(); });
  on('ctlNoOff', async () => { await ctlPost('/api/power', { action: 'cancel' }); toast('Shutdown cancelled'); ctlRefresh(); });
}
async function ctlRefresh() { if (!CTL.open) return; CTL.data = await ctlLoad(); ctlRender(CTL.data); }
function openCtl() {
  CTL.open = true; let el = $('#ctlScr');
  if (!el) { el = document.createElement('div'); el.id = 'ctlScr'; el.innerHTML = `<div class="asthead"><button class="ghost sm" id="ctlClose">✕</button><h2>Control hub</h2><span class="hint">Everything NIGHTDECK is doing</span></div><div class="ctlbody"><p class="hint">Loading…</p></div>`; document.body.appendChild(el); }
  $('#ctlClose').onclick = closeCtl; ctlRefresh(); clearInterval(CTL.timer); CTL.timer = setInterval(ctlRefresh, 3000);
}
function closeCtl() { CTL.open = false; clearInterval(CTL.timer); $('#ctlScr')?.remove(); }
// the work bar opens the hub

// warn before switching the chat model while things are running
document.addEventListener('click', async (e) => {
  const b = e.target.closest?.('[data-buse]'); if (!b || b.dataset.ok) return;
  const busy = typeof WORK !== 'undefined' && (['writing', 'painting'].includes(WORK.story?.status) || WORK.jobs?.length);
  if (!busy) return;   // nothing running: no need to ask
  e.stopImmediatePropagation(); e.preventDefault();
  const d = await ctlLoad(); const items = consequences('model', d);
  if (await warnFirst('Switch the chat model now?', items, 'Switch')) { b.dataset.ok = '1'; b.click(); delete b.dataset.ok; }
}, true);

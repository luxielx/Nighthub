// ---------- background work bar: what NIGHTDECK is doing right now; tap to jump there ----------
let WORK = { story: null, jobs: [] };
async function pollWork() {
  try {
    const [stories, status] = await Promise.all([fetch('/api/stories').then(r => r.json()).catch(() => []), fetch('/api/status').then(r => r.json()).catch(() => ({}))]);
    WORK.story = stories.find(s => ['writing', 'painting'].includes(s.status)) || stories.find(s => s.status === 'queued') || null;
    WORK.queued = stories.filter(s => s.status === 'queued').length;
    WORK.jobs = (status.jobs || []).filter(j => j.state !== 'done'); WORK.afterQueue = !!status.afterQueue;
    if (status.cFree != null && status.cFree < 10e9 && !WORK.cWarned) { WORK.cWarned = true; toast(`⚠️ Disk C is almost full: ${(status.cFree / 1e9).toFixed(1)} GB free`); }
  } catch (e) {}
  renderWorkBar();
}
function renderWorkBar() {
  // always there: what is running (left, tap = Control hub) and GPU/VRAM (right, tap = details)
  let el = $('#workBar');
  if (!el) { el = document.createElement('div'); el.id = 'workBar'; el.innerHTML = '<div id="wbWork"><i></i><span></span><b></b></div><div id="wbPerf" title="Performance: tap for details"></div>'; document.body.appendChild(el);
    $('#wbPerf').onclick = (e) => { e.stopPropagation(); togglePerf?.(); }; }
  const s = WORK.story, j = WORK.jobs[0], w = $('#wbWork');
  const pct = s ? (s.progress?.pct ?? 0) : j?.steps ? Math.round(100 * j.step / j.steps) : 0;
  const label = s ? `${s.status === 'painting' ? '🎨' : s.status === 'queued' ? '⏳' : '✍'} ${s.title}: ${s.progress?.label || s.status}${WORK.queued > (s.status === 'queued' ? 1 : 0) ? ` · ${WORK.queued} queued` : ''}`
    : j ? `🖼 ${j.kind === 'video' ? 'Video' : 'Picture'}: ${j.phase || j.state}${WORK.jobs.length > 1 ? ` · ${WORK.jobs.length - 1} more` : ''}` : 'Nothing running';
  w.classList.toggle('idle', !s && !j);
  const afk = typeof AFK !== 'undefined' && AFK?.on ? `🌙 AFK ${AFK.made?.length || 0}/${AFK.mode === 'count' ? AFK.count : '∞'} · ` : '';
  w.querySelector('i').style.width = pct + '%'; w.querySelector('span').textContent = (WORK.afterQueue ? '⏻ ' : '') + afk + label; w.querySelector('b').textContent = s || j ? pct + '%' : '';
  w.title = 'Tap to open the Control hub';
  w.onclick = () => show('hub');
}
setInterval(pollWork, 5000); setTimeout(pollWork, 1500);
// the AFK bar jumps to the story it is waiting on
document.addEventListener('click', (e) => { const b = e.target.closest?.('#afkBar span'); if (b && typeof AFK !== 'undefined' && AFK?.current?.id) openStudio(AFK.current.id); });

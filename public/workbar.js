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
  let el = $('#workBar');
  const s = WORK.story, j = WORK.jobs[0];
  if (!s && !j) { el?.remove(); return; }
  if (!el) { el = document.createElement('div'); el.id = 'workBar'; document.body.appendChild(el); }
  const pct = s ? (s.progress?.pct ?? 0) : j?.steps ? Math.round(100 * j.step / j.steps) : 0;
  const label = s ? `${s.status === 'painting' ? '🎨' : s.status === 'queued' ? '⏳' : '✍'} ${s.title}: ${s.progress?.label || s.status}${WORK.queued > (s.status === 'queued' ? 1 : 0) ? ` · ${WORK.queued} queued` : ''}`
    : `🖼 ${j.kind === 'video' ? 'Video' : 'Picture'}: ${j.phase || j.state}${WORK.jobs.length > 1 ? ` · ${WORK.jobs.length - 1} more` : ''}`;
  el.innerHTML = `<i style="width:${pct}%"></i><span>${WORK.afterQueue ? '⏻ ' : ''}${esc(label)}</span><b>${pct}%</b>`;
  el.title = 'Tap to open';
  el.onclick = () => { if (s) openStudio(s.id); else show('system'); };
}
setInterval(pollWork, 5000); setTimeout(pollWork, 1500);
// the AFK bar jumps to the story it is waiting on
document.addEventListener('click', (e) => { const b = e.target.closest?.('#afkBar span'); if (b && typeof AFK !== 'undefined' && AFK?.current?.id) openStudio(AFK.current.id); });

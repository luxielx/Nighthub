// ---------- 📈 performance panel (CPU / RAM / GPU / VRAM) + prompt review before generating ----------
const PERFV = { open: false, hist: { cpu: [], ram: [], gpu: [], vram: [] }, timer: null };
const pgb = (b) => b == null ? '–' : (b / 1e9).toFixed(1);
function perfSpark(arr) {
  if (arr.length < 2) return '';
  const w = 120, h = 26, pts = arr.map((v, i) => `${(i / (arr.length - 1)) * w},${h - (Math.max(0, Math.min(100, v)) / 100) * h}`).join(' ');
  return `<svg class="pspark" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none"><polyline points="${pts}" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>`;
}
function perfRow(label, pct, text, key) {
  const lvl = pct == null ? '' : pct > 90 ? 'hot' : pct > 70 ? 'warm' : '';
  return `<div class="prow ${lvl}"><div class="ph"><b>${label}</b><span>${text}</span></div><div class="pbar"><i style="width:${pct == null ? 0 : Math.min(100, pct)}%"></i></div>${perfSpark(PERFV.hist[key])}</div>`;
}
async function perfTick() {
  const d = await fetch('/api/perf').then(r => r.json()).catch(() => null); if (!d) return;
  const ramP = 100 * d.ramUsed / d.ramTotal, vramP = d.vram != null ? 100 * d.vram / d.vramTotal : null;
  const push = (k, v) => { if (v == null) return; const a = PERFV.hist[k]; a.push(v); if (a.length > 60) a.shift(); };
  push('cpu', d.cpu); push('ram', ramP); push('gpu', d.gpu); push('vram', vramP);
  // the small pill (always there)
  const pill = $('#perfPill');
  if (pill) { const hot = Math.max(d.gpu || 0, vramP || 0) > 90;
    pill.classList.toggle('hot', hot);
    pill.innerHTML = `<span class="pdot"></span>GPU <b>${d.gpu == null ? '–' : d.gpu.toFixed(0) + '%'}</b><em>·</em>VRAM <b>${pgb(d.vram)}G</b>`; }
  if (!PERFV.open) return;
  const run = Object.entries(d.services || {}).filter(([, v]) => ['running', 'external', 'starting'].includes(v)).map(([k]) => ({ kobold: 'Chat AI', comfy: 'Pictures', tts: 'Voice', vision: 'Vision' }[k] || k));
  const el = $('#perfBox'); if (!el) return;
  el.querySelector('.pbody').innerHTML =
    perfRow('GPU', d.gpu, d.gpu == null ? 'reading…' : `${d.gpu.toFixed(0)}%`, 'gpu') +
    perfRow('VRAM', vramP, `${pgb(d.vram)} / ${pgb(d.vramTotal)} GB`, 'vram') +
    perfRow('CPU', d.cpu, d.cpu == null ? '…' : `${d.cpu.toFixed(0)}%`, 'cpu') +
    perfRow('RAM', ramP, `${pgb(d.ramUsed)} / ${pgb(d.ramTotal)} GB`, 'ram') +
    `<p class="hint pfoot">Running: ${run.length ? run.join(' · ') : 'nothing'}</p><button class="ghost sm pctl" id="perfCtl">Open control hub</button>`;
  const c = $('#perfCtl'); if (c) c.onclick = () => { togglePerf(false); openCtl(); };
}
function togglePerf(force) {
  PERFV.open = force ?? !PERFV.open; localStorage.perfOpen = PERFV.open ? '1' : '';
  $('#perfBox')?.remove(); $('#perfPill')?.classList.toggle('open', PERFV.open);
  clearInterval(PERFV.timer); PERFV.timer = setInterval(perfTick, PERFV.open ? 2000 : 5000);
  if (PERFV.open) {
    const el = document.createElement('div'); el.id = 'perfBox';
    el.innerHTML = `<div class="phead"><b>Performance</b><button class="ghost sm" id="perfX" title="Minimize">–</button></div><div class="pbody"><p class="hint">Reading…</p></div>`;
    document.body.appendChild(el); $('#perfX').onclick = () => togglePerf(false);
  }
  perfTick();
}
// the minimized pill: tap for details
(function () {
  const b = document.createElement('button'); b.id = 'perfPill'; b.title = 'Performance: tap for details';
  b.innerHTML = '<span class="pdot"></span>GPU <b>…</b>'; b.onclick = () => togglePerf(); document.body.appendChild(b);
  setTimeout(() => togglePerf(!!localStorage.perfOpen), 600);
})();

// ----- review / edit an image prompt before it is generated (Settings: "Ask me before generating") -----
function reviewPrompt(wf) {
  return new Promise((ok, bad) => {
    sheet(`<h3>Edit the prompt</h3><p class="hint">This is exactly what goes to the picture model. Change anything, then generate.</p>
      <label class="glabel">Positive<textarea id="rpPos" rows="7">${esc(wf['6'].inputs.text)}</textarea></label>
      <label class="glabel">Negative<textarea id="rpNeg" rows="4">${esc(wf['7']?.inputs?.text || '')}</textarea></label>
      <label class="row" style="gap:8px;margin:8px 0"><input type="checkbox" id="rpAsk" ${S.askPrompt ? 'checked' : ''}> Always ask me before generating</label>
      <div class="row end"><button class="ghost" id="rpCancel">Cancel</button><button class="primary" id="rpGo">Generate</button></div>`);
    const done = (go) => { S.askPrompt = $('#rpAsk').checked; saveSettings(); if (go) { wf['6'].inputs.text = $('#rpPos').value; if (wf['7']) wf['7'].inputs.text = $('#rpNeg').value; } closeSheet(); go ? ok() : bad(new Error('cancelled')); };
    $('#rpGo').onclick = () => done(true); $('#rpCancel').onclick = () => done(false);
  });
}
// Settings: the switch
(function () {
  const v = document.getElementById('view-system'); if (!v) return;
  const box = document.createElement('div'); box.className = 'card setpick';
  box.innerHTML = `<label class="row" style="gap:10px;align-items:center"><input type="checkbox" id="setAskPrompt"> <span><b>Edit picture prompts before generating</b><br><small class="hint">Shows the full prompt for every picture you start in the app, so you can change it first. Story redos have their own "Edit the prompt first" box.</small></span></label>`;
  v.prepend(box);
  const cb = box.querySelector('#setAskPrompt'); cb.checked = !!S.askPrompt; cb.onchange = () => { S.askPrompt = cb.checked; saveSettings(); };
})();

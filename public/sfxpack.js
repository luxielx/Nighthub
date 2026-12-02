// ---------- 🔊 real sound effects: your own file for an effect first, then the downloaded game sound pack, then the old synth beeps ----------
const SFX = { idx: null, buf: {}, last: {} };
const SFX_NAMES = { click: 'Tap', open: 'Open', close: 'Close', success: 'Success roll', crit: 'Critical', fail: 'Failed roll', fumble: 'Fumble', dice: 'Dice', hit: 'Battle hit', skill: 'Battle skill', battle: 'Battle start', ko: 'Knock-out',
  level: 'Level up / SR', ssr: 'SSR pull', item: 'Item / coins', gift: 'Gift', quest: 'Quest', meet: 'New person', text: 'New text', date: 'Date yes' };
async function sfxLoad() { SFX.idx = await fetch('/api/sfx').then(r => r.json()).catch(() => null); return SFX.idx; }
async function sfxBuf(url) {
  if (SFX.buf[url]) return SFX.buf[url];
  _ac ||= new (window.AudioContext || window.webkitAudioContext)();
  const a = await fetch(url).then(r => r.arrayBuffer()); return (SFX.buf[url] = await _ac.decodeAudioData(a));
}
function sfxPlayUrl(url, vol = 1, at = 0, rate = 1) {
  sfxBuf(url).then(b => { const s = _ac.createBufferSource(), g = _ac.createGain(); s.buffer = b; s.playbackRate.value = rate; g.gain.value = vol * (S.sfxVol ?? 0.7); s.connect(g).connect(_ac.destination); s.start(_ac.currentTime + at); }).catch(() => {});
}
const _sfxSynth = sfx;
sfx = function (kind) {
  if (S.sfx === false) return;
  const k = SFX.idx?.kinds?.[kind], list = k?.custom?.length ? k.custom : k?.pack || [];
  if (!list.length) return _sfxSynth(kind);
  if (Date.now() - (SFX.last[kind] || 0) < 60) return; SFX.last[kind] = Date.now();   // no machine-gun repeats
  const pick = () => list[Math.floor(Math.random() * list.length)];
  if (kind === 'dice' && !k.custom?.length) { for (let i = 0; i < 4; i++) sfxPlayUrl(pick(), 0.55, i * 0.09 + Math.random() * 0.04, 0.9 + Math.random() * 0.3); return; }   // a tumbling die
  sfxPlayUrl(pick(), 1, 0, k.custom?.length ? 1 : 0.95 + Math.random() * 0.1);
};
sfxLoad().then(i => { if (i && !i.installed && !i.dl && S.sfxAuto !== false) { fetch('/api/sfx/install', { method: 'POST' }); S.sfxAuto = false; saveSettings(); setTimeout(sfxLoad, 20e3); } });
// a few new moments get sounds too
const _phoneRefreshS = phoneRefresh;
phoneRefresh = async function () { const before = typeof unreadTotal === 'function' ? unreadTotal() : 0; await _phoneRefreshS(); if (unreadTotal() > before) sfx('text'); };
// Settings → Sound effects: hear each one, replace it with your own file, or go back to the pack
function openSfxSheet() {
  const i = SFX.idx || { kinds: {} };
  sheet(`<h3>🔊 Sound effects</h3><p class="hint">${i.installed ? 'The game sound pack is installed (Kenney, free to use).' : i.dl ? `Downloading the sound pack… ${i.dl.done}/${i.dl.total}` : 'The sound pack is not installed yet.'} Replace any effect with your own file (.ogg, .mp3, .wav).</p>
    <label class="glabel">Volume<input type="range" id="sxVol" min="0" max="1" step="0.05" value="${S.sfxVol ?? 0.7}"></label>
    <div class="sxlist">${Object.entries(SFX_NAMES).map(([k, n]) => { const x = i.kinds?.[k] || {}; return `<div class="sxrow"><button class="ghost sm" data-sxp="${k}">▶</button><div><b>${n}</b><small>${x.custom?.length ? 'your file' : x.pack?.length ? `pack (${x.pack.length} variant${x.pack.length > 1 ? 's' : ''})` : 'synth beep'}</small></div>
      <label class="ghost sm btnlike">Replace<input type="file" accept=".ogg,.mp3,.wav,.m4a" data-sxu="${k}" hidden></label>${x.custom?.length ? `<button class="ghost sm" data-sxd="${k}">Reset</button>` : ''}</div>`; }).join('')}</div>
    <div class="row end">${i.installed ? '' : '<button class="primary" id="sxInst">Download the sound pack</button>'}</div>`);
  $('#sxVol').oninput = (e) => { S.sfxVol = +e.target.value; saveSettings(); };
  document.querySelectorAll('[data-sxp]').forEach(b => b.onclick = () => sfx(b.dataset.sxp));
  document.querySelectorAll('[data-sxu]').forEach(inp => inp.onchange = async () => { const f = inp.files[0]; if (!f) return; const ext = (f.name.split('.').pop() || 'ogg').toLowerCase();
    SFX.idx = await fetch(`/api/sfx/custom?kind=${inp.dataset.sxu}&ext=${ext}`, { method: 'POST', body: f }).then(r => r.json()); SFX.buf = {}; openSfxSheet(); sfx(inp.dataset.sxu); });
  document.querySelectorAll('[data-sxd]').forEach(b => b.onclick = async () => { SFX.idx = await fetch(`/api/sfx/custom?kind=${b.dataset.sxd}`, { method: 'DELETE' }).then(r => r.json()); openSfxSheet(); });
  const ins = $('#sxInst'); if (ins) ins.onclick = async () => { await fetch('/api/sfx/install', { method: 'POST' }); toast('Downloading the sound pack…'); setTimeout(async () => { await sfxLoad(); openSfxSheet(); }, 15e3); };
}
(function () {   // a button next to the sound switch in Settings
  const box = $('#styleList'); if (!box || $('#sxOpen')) return;
  const b = document.createElement('button'); b.id = 'sxOpen'; b.className = 'ghost'; b.textContent = '🔊 Sound effects'; b.onclick = async () => { await sfxLoad(); openSfxSheet(); };
  const ad = $('#artDefault'); (ad || box).before(b);
})();

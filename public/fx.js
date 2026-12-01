// ---------- event visuals: dice rolls, item / quest / level-up / new character banners, tiny synth sounds ----------
// Everything here is presentation only: the game engine already decided the numbers.
const FX = { q: [], busy: false };
function fxLayer() { let el = $('#fxLayer'); if (!el) { el = document.createElement('div'); el.id = 'fxLayer'; document.body.appendChild(el); } return el; }

// --- sounds (WebAudio, no files) ---
let _ac = null;
function sfx(kind) {
  if (S.sfx === false) return;
  try {
    _ac ||= new (window.AudioContext || window.webkitAudioContext)(); const ac = _ac, t = ac.currentTime;
    const tone = (f, at, dur, type = 'sine', vol = 0.12) => { const o = ac.createOscillator(), g = ac.createGain(); o.type = type; o.frequency.setValueAtTime(f, t + at); g.gain.setValueAtTime(0, t + at); g.gain.linearRampToValueAtTime(vol, t + at + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + at + dur); o.connect(g).connect(ac.destination); o.start(t + at); o.stop(t + at + dur + 0.02); };
    const noise = (at, dur, vol = 0.08) => { const b = ac.createBuffer(1, ac.sampleRate * dur, ac.sampleRate), d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length); const s = ac.createBufferSource(), g = ac.createGain(), f = ac.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1800; g.gain.value = vol; s.buffer = b; s.connect(f).connect(g).connect(ac.destination); s.start(t + at); };
    if (kind === 'dice') for (let i = 0; i < 7; i++) noise(i * 0.11 + Math.random() * 0.04, 0.05, 0.12);
    else if (kind === 'success') [523, 659, 784].forEach((f, i) => tone(f, i * 0.08, 0.35, 'triangle'));
    else if (kind === 'crit') [523, 659, 784, 1047, 1319].forEach((f, i) => tone(f, i * 0.07, 0.5, 'triangle', 0.14));
    else if (kind === 'fail') { tone(196, 0, 0.35, 'sawtooth', 0.06); tone(147, 0.12, 0.5, 'sawtooth', 0.06); }
    else if (kind === 'fumble') { tone(220, 0, 0.2, 'square', 0.05); tone(110, 0.15, 0.7, 'sawtooth', 0.08); }
    else if (kind === 'item') { tone(988, 0, 0.12, 'square', 0.05); tone(1319, 0.09, 0.3, 'square', 0.05); }
    else if (kind === 'level') [392, 523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.09, i === 4 ? 0.8 : 0.25, 'triangle', 0.13));
    else if (kind === 'quest') { tone(440, 0, 0.2, 'triangle'); tone(660, 0.12, 0.4, 'triangle'); }
    else if (kind === 'battle') { noise(0, 0.25, 0.15); tone(110, 0, 0.6, 'sawtooth', 0.08); tone(82, 0.1, 0.7, 'sawtooth', 0.08); }
    else if (kind === 'meet') { tone(660, 0, 0.18, 'sine', 0.1); tone(880, 0.1, 0.4, 'sine', 0.1); }
    else if (kind === 'ko') { tone(160, 0, 1.0, 'sawtooth', 0.07); }
  } catch (e) {}
}

// --- queue: banners play one after another, tap to skip ---
function fxPush(html, ms = 1900, sound = null) { FX.q.push({ html, ms, sound }); if (!FX.busy) fxNext(); }
function fxNext() {
  const it = FX.q.shift(); if (!it) { FX.busy = false; return; } FX.busy = true;
  const el = document.createElement('div'); el.className = 'fxbanner'; el.innerHTML = it.html; fxLayer().appendChild(el);
  if (it.sound) sfx(it.sound);
  let done = false; const end = () => { if (done) return; done = true; el.classList.add('out'); setTimeout(() => { el.remove(); fxNext(); }, 280); };
  el.onclick = end; setTimeout(end, it.ms);
}

// --- dice: a d20 tumbles, then shows the math and the verdict ---
function fxDice({ stat, roll, mod: m, dc, ok }) {
  return new Promise(res => {
    if (S.fx === false) return res();
    const crit = roll === 20, fumble = roll === 1, tot = roll + m;
    const el = document.createElement('div'); el.className = 'fxdice';
    el.innerHTML = `<div class="d20"><svg viewBox="0 0 100 100"><polygon points="50,3 93,27 93,73 50,97 7,73 7,27" /><polygon class="in" points="50,22 74,64 26,64" /></svg><b>?</b></div>
      <div class="dmath"><small>${esc(stat)} CHECK · DC ${dc}</small><div class="drow"></div></div>`;
    fxLayer().appendChild(el); sfx('dice');
    const b = el.querySelector('b'); let i = 0;
    const spin = setInterval(() => { b.textContent = 1 + Math.floor(Math.random() * 20); if (++i > 11) { clearInterval(spin); land(); } }, 85);
    const land = () => {
      b.textContent = roll; el.classList.add('landed', crit ? 'crit' : fumble ? 'fumble' : ok ? 'ok' : 'no');
      el.querySelector('.drow').innerHTML = `<span>${roll}</span><i>${m >= 0 ? '+' : '−'}${Math.abs(m)}</i><span>= ${tot}</span><em>${crit ? 'CRITICAL!' : fumble ? 'FUMBLE' : ok ? 'SUCCESS' : 'FAIL'}</em>`;
      sfx(crit ? 'crit' : fumble ? 'fumble' : ok ? 'success' : 'fail');
      let gone = false; const close = () => { if (gone) return; gone = true; el.classList.add('out'); setTimeout(() => { el.remove(); res(); }, 300); };
      el.onclick = close; setTimeout(close, 1500);
    };
  });
}

// --- turn the engine's notes into banners ---
function fxPortrait(name) {
  try { const w = typeof curWorld === 'function' ? curWorld() : null; const n = (w?.npcs || []).find(x => x.name === name); const c = n?.file ? chars.find(x => x.file === n.file) : chars.find(x => x.name === name); return c?.avatar || null; } catch (e) { return null; }
}
function fxNotes(notes) {
  if (S.fx === false || !notes?.length) return;
  for (const n of notes) {
    let m;
    if ((m = n.match(/^⬆ LEVEL (\d+)/))) fxPush(`<div class="fxlevel"><small>LEVEL UP</small><b>${m[1]}</b><span>+5 max HP · +1 stat point</span></div>`, 2600, 'level');
    else if ((m = n.match(/^🎒 \+(.+)/))) fxPush(`<div class="fxitem"><small>ITEM OBTAINED</small><b>${esc(m[1])}</b></div>`, 1700, 'item');
    else if ((m = n.match(/^📜 New quest: (.+)/))) fxPush(`<div class="fxquest"><small>NEW QUEST</small><b>${esc(m[1])}</b></div>`, 2100, 'quest');
    else if ((m = n.match(/^✅ Quest complete: (.+)/))) fxPush(`<div class="fxquest done"><small>QUEST COMPLETE</small><b>${esc(m[1])}</b><i>CLEARED</i></div>`, 2300, 'level');
    else if ((m = n.match(/^👤 New character: ([^(]+)(?:\((.+)\))?/))) { const name = m[1].trim(), img = fxPortrait(name);
      fxPush(`<div class="fxmeet">${img ? `<img src="${img}">` : `<div class="ini">${esc(name[0])}</div>`}<div><small>${esc(m[2] || 'NEW CHARACTER')}</small><b>${esc(name)}</b></div></div>`, 2300, 'meet'); }
    else if ((m = n.match(/^🤝 (.+) joins your party/))) { const img = fxPortrait(m[1]); fxPush(`<div class="fxmeet join">${img ? `<img src="${img}">` : ''}<div><small>JOINS THE PARTY</small><b>${esc(m[1])}</b></div></div>`, 2100, 'level'); }
    else if (/^⚔ .+ attacks!/.test(n)) fxPush(`<div class="fxbattle"><b>BATTLE</b><span>${esc(n.replace(/^⚔ /, ''))}</span></div>`, 1500, 'battle');
    else if (/^💀/.test(n)) fxPush(`<div class="fxko"><b>KNOCKED OUT</b></div>`, 1800, 'ko');
  }
}

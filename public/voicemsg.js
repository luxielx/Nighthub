// ---------- 🎤 voice messages in the phone ----------
// She can send [voice: what she says]. Nothing is generated until you tap ▶: then her voice is made once, saved, and replays instantly.
const VM = { audio: null, playing: null, busy: new Set() };
const vmReady = () => (typeof voices !== 'undefined' && voices.some(v => v.ready)) || !!voiceInfo?.installed;
// she knows she can send one
const _textSystemVM = textSystem;
textSystem = function (c, dev) {
  const p = _textSystemVM(c, dev);
  if (!dev.modern || !vmReady()) return p;
  const th = PHONE.cache[c.file] || [], lastV = th.filter(m => m.media?.kind === 'voice').slice(-1)[0];
  if (lastV && Date.now() - lastV.t < 2 * 36e5) return p;   // not every few minutes
  return p + `\n\n[Voice messages] Now and then (rarely: when your voice says it better than text, like teasing, sleepy, excited, singing a bit, or when ${S.user} asks to hear you) you may send a voice message instead of a text: one line [voice: exactly the words you say, spoken naturally, 1-3 sentences]. No narration inside it.`;
};
const _parseTextsVM = parseTexts;
parseTexts = function (t, c, dev) {
  const said = [];
  t = String(t || '').replace(/^\s*\[(?:voice|voice message|audio)\s*:\s*([^\]]+)\]\s*$/gim, (x, b) => { said.push(b.trim()); return ''; });
  const out = _parseTextsVM(t, c, dev);
  for (const s of said.slice(0, 1)) if (s.length > 2) out.push({ from: 'her', text: '', media: { kind: 'voice', desc: s.slice(0, 400), state: 'locked', seen: false } });
  return out;
};
// the bubble
const _mediaBubbleVM = mediaBubble;
mediaBubble = function (c, m, i) {
  if (m.media?.kind !== 'voice') return _mediaBubbleVM(c, m, i);
  const v = m.media, on = VM.playing === `${c.file}:${i}`, busy = VM.busy.has(`${c.file}:${i}`);
  const secs = v.secs ? `${Math.floor(v.secs / 60)}:${String(Math.round(v.secs % 60)).padStart(2, '0')}` : '';
  return `<div class="vmsg ${v.urls ? 'ready' : ''}"><button class="vplay" data-vm="${i}" title="${v.urls ? 'Play' : 'Tap to hear her (makes her voice now)'}">${busy ? '<span class="vspin"></span>' : on ? '❚❚' : '▶'}</button>
    <div class="vwave">${Array.from({ length: 22 }, (_, k) => `<i style="height:${6 + ((k * 37 + (v.desc || '').length * 7) % 17)}px"></i>`).join('')}</div>
    <small>${busy ? 'making her voice…' : v.urls ? (secs || 'voice') : '🎤 tap to hear'}</small></div>
    ${v.showText ? `<div class="vtext">“${esc(v.desc)}”</div>` : ''}<button class="vtx" data-vtx="${i}">${v.showText ? 'Hide text' : 'Show text'}</button>`;
};
const _renderPhoneVM = renderPhone;
renderPhone = function (...a) {
  _renderPhoneVM.apply(this, a);
  try {
    if (PHONE.view !== 'thread' || !PHONE.file) return; const c = chars.find(x => x.file === PHONE.file); if (!c) return;
    document.querySelectorAll('#phMsgs [data-vm]').forEach(b => b.onclick = (e) => { e.stopPropagation(); playVoiceMsg(c, +b.dataset.vm); });
    document.querySelectorAll('#phMsgs [data-vtx]').forEach(b => b.onclick = (e) => { e.stopPropagation(); const m = PHONE.cache[c.file]?.[+b.dataset.vtx]; if (m?.media) { m.media.showText = !m.media.showText; renderPhone(); } });
  } catch (e) {}
};
async function ttsParts(text, voice) {   // -> [base64 wav]
  const parts = chunksOf(speechText(text), String(voiceInfo?.engine || '').startsWith('qwengpu') ? 110 : 220).slice(0, 8); if (!parts.length) throw new Error('nothing to say');
  const b64 = (buf) => { let s = ''; const u = new Uint8Array(buf); for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); };
  for (let tries = 0; tries < 90; tries++) {
    if (String(voiceInfo?.engine || '').startsWith('qwengpu')) {
      const r = await fetch('/tts/api/extra/tts_batch', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ inputs: parts, voice: apiVoice(voice), language: 'en' }) }).catch(() => null);
      if (r?.status === 503) { await sleep(2000); continue; }
      const j = r ? await r.json().catch(() => ({})) : {}; if (!r?.ok || !j.wavs) throw new Error(j.error || j.message || 'Voice engine unavailable'); return j.wavs;
    }
    const out = [];
    for (const p of parts) { const r = await fetch('/tts/api/extra/tts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ input: p, voice: apiVoice(voice), language: 'en' }) }).catch(() => null);
      if (r?.status === 503) { out.length = 0; break; } if (!r?.ok) { const j = r ? await r.json().catch(() => ({})) : {}; throw new Error(j.message || j.error || 'Voice engine unavailable'); } out.push(b64(await r.arrayBuffer())); }
    if (out.length === parts.length) return out; await sleep(2000);
  }
  throw new Error('the voice engine stayed busy');
}
async function playVoiceMsg(c, i) {
  const key = `${c.file}:${i}`, m = PHONE.cache[c.file]?.[i]; if (!m?.media || VM.busy.has(key)) return;
  if (VM.playing === key && VM.audio) { VM.audio.pause(); VM.audio = null; VM.playing = null; return renderPhone(); }
  if (VM.audio) { VM.audio.pause(); VM.audio = null; VM.playing = null; }
  const v = m.media;
  if (!v.urls) {   // first tap: make her voice now (never before)
    VM.busy.add(key); renderPhone();
    try {
      if (!voiceOn()) { toast('🔊 Turning the voice engine on…'); await fetch('/api/voices/power', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ on: true }) }); await loadVoices(); }
      for (let k = 0; k < 30 && !voices.some(x => x.ready); k++) { await sleep(2000); await loadVoices(); }
      const voice = voiceFor(c); if (!voice) throw new Error('pick a voice for her first (chat header → voice)');
      const wavs = await ttsParts(v.desc, voice);
      const id = 'v' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
      const j = await fetch('/api/voicemsg', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, parts: wavs }) }).then(r => r.json());
      if (!j.urls) throw new Error(j.error || 'could not save the voice message');
      v.urls = j.urls; v.secs = wavs.reduce((a, b) => { const u = Uint8Array.from(atob(b.slice(0, 64)), x => x.charCodeAt(0)); const dv = new DataView(u.buffer); const sr = dv.getUint32(24, true) || 24000; return a + ((b.length * 3 / 4) - 44) / (sr * 2); }, 0);
      v.state = 'ready'; await saveThread(c.file);
    } catch (e) { toast('⚠️ Voice message: ' + e.message); VM.busy.delete(key); return renderPhone(); }
    VM.busy.delete(key);
  }
  v.seen = true; saveThread(c.file);
  VM.playing = key; renderPhone();
  for (const u of v.urls) {
    if (VM.playing !== key) return;
    await new Promise(ok => { const a = new Audio(u); VM.audio = a; a.onended = ok; a.onerror = ok; a.play().catch(ok); });
  }
  if (VM.playing === key) { VM.playing = null; VM.audio = null; renderPhone(); }
}

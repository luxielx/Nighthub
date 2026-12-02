// ---------- 🎭 her mood: one per girl, shared by chat, texts, Glimmer and dates ----------
// Code keeps it (events, fading back to her usual self, how long since you talked); the AI's read of each scene feeds it.
// herDecision(): the pattern for every "will she?" moment — code checks the hard facts first (locks, copies, mood,
// personality, timing), then asks the model, in character, for a guided YES/NO with what she says. Code only overrules
// the model at the extremes.
if (!MOODS.includes('lonely')) MOODS.push('lonely');
const MOOD_V = { neutral: 0, happy: 2, playful: 2, flirty: 3, shy: 1, excited: 3, curious: 1, aroused: 2, bored: -1, lonely: -1, annoyed: -2, sad: -2, jealous: -2, angry: -3, hurt: -3 };
const MOOD_ICON = { neutral: '😐', happy: '😊', playful: '😜', flirty: '😏', shy: '😳', excited: '🤩', curious: '🤔', aroused: '🥵', bored: '🥱', lonely: '🥺', annoyed: '😒', sad: '😢', jealous: '😤', angry: '😠', hurt: '💔' };
const MOOD = { doc: null, saving: 0 };
async function moodLoad() { if (!MOOD.doc) MOOD.doc = await fetch('/api/kv/mood').then(r => r.json()).catch(() => ({})); return MOOD.doc; }
function moodSave() { clearTimeout(MOOD.saving); MOOD.saving = setTimeout(() => fetch('/api/kv/mood', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ doc: MOOD.doc }) }), 800); }
moodLoad();
// who she is when nothing in particular happened
function moodBase(c) {
  const p = `${c?.data?.personality || ''} ${c?.data?.description || ''}`.toLowerCase();
  return /cheerful|bubbly|genki|sunny|optimis/.test(p) ? 'happy' : /flirt|seduct|teas|playful|mischiev/.test(p) ? 'playful' : /shy|timid|bashful/.test(p) ? 'shy' : /curious|scholar|inquisit/.test(p) ? 'curious' : 'neutral';
}
// the mood right now: a strong feeling fades back to her usual self over ~6 hours
function moodOf(c) {
  if (!c) return { m: 'neutral', i: 0, why: '' };
  const d = MOOD.doc?.[c.file], base = moodBase(c);
  if (!d) return { m: base, i: 0.3, why: '', base: true };
  const i = d.i * Math.exp(-(Date.now() - d.t) / (6 * 36e5));
  return i < 0.2 ? { m: base, i: 0.3, why: '', base: true } : { m: d.m, i, why: d.why || '', t: d.t };
}
function setMood(c, m, i = 0.6, why = '') {
  m = String(m || '').toLowerCase(); if (!c?.file || !(m in MOOD_V)) return;
  (MOOD.doc ||= {})[c.file] = { m, i: Math.max(0.2, Math.min(1, i)), why: String(why).slice(0, 80), t: Date.now() }; moodSave();
  if (cur?.file === c.file && chatState && !isGroup()) { chatState.mood = m; chatState.moodAt = Date.now(); }
}
const moodLine = (c) => { const x = moodOf(c); return `${x.m}${x.i > 0.7 ? ' (strongly)' : ''}${x.why ? `, because ${x.why}` : ''}`; };
const moodPull = (c) => { const v = MOOD_V[moodOf(c).m] ?? 0; return moodOf(c).m === 'lonely' ? 2 : v >= 2 ? 1.3 : v <= -2 ? 0.4 : 1; };   // how likely she reaches out

// hidden until you can read her (bond perk "Read her mood": affection or a copy from a banner)
const moodShown = (c, text) => (typeof hasPerk !== 'function' || hasPerk(c, 'mood')) ? text : '🔒 ??? (get closer to read her mood)';
// ----- her own answer says how she feels: a hidden [mood: x] tag at the end of every reply (read, then removed) -----
const MOOD_TAG = () => `At the very end of every reply add one hidden line: [mood: X] where X is how you feel right now, one of ${Object.keys(MOOD_V).join(', ')}. It is removed before he sees it; never mention it.`;
const freshTag = () => window.LAST_MOOD_TAG && Date.now() - window.LAST_MOOD_TAG.at < 30e3 && (MOOD_V[window.LAST_MOOD_TAG.m] != null) ? window.LAST_MOOD_TAG : null;
const _afterReplyM = afterReply;
afterReply = function (target) {
  const tg = freshTag(), c = charOf?.(target) || cur;
  if (tg && c && !isGroup()) { setMood(c, tg.m, 0.65, 'how she feels in her reply'); target.mood = tg.m; c.__tagAt = Date.now(); window.LAST_MOOD_TAG = null; }
  return _afterReplyM(target);
};
// ----- the AI's read of each chat turn fills in when her reply had no tag -----
const _lifeAfterM = lifeAfter;
lifeAfter = function (j, ch, target) {
  _lifeAfterM(j, ch, target);
  try { const m = String(j?.mood || '').toLowerCase(); if (m && ch && Date.now() - (ch.__tagAt || 0) > 60e3 && m !== moodOf(ch).m) setMood(ch, m, 0.55 + Math.min(0.4, Math.abs(+j.affection || 0) / 15), j.reason || ''); } catch (e) {}
};
// ----- things that happen move it too (counted by code) -----
const _relBumpM = relBump;
relBump = function (file, key, n = 1, note) {
  _relBumpM(file, key, n, note); const c = chars.find(x => x.file === file); if (!c) return;
  const ev = { giftsLoved: ['happy', 0.85, 'you gave her something she loves'], dates: ['happy', 0.8, 'your date'], kisses: ['flirty', 0.7, 'you kissed'], intimate: ['flirty', 0.8, 'your night together'], keepsakes: ['shy', 0.5, 'she gave you something personal'] }[key];
  if (ev) setMood(c, ...ev);
  else if (key === 'gifts' && /not her thing/.test(note || '')) setMood(c, 'annoyed', 0.35, 'a gift that was not her thing');
};
// she notices being left on read, and missing you
async function moodWatch() {
  await moodLoad(); const seen = (MOOD.doc._seen ||= {});
  for (const [file, t] of Object.entries(PHONE?.threads || {})) {
    const c = chars.find(x => x.file === file), last = t.last; if (!c || !last) continue;
    if (last.from === 'her' && last.read && Date.now() - last.t > 6 * 36e5 && seen[file] !== last.t) { seen[file] = last.t; setMood(c, herAff(c) >= 60 ? 'hurt' : 'annoyed', 0.5, 'you left her on read'); }
  }
  for (const c of contacts?.() || []) {
    const lastTalk = Math.max(CMETA?.[c.file]?.last || 0, PHONE?.threads?.[c.file]?.last?.t || 0);
    if (lastTalk && herAff(c) >= 50 && Date.now() - lastTalk > 3 * 864e5 && seen['lonely:' + c.file] !== lastTalk) { seen['lonely:' + c.file] = lastTalk; setMood(c, 'lonely', 0.6, 'she has not heard from you in days'); }
  }
}
setInterval(moodWatch, 10 * 60e3); setTimeout(moodWatch, 20e3);
// ----- everything she says knows her mood -----
const _systemPromptM = systemPrompt;
systemPrompt = function () {
  if (cur && !isGroup() && chatState && !(typeof isAdventure === 'function' && isAdventure())) { const x = moodOf(cur); if (!x.base && (x.t || 0) > (chatState.moodAt || 0)) { chatState.mood = x.m; chatState.moodAt = x.t; } }
  const p = _systemPromptM();
  return cur && !isGroup() && !(typeof isAdventure === 'function' && isAdventure()) ? p + '\n\n' + MOOD_TAG() : p;
};
const _textSystemM = textSystem;
textSystem = function (c, dev) { return _textSystemM(c, dev) + ` Your mood right now: ${moodLine(c)}; let it colour your texts. ${MOOD_TAG()}` + (PHOTO_DECISION[c.file] ? ' ' + PHOTO_DECISION[c.file] : ''); };

// ----- code + AI decisions -----
// facts: what code knows (lines); lean: code's estimate 0..1; ask: the question in plain words
async function herDecision(c, { ask, facts = [], lean = 0.5, veto = 0.08, sure = 0.95 }) {
  const word = lean >= 0.8 ? 'very likely to say yes' : lean >= 0.6 ? 'leaning yes' : lean >= 0.4 ? 'torn' : lean >= 0.2 ? 'leaning no' : 'very likely to say no';
  try {
    const t = await llmOnce(`You are ${c.name}. Stay fully in character. Answer with exactly one line: YES or NO, then " | ", then what you say out loud (max 18 words, your own voice, no quotes), then [mood: X] with how you feel now (${Object.keys(MOOD_V).join(', ')}).`,
      `About you: ${String(c.data?.personality || c.data?.description || '').replace(/\s+/g, ' ').slice(0, 350)}\nRight now: you feel ${moodLine(c)}.\n${facts.map(f => '- ' + f).join('\n')}\nAll things considered you are ${word}.\n\n${ask}\nYour answer (YES or NO | what you say):`, 60, 0.7);
    const m = t.match(/\b(YES|NO)\b\s*\|?\s*(.*)/i); if (!m) throw new Error('no answer');
    let yes = m[1].toUpperCase() === 'YES'; const line = m[2].replace(/^["“]|["”]$/g, '').trim().slice(0, 160);
    const tg = freshTag(); if (tg) { setMood(c, tg.m, 0.55, yes ? 'after saying yes' : 'after saying no'); window.LAST_MOOD_TAG = null; }
    if (lean <= veto) yes = false; if (lean >= sure) yes = true;   // code only overrules at the extremes
    return { yes, line, by: 'ai' };
  } catch (e) { return { yes: Math.random() < lean, line: '', by: 'code' }; }   // the model is busy or off: code decides
}
const odds = (score) => 1 / (1 + Math.exp(-(score - 42) / 9));   // date score (~0..100) -> chance

// 1) dates: locks and copies (bond perks) -> affection, trust, mood, personality, timing (code) -> her answer (AI)
let DATE_DECISION = null;
const _askDateM = askDate;
askDate = async function (viaTicket = false) {
  if (!cur || isGroup() || dateOn?.()) return _askDateM(viaTicket);
  const c = who(); await relLoad();
  if (typeof hasPerk === 'function' && !hasPerk(c, 'date')) return _askDateM(viaTicket);   // locked: the perk gate explains it
  const base = _dateOddsM(c, viaTicket), lean = odds(base.score), s = relOf(c.file);
  toast(`💞 Asking ${c.name}…`);
  const d = await herDecision(c, { ask: `${S.user} asks you out on a date${viaTicket ? ' with a real invitation in hand' : ''}. Do you say yes?`, lean,
    facts: [`How close you are: ${stageOf(chatState.affection ?? 40)[1]} (affection ${chatState.affection ?? 40}/100, trust ${chatState.trust ?? 40}/100)`, `Dates so far: ${s.dates}${s.lastDate ? `, last one ${Math.round((Date.now() - s.lastDate) / 36e5)} h ago` : ''}`, ...base.why.map(w => 'Also: ' + w), ...(typeof hasPerk === 'function' && hasPerk(c, 'devoted') ? ['You are devoted to him.'] : [])] });
  DATE_DECISION = { file: c.file, yes: d.yes, why: [...base.why, ...(d.line ? [`she said: ${d.line}`] : [])], score: base.score };
  if (d.line) GIFT_NOTE = `${S.user} asked ${c.name} out. She answers ${d.yes ? 'YES' : 'NO'} and says something like: "${d.line}". Keep that answer.`;
  if (d.yes) setMood(c, 'excited', 0.6, 'you asked her out');
  return _askDateM(viaTicket);
};
const _dateOddsM = dateOdds;
dateOdds = function (c, ticket) { if (DATE_DECISION?.file === c.file) { const d = DATE_DECISION; DATE_DECISION = null; return d; } return _dateOddsM(c, ticket); };

// 2) photos in texts: asked for a picture? locks (code) -> mood (code) -> she decides (AI) -> the reply follows it
const PHOTO_DECISION = {};
const _herReplyM = herReply;
herReply = async function (c, opener = false) {
  delete PHOTO_DECISION[c.file];
  const msgs = PHONE.cache[c.file] || [], last = msgs.filter(m => m.from === 'me').pop();
  if (!opener && last && /\b(pic|pics|photo|selfie|picture|send me|show me|video)\b/i.test(last.text || '') && Date.now() - last.t < 10 * 60e3) {
    const dev = await deviceOf(c);
    if (!dev.images) PHOTO_DECISION[c.file] = 'He asked for a picture, but you cannot send pictures (locked or your device cannot); answer in character without one.';
    else {
      const v = MOOD_V[moodOf(c).m] ?? 0, a = herAff(c), lean = Math.max(0.03, Math.min(0.97, a / 100 * 0.8 + v * 0.08 + 0.1));
      const d = await herDecision(c, { ask: `${S.user} texts you: "${String(last.text).slice(0, 160)}". Do you send him a picture now?`, lean,
        facts: [`How close you are: ${stageOf(a)[1]} (affection ${a}/100)`, typeof hasPerk === 'function' && hasPerk(c, 'spicy') ? 'Daring photos are fine between you two.' : 'Only tasteful photos for now.'] });
      PHOTO_DECISION[c.file] = d.yes ? `You decided to send him a photo now: include [photo: what it shows] and say something like: ${d.line || 'here you go'}.` : `You decided NOT to send a photo now; say something like: ${d.line || 'not now'}. No [photo] line.`;
    }
  }
  try { const out = await _herReplyM(c, opener); const tg = freshTag(); if (tg) { setMood(c, tg.m, 0.6, 'how she feels in her texts'); window.LAST_MOOD_TAG = null; } return out; }
  finally { delete PHOTO_DECISION[c.file]; }
};

// 3) wearing an outfit you ask for: mood + closeness (code) -> she decides (AI) -> the scene follows it
async function askWear(c, o) {
  const a = chatState?.affection ?? herAff(c), v = MOOD_V[moodOf(c).m] ?? 0, lean = Math.max(0.05, Math.min(0.97, 0.35 + a / 200 + v * 0.07 + (o.gift ? 0.15 : 0)));
  const d = await herDecision(c, { ask: `${S.user} asks you to change into your ${o.name}${o.gift ? ' (a gift from him)' : ''}. Do you?`, lean, facts: [`How close you are: ${stageOf(a)[1]} (affection ${a}/100)`] });
  chatState.director = { text: `${S.user} asks ${c.name} to change into her ${o.name}. She ${d.yes ? 'agrees and changes' : 'refuses this time'}${d.line ? `, saying something like: "${d.line}"` : ''}.`, keep: false };
  if (d.yes) setOutfit(c, o.name); renderDirector?.();
  toast(d.yes ? `👗 ${c.name} agrees${d.line ? ': ' + d.line : ''}` : `🙅 ${c.name} says no${d.line ? ': ' + d.line : ''}`);
}

// ---------- 📱 Phone life: your number, your phone's settings, where you are, calendar, calls — and what she NOTICES about all of it ----------
// One idea runs everything: whatever happens on your phone writes a plain fact into her "noticed" log (code, no AI).
// The next time she talks to you (in person, texts, a short date) the facts she hasn't brought up yet go into her prompt,
// so she reacts in character inside the reply she was writing anyway. Nothing here queues AI work on its own.
const PL = { doc: null, saving: 0, ready: false };
const PL_DEF = () => ({ settings: { airplane: false, airSince: 0, dnd: false, dndFrom: 23, dndTo: 7, receipts: true, lastSeen: true, location: true, wallpaper: null }, contacts: {}, asks: {}, notice: {}, held: {}, where: null, cal: [], calls: [], bdays: {}, offered: {}, glimmerHint: {} });
async function plLoad() {
  if (PL.doc) return PL.doc;
  const d = await fetch('/api/kv/phonelife').then(r => r.json()).catch(() => ({}));
  PL.doc = { ...PL_DEF(), ...d }; PL.doc.settings = { ...PL_DEF().settings, ...(d.settings || {}) };
  for (const k of ['contacts', 'asks', 'notice', 'held', 'bdays', 'offered', 'glimmerHint']) PL.doc[k] ||= {};
  PL.doc.cal ||= []; PL.doc.calls ||= [];
  return PL.doc;
}
function plSave() { clearTimeout(PL.saving); PL.saving = setTimeout(() => fetch('/api/kv/phonelife', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ doc: PL.doc }) }), 600); }
const plS = () => PL.doc?.settings || PL_DEF().settings;
const plC = (file) => PL.doc?.contacts?.[file] || null;
const plHas = (file) => !!plC(file)?.has;
const plName = (c) => plC(c.file)?.has === 'unknown' ? plNumber(c.file) : (plC(c.file)?.nick || c.name);
const plNumber = (file) => { let h = 7; for (const ch of String(file)) h = (h * 31 + ch.charCodeAt(0)) >>> 0; const n = String(h).padStart(8, '0').slice(-8); return `+65 ${8 + (h % 2)}${n.slice(1, 4)} ${n.slice(4, 8)}`; };
const plStage = (c) => typeof stageOf === 'function' ? stageOf(herAff(c)) : [40, 'Friend', ''];
const plDnd = () => { const s = plS(); if (!s.dnd) return false; const h = new Date().getHours(); return s.dndFrom <= s.dndTo ? h >= s.dndFrom && h < s.dndTo : h >= s.dndFrom || h < s.dndTo; };
const plQuiet = (file) => plDnd() || !!plC(file)?.muted;
function plNotify(file, text) { if (!plQuiet(file)) toast(text); }
const hm = (t) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

// the people already in your phone before numbers had to be earned keep their contact (everyone you had talked to)
function plGrandfather() {
  const d = PL.doc; if (!d || d.grandfathered || !chars?.length) return;
  for (const c of chars) {
    if (cardKind?.(c) !== 'character' || isGroup(c)) continue;
    const old = CMETA?.[c.file]?.last || PHONE.threads[c.file]?.n || (typeof JADE !== 'undefined' && JADE.unlocked?.has(c.file)) || !c.data?.extensions?.nightdeck?.world;
    if (old) d.contacts[c.file] = { has: true, via: 'before', at: Date.now() };
  }
  d.grandfathered = Date.now(); plSave();
}

// ----- 🧠 the noticed log -----
function noticed(file, kind, text, o = {}) {
  const d = PL.doc; if (!d || !file) return;
  const L = (d.notice[file] ||= []);
  if (o.once && L.some(n => n.kind === kind && n.key === o.once)) return;
  L.push({ t: Date.now(), kind, text: String(text).slice(0, 240), key: o.once || null }); if (L.length > 24) L.splice(0, L.length - 24);
  const c = chars.find(x => x.file === file);
  if (c && o.mood && typeof setMood === 'function') setMood(c, o.mood, o.i ?? 0.5, String(o.why || text).slice(0, 70));
  plSave();
}
// facts she has not brought up yet (and ones from the last 15 min, so a swipe or redo still knows them)
function noticeBlock(c, where = 'chat') {
  const L = PL.doc?.notice?.[c.file]; if (!L?.length) return '';
  const now = Date.now(), fresh = L.filter(n => !n.told || now - n.told < 15 * 60e3).slice(-6); if (!fresh.length) return '';
  fresh.forEach(n => { if (!n.told) n.told = now; }); plSave();
  return `\n\n[Things you noticed about ${S.user} since you last talked — bring up what matters to you, in your own way, once; let small things go]\n- ${fresh.map(n => `${n.text} (${typeof gapText === 'function' ? gapText(now - n.t) + ' ago' : hm(n.t)})`).join('\n- ')}`;
}

// ----- 📍 where you are -----
function plWhere() {   // what your phone would say about you right now
  if (cur && !isGroup(cur) && Date.now() - (PL.doc?.where?.t || 0) < 45 * 60e3) return PL.doc.where;
  return { place: 'unknown', t: Date.now() };
}
function plMark() {   // you are with her in person: your location follows the scene
  if (!PL.doc || !cur || isGroup(cur) || (typeof isAdventure === 'function' && isAdventure())) return;
  const act = typeof nowActivity === 'function' ? nowActivity(cur) : null, w = worldOfCard(cur);
  const place = chatState?.location || act?.place || `with ${cur.name}`;
  PL.doc.where = { place: String(place).slice(0, 80), with: cur.file, withName: cur.name, world: w?.name || '', t: Date.now() }; PL.doc.lastActive = Date.now(); plSave();
}
const plWhereText = (x = plWhere()) => !x || x.place === 'unknown' ? 'Unknown' : `${x.place}${x.world ? ' · ' + x.world : ''}`;
const plSeesLocation = (c) => plS().location && plC(c.file)?.has === true && !plC(c.file)?.blocked && (plC(c.file)?.shareLoc ?? herAff(c) >= 64);
function locationBlock(c) {
  if (!plSeesLocation(c)) return '';
  const x = plWhere(); if (x.with === c.file) return '';
  return `\n\n[${S.user}'s shared location, right now] ${x.place === 'unknown' ? 'not showing a place (his phone shows no location)' : `${x.place}${x.world ? ' (' + x.world + ')' : ''}${x.withName ? `, where ${x.withName} is` : ''}`}. You can see it in your phone; react only if it matters to you.`;
}
// who he is in your world (his Glimmer profile, per world)
function roleBlock(c) {
  const me = typeof SOC !== 'undefined' ? SOC.doc?.me : null; if (!me) return '';
  const w = typeof cardWorld === 'function' ? cardWorld(c) : null, r = (w && me.worlds?.[w]) || null;
  const lines = [r?.role ? `In your world he is: ${r.role}` : '', (r?.bio || me.bio) ? `His Glimmer bio: ${r?.bio || me.bio}` : ''].filter(Boolean);
  return lines.length ? `\n\n[About ${S.user}] ${lines.join('. ')}` : '';
}
function birthdayBlock(c) { return plIsBirthday(c) ? `\n\n[Today is your birthday.]` : ''; }

// ----- 🕒 what she is doing right now: made only when you reach out (a text, a call, a Glimmer reply), then kept ~2 hours -----
// one small AI call from her description + usual routine; nothing tracks her in real time
const NOWP = {};
async function herStatus(c, force = false) {
  const d = await plLoad(), x = (d.now ||= {})[c.file], now = Date.now();
  if (!force && x && now < x.until) return x;
  if (NOWP[c.file]) return NOWP[c.file];
  return (NOWP[c.file] = (async () => {
    const act = typeof nowActivity === 'function' ? nowActivity(c) : null, dev = await deviceOf(c).catch(() => ({ modern: true }));
    let j = null;
    try { j = await strictJSON(`You decide what a character is doing at this moment, from who she is. One JSON object only. Never use double quotes inside strings.`,
      `${c.name}: ${String(c.data?.description || '').replace(/\s+/g, ' ').slice(0, 500)}\nPersonality: ${String(c.data?.personality || '').replace(/\s+/g, ' ').slice(0, 200)}\nIt is ${typeof nowText === 'function' ? nowText() : new Date().toString()}.${act ? ` Her usual routine at this hour: ${act.doing} (${act.place}).` : ''}\n\nWhat is she doing right now and can she answer ${dev.modern ? 'her phone' : 'a message'}? Return {"doing":"a few words","place":"where (short)","avail":"free|busy|asleep","mins":how many minutes this lasts (20-240)}`,
      140, 0.8, j => j && j.doing && /free|busy|asleep/.test(j.avail || '')); } catch (e) {}
    if (!j) j = { doing: act?.doing || 'going about her day', place: act?.place || '', avail: /sleep/i.test(act?.doing || '') ? 'asleep' : 'free', mins: 90 };
    const v = { doing: String(j.doing).slice(0, 60), place: String(j.place || '').slice(0, 50), avail: j.avail.match(/free|busy|asleep/)[0], t: now, until: now + Math.max(20, Math.min(240, +j.mins || 90)) * 60e3 };
    d.now[c.file] = v; plSave(); return v;
  })().finally(() => { delete NOWP[c.file]; }));
}
const herStatusKnown = (c) => { const x = PL.doc?.now?.[c.file]; return x && Date.now() < x.until ? x : null; };
const AVAIL_LBL = { free: '🟢 free', busy: '🟠 busy', asleep: '😴 asleep' };
function nowBlock(c) {
  const x = herStatusKnown(c); if (!x) return '';
  return `\n\n[Right now] You are ${x.doing}${x.place ? ' (' + x.place + ')' : ''}. ${x.avail === 'busy' ? 'You are busy: keep it short, you can say you will text later.' : x.avail === 'asleep' ? 'You were asleep; you just woke up to his message.' : 'You have time to talk.'}`;
}
// texting her: she answers according to what she is doing (asleep = she answers when she wakes, i.e. the next time you open her chat after it)
const _herReplyStatus = herReply;
herReply = async function (c, opener = false) {
  const x = await herStatus(c).catch(() => null);
  if (x?.avail === 'asleep' && Date.now() < x.until) { if (!opener) PHONE.asleep = c.file; return []; }   // asleep: no reply now, and she does not text first
  return _herReplyStatus(c, opener);
};

// ----- the blocks go into every way she talks to you -----
const _systemPromptPL = systemPrompt;
systemPrompt = function () {
  let p = _systemPromptPL();
  try { if (cur && !isGroup() && !(typeof isAdventure === 'function' && isAdventure()) && PL.doc) p += noticeBlock(cur) + locationBlock(cur) + roleBlock(cur) + birthdayBlock(cur) + wallpaperBlock(cur); } catch (e) {}
  return p;
};
const _textSystemPL = textSystem;
textSystem = function (c, dev) {
  let p = _textSystemPL(c, dev);
  try { if (PL.doc) {
    p += noticeBlock(c, 'text') + nowBlock(c) + locationBlock(c) + roleBlock(c) + birthdayBlock(c);
    const k = plC(c.file);
    if (k?.has === 'unknown' && k.via === 'wrong') p += `\n\n[Important] You do NOT know ${S.user}: this number is a stranger's. You texted it by mistake (you meant someone else). If he answers, be surprised; you may get curious about him.`;
    if (!plS().receipts) p += `\n\n[His read receipts are off: you cannot see whether he read your texts.]`;
  } } catch (e) {}
  return p;
};
if (typeof dateSystem === 'function') { const _dateSystemPL = dateSystem; dateSystem = function (c, dt) { let p = _dateSystemPL(c, dt); try { if (PL.doc) p += noticeBlock(c, 'date') + roleBlock(c); } catch (e) {} return p; }; }

// ----- 📇 her number: ask in the chat (in your own words or with the button); she decides in character -----
const NUM_ASK = /\b(your|ur)\s+(phone\s+)?(number|digits|contact|line|kakao|wechat|insta(gram)?|socials?)\b|\bcan i (get|have)\s+(your|ur)\s+(number|contact)|\bexchange (numbers|contacts)\b|\b(give|send) me your (number|contact)\b/i;
async function plNumberDecision(c, text) {
  const a = herAff(c), v = (typeof MOOD_V !== 'undefined' ? MOOD_V[moodOf(c).m] : 0) ?? 0, ask = PL.doc.asks[c.file] || { n: 0, t: 0 };
  const soon = Date.now() - ask.t < 2 * 36e5 && ask.n > 0, metFor = CMETA?.[c.file]?.created ? (Date.now() - CMETA[c.file].created) / 36e5 : 1;
  const lean = Math.max(0.03, Math.min(0.97, 0.08 + (a - 16) / 55 + v * 0.05 + Math.min(0.12, metFor / 100) - (soon ? 0.25 : 0) - Math.max(0, ask.n - 1) * 0.08));
  PL.doc.asks[c.file] = { n: ask.n + 1, t: Date.now() }; plSave();
  const dev = await deviceOf(c).catch(() => ({ modern: true, name: 'phone' }));
  const what = dev.modern ? 'your phone number' : `the twin of your ${dev.name} (so he can write to you)`, hers = dev.modern ? 'her phone number' : `the twin of her ${dev.name}`;
  const d = await herDecision(c, { ask: `${S.user} asks for ${what}: "${String(text).slice(0, 140)}". Do you give it to him?`, lean,
    facts: [`How close you are: ${plStage(c)[1]} (affection ${a}/100)`, soon ? `He already asked ${typeof gapText === 'function' ? gapText(Date.now() - ask.t) : 'a little while'} ago.` : '', ask.n > 1 ? `He has asked ${ask.n} times now.` : ''].filter(Boolean) });
  let insta = false;
  if (!d.yes && a >= 30 && dev.modern && typeof phoneWorld === 'function' && phoneWorld(c) && Math.random() < 0.55) insta = true;
  chatState.director = { text: `${S.user} asked ${c.name} for ${hers}. She ${d.yes ? `gives it to him${dev.modern ? ' (she types it into his phone or tells him)' : ''}` : insta ? 'does not give her number yet, but tells him her Glimmer handle instead so he can follow her' : 'does not give it to him this time'}${d.line ? `, saying something like: "${d.line}"` : ''}.`, keep: false };
  renderDirector?.();
  if (d.yes) PL.doc.offered[c.file] = { kind: 'number', t: Date.now(), dev: dev.modern ? 'phone' : dev.name };
  else if (insta) PL.doc.offered[c.file] = { kind: 'glimmer', t: Date.now() };
  else noticed(c.file, 'ask_no', `${S.user} asked for your number and you said no`, { once: 'no' + Math.floor(Date.now() / 36e5) });
  plSave();
}
function plAskButton() { if (!cur) return; const i = $('#msgIn') || document.querySelector('textarea#input, #input'); if (!i) return; i.value = 'Can I have your number?'; if (typeof send === 'function') send(); }
const _streamReplyPL = streamReply;
streamReply = async function (...a) {
  try {
    await plLoad();
    if (cur && !isGroup() && !(typeof isAdventure === 'function' && isAdventure())) {
      plMark();
      const last = msgs[msgs.length - 1], c = cur;
      if (last?.role === 'user' && NUM_ASK.test(last.text || '') && plC(c.file)?.has !== true) await plNumberDecision(c, last.text);
      else if (plC(c.file)?.has !== true && !PL.doc.offered[c.file] && herAff(c) >= 62 && Math.random() < 0.1) {   // she offers it herself
        chatState.director = { text: `Before the scene moves on, ${c.name} offers ${S.user} her number on her own (in her own way).`, keep: false };
        PL.doc.offered[c.file] = { kind: 'number', t: Date.now(), self: true }; plSave();
      }
    }
  } catch (e) { console.warn('phone life', e); }
  const r = await _streamReplyPL.apply(this, a);
  try { plBanner(); } catch (e) {}
  return r;
};
// the card under the scene: add her to your phone (or follow her on Glimmer)
function plBanner() {
  let el = $('#plBanner'); const at = $('#sceneCard') || $('#msgs');
  const c = cur, o = c && !isGroup() ? PL.doc?.offered?.[c.file] : null;
  const show = o && !o.done && (o.kind === 'number' ? plC(c.file)?.has !== true : !(SOC?.doc?.follows?.[c.file]?.me));
  if (!show || !at) { el?.remove(); return; }
  if (!el) { el = document.createElement('div'); el.id = 'plBanner'; at.after(el); }
  const h = SOC?.doc?.profiles?.[c.file]?.handle || '@' + c.name.toLowerCase().replace(/\W+/g, '');
  el.innerHTML = o.kind === 'number'
    ? `<span>📇 <b>${esc(c.name)}</b> ${o.dev && o.dev !== 'phone' ? `gave you the twin of her ${esc(o.dev)}` : 'shared her number'}</span><input id="plNick" placeholder="Save as… (${esc(c.name)})"><button class="primary sm" id="plAdd">Add to phone</button><button class="ghost sm" id="plLater">✕</button>`
    : `<span>✨ <b>${esc(c.name)}</b> told you her Glimmer: ${esc(h)}</span><button class="primary sm" id="plFollow">Follow</button><button class="ghost sm" id="plLater">✕</button>`;
  const done = () => { o.done = true; plSave(); el.remove(); };
  if ($('#plAdd')) $('#plAdd').onclick = () => { PL.doc.contacts[c.file] = { has: true, via: o.self ? 'offered' : 'asked', at: Date.now(), nick: $('#plNick').value.trim() };
    noticed(c.file, 'number', `${S.user} saved your number in his phone`, { once: 'saved' }); done(); toast(`📱 ${c.name} is in your phone`); phoneRefresh?.(); };
  if ($('#plFollow')) $('#plFollow').onclick = () => { glFollow(c.file, true); done(); toast(`✨ Following ${c.name} on Glimmer`); };
  $('#plLater').onclick = done;
}
// the button next to the scene card (only while she is not in your phone yet)
setInterval(() => {
  try {
    const sc = $('#sceneCard'); if (!sc || !cur || isGroup() || !PL.doc) return;
    let b = sc.querySelector('.plask'); const need = plC(cur.file)?.has !== true;
    if (!need) { b?.remove(); return; }
    if (!b) { b = document.createElement('button'); b.className = 'plask'; b.textContent = '📇 Ask for her number'; b.title = 'She decides in character (closeness, mood, how often you asked)'; b.onclick = plAskButton; sc.appendChild(b); }
  } catch (e) {}
}, 1500);

// ----- ⚙️ settings that she feels -----
function plSetting(k, v) {
  const s = plS(), was = s[k]; if (was === v) return; s[k] = v;
  const close = (min) => contacts().filter(c => plC(c.file)?.has === true && herAff(c) >= min);
  if (k === 'airplane') {
    if (v) s.airSince = Date.now();
    else { const held = PL.doc.held, who = Object.entries(held).filter(([, x]) => x.n);
      for (const [f, x] of who) noticed(f, 'airplane', `You tried to reach ${S.user} ${x.n === 1 ? 'once' : x.n + ' times'} (${hm(x.first)}${x.last - x.first > 60e3 ? '–' + hm(x.last) : ''}) but nothing got through: his phone was off or in airplane mode for ${typeof gapText === 'function' ? gapText(Date.now() - s.airSince) : 'a while'}`, { mood: herAff(chars.find(c => c.file === f) || {}) >= 48 ? 'lonely' : 'annoyed', i: 0.45 });
      if (who.length) toast(`📶 Back online. ${who.map(([f, x]) => `${plName(chars.find(c => c.file === f) || { name: '?', file: f })} tried ${x.n}×`).join(', ')}`);
      PL.doc.held = {}; s.airSince = 0; }
  }
  if (k === 'receipts' && !v) close(48).forEach(c => noticed(c.file, 'receipts', `${S.user} turned off his read receipts: you can no longer see when he reads your texts`, { once: 'rcpt' + Math.floor(Date.now() / 864e5) }));
  if (k === 'lastSeen' && !v) close(56).forEach(c => noticed(c.file, 'lastseen', `${S.user} hid his "last seen" / online status`, { once: 'ls' + Math.floor(Date.now() / 864e5) }));
  if (k === 'location') contacts().filter(c => plC(c.file)?.has === true && (plC(c.file)?.shareLoc ?? herAff(c) >= 64)).forEach(c => noticed(c.file, 'location', v ? `${S.user} turned his location sharing back on` : `${S.user} stopped sharing his location with you`, { once: 'loc' + v + Math.floor(Date.now() / 36e5), mood: v ? null : 'curious', i: 0.4 }));
  plSave(); renderPhone?.();
}
// her texts while your phone is off / she is blocked: they never arrive, she remembers trying
function plGate(c) {   // called by phonePing before she writes. 'ok' = text normally
  const k = plC(c.file);
  if (k?.blocked) { const h = (PL.doc.held[c.file] ||= { n: 0 }); h.n++; h.first ||= Date.now(); h.last = Date.now();
    noticed(c.file, 'blocked', `Your texts to ${S.user} are not going through: it looks like he blocked you`, { once: 'blk' + (k.blockedAt || 0), mood: 'hurt', i: 0.6 }); plSave(); return 'held'; }
  if (plS().airplane) { const h = (PL.doc.held[c.file] ||= { n: 0 }); h.n++; h.first ||= Date.now(); h.last = Date.now(); plSave(); return 'held'; }
  if (herAff(c) >= 48 && Math.random() < 0.18 && phoneWorld(c)) {   // sometimes she calls instead (a missed call: no AI)
    PL.doc.calls.unshift({ file: c.file, dir: 'in', missed: true, t: Date.now() }); PL.doc.calls = PL.doc.calls.slice(0, 80); plSave();
    plNotify(c.file, `📞 Missed call from ${plName(c)}`); return 'called';
  }
  return 'ok';
}
// code-only checks every few minutes: ignored texts while "online", unanswered calls, story views, birthdays, missed plans
async function plTick() {
  await plLoad(); plGrandfather(); const now = Date.now(), d = PL.doc, s = d.settings;
  if (now - (lastInput || 0) < 5 * 60e3) d.lastActive = now;
  for (const c of contacts()) {
    const t = PHONE.threads[c.file]?.last;
    if (t && t.from === 'her' && t.t > (d.grandfathered || now) && s.lastSeen && !s.airplane && now - t.t > 90 * 60e3 && (d.lastActive || 0) > t.t + 30 * 60e3 && herAff(c) >= 32)
      noticed(c.file, 'ignored', `${S.user} was online (his "last seen" showed it) but did not answer your last text: "${String(t.text || 'a photo').slice(0, 60)}"`, { once: 'ign' + t.t, mood: herAff(c) >= 64 ? 'hurt' : 'annoyed', i: 0.4 });
    const call = d.calls.find(x => x.file === c.file && x.dir === 'in' && x.missed && !x.noted && now - x.t > 3 * 36e5);
    if (call) { call.noted = true; if (!d.calls.some(x => x.file === c.file && x.dir === 'out' && x.t > call.t)) noticed(c.file, 'callback', `You called ${S.user} at ${hm(call.t)} and he never called back`, { mood: 'annoyed', i: 0.35 }); }
    plBirthdayCheck(c);
  }
  for (const e of d.cal) if (e.with && !e.checked && e.t && now > e.t + 4 * 36e5) {   // a plan with her you did not show up for
    e.checked = true; const met = CMETA?.[e.with]?.last || 0;
    if (met < e.t - 3 * 36e5) noticed(e.with, 'missed_plan', `${S.user} did not show up for your plan "${e.title}" (${new Date(e.t).toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' })})`, { mood: 'hurt', i: 0.6 });
    else noticed(e.with, 'kept_plan', `${S.user} kept your plan "${e.title}"`, { mood: 'happy', i: 0.4 });
  }
  if (typeof glTick === 'function') await glTick().catch(() => {});
  plSave();
}
setTimeout(() => plTick().catch(() => {}), 8000); setInterval(() => plTick().catch(() => {}), 5 * 60e3);

// ----- 🎂 birthdays: from her card when it says, else one fixed day for her -----
function plBday(c) {
  const nd = c?.data?.extensions?.nightdeck || {}; if (/^\d{2}-\d{2}$/.test(nd.birthday || '')) return nd.birthday;
  const d = PL.doc; if (!d) return null; if (d.bdays[c.file]) return d.bdays[c.file];
  let h = 11; for (const ch of c.file) h = (h * 33 + ch.charCodeAt(0)) >>> 0;
  d.bdays[c.file] = `${String(h % 12 + 1).padStart(2, '0')}-${String((h >> 4) % 28 + 1).padStart(2, '0')}`; plSave(); return d.bdays[c.file];
}
const plToday = () => { const x = new Date(); return `${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };
const plIsBirthday = (c) => plHas(c.file) && plBday(c) === plToday();
function plBirthdayCheck(c) {
  if (!plIsBirthday(c) || new Date().getHours() < 22 || herAff(c) < 32) return;
  const day = new Date().toDateString(), key = 'bd' + day;
  const texts = (PHONE.cache[c.file] || []).filter(m => m.from === 'me' && new Date(m.t).toDateString() === day), met = CMETA?.[c.file]?.last && new Date(CMETA[c.file].last).toDateString() === day;
  if (texts.some(m => /birthday|bday|b-day|🎂|🎉/i.test(m.text || ''))) noticed(c.file, 'bday', `${S.user} wished you a happy birthday`, { once: key, mood: 'happy', i: 0.6 });
  else if (!texts.length && !met) noticed(c.file, 'bday', `It was your birthday and ${S.user} did not even message you`, { once: key, mood: 'hurt', i: 0.6 });
}

// ----- 🖼 wallpaper: she sees your phone when you are together -----
function wallpaperBlock(c) {
  const w = plS().wallpaper; if (!w?.url) return '';
  const seen = (PL.doc.wpSeen ||= {}); if (seen[c.file] === w.url) return ''; seen[c.file] = w.url; plSave();
  const who = w.char === c.file ? 'a picture of YOU' : w.char ? `a picture of ${chars.find(x => x.file === w.char)?.name || 'another girl'}` : w.caption ? `a picture: ${w.caption}` : 'a picture';
  return `\n\n[You catch a glimpse of ${S.user}'s phone lock screen: it is ${who}. React only if it matters to you.]`;
}

// ----- 🖥 phone screens (rendered inside the phone): home, settings, contacts, calendar, calls -----
const PL_APPS = [['social', '✨', 'Glimmer'], ['chats', '💬', 'Messages'], ['calls', '📞', 'Phone'], ['contacts', '👥', 'Contacts'], ['cal', '📅', 'Calendar'], ['settings', '⚙️', 'Settings']];
function plStatusIcons() { const s = plS(); return `${s.airplane ? '✈' : '📶'}${plDnd() ? ' 🌙' : ''}${s.location ? '' : ' 🚫📍'}`; }
function plHome(scr) {
  const n = unreadTotal(), miss = (PL.doc?.calls || []).filter(x => x.missed && !x.seen).length, w = plS().wallpaper?.url, where = plWhere();
  scr.innerHTML = `<div class="phomescr" ${w ? `style="background-image:linear-gradient(rgba(0,0,0,.35),rgba(0,0,0,.55)),url('${w}')"` : ''}><div class="pclock">${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}<small>${new Date().toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' })}</small><small class="plwhere">📍 ${esc(plS().location ? plWhereText(where) : 'Location off')}</small></div>
    <div class="papps">${PL_APPS.map(([k, i, l]) => `<button data-app="${k}"><span class="pappi ${k === 'social' ? 'soc' : ''}">${i}${k === 'chats' && n ? `<em>${n}</em>` : k === 'calls' && miss ? `<em>${miss}</em>` : ''}</span>${l}</button>`).join('')}</div></div>`;
  scr.querySelectorAll('[data-app]').forEach(b => b.onclick = () => { const k = b.dataset.app;
    if (k === 'social') openSocial('feed'); else if (k === 'chats') openSocial('dms'); else { PHONE.view = 'pl:' + k; renderPhone(); } });
}
function plHead(title, back = 'home') { return `<div class="phead"><button class="pback" data-plback="${back}">‹</button><h3>${esc(title)}</h3></div>`; }
function plRender(scr) {
  const v = PHONE.view.slice(3), s = plS();
  if (v === 'settings') {
    const tg = (k, label, hint) => `<label class="plrow"><span><b>${label}</b><small>${hint}</small></span><input type="checkbox" data-set="${k}" ${s[k] ? 'checked' : ''}></label>`;
    scr.innerHTML = plHead('Settings') + `<div class="plbody">
      ${tg('airplane', '✈ Airplane mode', 'Nothing comes in or goes out. Who tried to reach you remembers it.')}
      ${tg('dnd', '🌙 Do Not Disturb', `Silent between <select data-h="dndFrom">${[...Array(24).keys()].map(h => `<option ${h === s.dndFrom ? 'selected' : ''}>${h}</option>`).join('')}</select>:00 and <select data-h="dndTo">${[...Array(24).keys()].map(h => `<option ${h === s.dndTo ? 'selected' : ''}>${h}</option>`).join('')}</select>:00. They only notice slow replies.`)}
      ${tg('receipts', '✓✓ Read receipts', 'On: she sees when you read her texts (and when you leave her on read).')}
      ${tg('lastSeen', '🟢 Last seen / online', 'On: she can tell when you were online and did not answer.')}
      ${tg('location', '📍 Location sharing', `Close girls (or the ones you pick in Contacts) see where you are. Now: ${esc(plWhereText())}`)}
      <div class="plrow"><span><b>🖼 Wallpaper</b><small>${s.wallpaper ? 'Girls you meet in person may glimpse it.' : 'None'}</small></span><span><button class="ghost sm" id="plWp">Pick</button>${s.wallpaper ? '<button class="ghost sm" id="plWpX">✕</button>' : ''}</span></div>
      <label class="plrow"><span><b>💬 She texts first</b><small>While you are away and the PC is idle.</small></span><input type="checkbox" id="plTextFirst" ${S.textFirst !== false ? 'checked' : ''}></label>
      <label class="plrow"><span><b>✨ Glimmer in the background</b><small>New posts only while the PC is idle.</small></span><input type="checkbox" id="plSocAuto" ${S.socialAuto !== false ? 'checked' : ''}></label></div>`;
    scr.querySelectorAll('[data-set]').forEach(i => i.onchange = () => plSetting(i.dataset.set, i.checked));
    scr.querySelectorAll('[data-h]').forEach(i => i.onchange = () => { s[i.dataset.h] = +i.value; plSave(); });
    $('#plTextFirst').onchange = (e) => { S.textFirst = e.target.checked; saveSettings(); };
    $('#plSocAuto').onchange = (e) => { S.socialAuto = e.target.checked; saveSettings(); };
    $('#plWp').onclick = async () => { const u = await pickFromGallery({ title: '🖼 Pick a wallpaper' }); if (!u) return renderPhone(); const g = (typeof gallery !== 'undefined' ? gallery : []).find(x => x.url === u);
      s.wallpaper = { url: u, char: g?.char || null, caption: String(g?.prompt || '').slice(0, 120), t: Date.now() }; plSave(); renderPhone(); };
    if ($('#plWpX')) $('#plWpX').onclick = () => { s.wallpaper = null; plSave(); renderPhone(); };
  } else if (v === 'contacts') {
    const mine = chars.filter(c => plC(c.file)?.has).sort((a, b) => (plC(b.file)?.pinned ? 1 : 0) - (plC(a.file)?.pinned ? 1 : 0) || plName(a).localeCompare(plName(b)));
    scr.innerHTML = plHead('Contacts') + `<div class="plist">${mine.map(c => { const k = plC(c.file); return `<button class="pcontact" data-ct="${esc(c.file)}">${avatarHtml(c)}<div><b>${k.emoji ? esc(k.emoji) + ' ' : ''}${esc(plName(c))}${k.pinned ? ' 📌' : ''}</b><small>${k.blocked ? '🚫 Blocked' : k.has === 'unknown' ? 'Unknown number' : esc(plNumber(c.file))}${k.muted ? ' · 🔕' : ''}</small></div></button>`; }).join('') || '<p class="hint">Nobody yet. Ask a girl for her number when you meet her.</p>'}</div>`;
    scr.querySelectorAll('[data-ct]').forEach(b => b.onclick = () => plContactSheet(b.dataset.ct));
  } else if (v === 'calls') {
    const L = PL.doc.calls.slice(0, 40); L.forEach(x => x.seen = true); plSave();
    scr.innerHTML = plHead('Phone') + `<div class="plist">${L.map(x => { const c = chars.find(y => y.file === x.file); if (!c) return ''; return `<div class="pcontact">${avatarHtml(c)}<div><b class="${x.missed ? 'bad' : ''}">${esc(plName(c))}</b><small>${x.dir === 'in' ? (x.missed ? '↙ Missed' : '↙ Incoming') : '↗ Outgoing'} · ${timeLbl(x.t)} ${hm(x.t)}${x.secs ? ' · ' + Math.max(1, Math.round(x.secs / 60)) + ' min' : ''}</small></div><button class="ghost sm" data-call="${esc(c.file)}">📞</button></div>`; }).join('') || '<p class="hint">No calls yet.</p>'}</div>
      <p class="hint" style="padding:0 10px">Call someone from Contacts. A call is a short spoken talk; with the voice engine on you hear her.</p>`;
    scr.querySelectorAll('[data-call]').forEach(b => b.onclick = () => plCall(b.dataset.call));
  } else if (v === 'cal') plCalendar(scr);
  else if (v.startsWith('call:')) plCallScreen(scr, v.slice(5));
  scr.querySelectorAll('[data-plback]').forEach(b => b.onclick = () => { PHONE.view = b.dataset.plback === 'home' ? 'home' : b.dataset.plback; renderPhone(); });
}
function plContactSheet(file) {
  const c = chars.find(x => x.file === file), k = plC(file); if (!c || !k) return;
  sheet(`<h3>${avatarHtml(c, 'sm')} ${esc(plName(c))}</h3><p class="hint">${esc(plNumber(file))}${k.has === 'unknown' ? ' · not saved' : ''}</p>
    ${k.has === 'unknown' ? `<button class="primary" id="ctSave" style="width:100%;margin-bottom:8px">Save contact${c.name ? ' (she said she is ' + esc(c.name) + ')' : ''}</button>` : ''}
    <label class="glabel">Nickname<input id="ctNick" value="${esc(k.nick || '')}" placeholder="${esc(c.name)}"></label>
    <label class="glabel">Emoji<input id="ctEmoji" value="${esc(k.emoji || '')}" maxlength="4" placeholder="💜"></label>
    <label class="row" style="gap:8px"><input type="checkbox" id="ctPin" ${k.pinned ? 'checked' : ''}> 📌 Pin to the top</label>
    <label class="row" style="gap:8px"><input type="checkbox" id="ctMute" ${k.muted ? 'checked' : ''}> 🔕 Mute (no pop-ups)</label>
    <label class="row" style="gap:8px"><input type="checkbox" id="ctLoc" ${(k.shareLoc ?? herAff(c) >= 64) ? 'checked' : ''}> 📍 Share my location with her</label>
    <label class="row" style="gap:8px"><input type="checkbox" id="ctBlock" ${k.blocked ? 'checked' : ''}> 🚫 Block (her texts and calls fail; she will notice)</label>
    <div class="row end"><button class="ghost" id="ctDel">Delete contact</button><button class="ghost" id="ctCall">📞 Call</button><button class="ghost" id="ctMsg">💬 Message</button><button class="primary" id="ctOk">Save</button></div>`);
  if ($('#ctSave')) $('#ctSave').onclick = () => { k.has = true; noticed(file, 'number', `${S.user} saved your number`, { once: 'saved' }); plSave(); closeSheet(); renderPhone(); };
  $('#ctOk').onclick = () => {
    k.nick = $('#ctNick').value.trim(); k.emoji = $('#ctEmoji').value.trim(); k.pinned = $('#ctPin').checked; k.muted = $('#ctMute').checked;
    const loc = $('#ctLoc').checked; if (loc !== (k.shareLoc ?? herAff(c) >= 64)) { k.shareLoc = loc; noticed(file, 'location', loc ? `${S.user} started sharing his location with you` : `${S.user} stopped sharing his location with you`, { mood: loc ? 'happy' : 'curious', i: 0.4 }); }
    const bl = $('#ctBlock').checked; if (bl !== !!k.blocked) { k.blocked = bl; if (bl) k.blockedAt = Date.now(); else noticed(file, 'unblocked', `${S.user} unblocked you (he had blocked you${k.blockedAt ? ' ' + (typeof gapText === 'function' ? gapText(Date.now() - k.blockedAt) : '') + ' ago' : ''})`, { mood: 'curious', i: 0.5 }); }
    plSave(); closeSheet(); renderPhone();
  };
  $('#ctDel').onclick = () => { const b = $('#ctDel'); if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = 'Delete? Tap again'; return; }
    delete PL.doc.contacts[file]; noticed(file, 'deleted', `${S.user} deleted your number`, { mood: 'hurt', i: 0.5 }); plSave(); closeSheet(); renderPhone(); };
  $('#ctMsg').onclick = () => { closeSheet(); openThread(file); };
  $('#ctCall').onclick = () => { closeSheet(); plCall(file); };
}

// ----- 📅 calendar: your plans, the dates you agreed by text, birthdays -----
function plCalendar(scr) {
  const d = PL.doc, now = Date.now(), invites = [];
  for (const c of contacts()) for (const m of PHONE.cache[c.file] || []) if (m.invite && m.invite.status === 'accepted') invites.push({ c, m });
  const bd = contacts().filter(c => plC(c.file)?.has === true).map(c => { const [mo, da] = plBday(c).split('-').map(Number), y = new Date().getFullYear(); let t = new Date(y, mo - 1, da).getTime(); if (t < now - 864e5) t = new Date(y + 1, mo - 1, da).getTime(); return { c, t }; }).sort((a, b) => a.t - b.t).slice(0, 6);
  const mine = d.cal.filter(e => !e.t || e.t > now - 864e5).sort((a, b) => a.t - b.t);
  scr.innerHTML = plHead('Calendar') + `<div class="plbody">
    <h4>Your plans</h4>${mine.map((e, i) => `<div class="plrow"><span><b>${esc(e.title)}</b><small>${new Date(e.t).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}${e.with ? ' · with ' + esc(chars.find(c => c.file === e.with)?.name || '?') : ''}</small></span><button class="ghost sm" data-cdel="${d.cal.indexOf(e)}">✕</button></div>`).join('') || '<p class="hint">Nothing planned.</p>'}
    <div class="plnew"><input id="calT" placeholder="What (dinner, movie…)"><input id="calD" type="datetime-local"><select id="calW"><option value="">alone</option>${contacts().filter(c => plC(c.file)?.has === true).map(c => `<option value="${esc(c.file)}">with ${esc(plName(c))}</option>`).join('')}</select><button class="primary sm" id="calAdd">Add</button></div>
    <p class="hint">A plan with her: she knows about it, and remembers if you don't show up (meet her in person around that time).</p>
    <h4>Agreed by text</h4>${invites.map(({ c, m }) => `<div class="plrow"><span><b>💌 ${esc(m.invite.place)}</b><small>${esc(m.invite.when)} · ${esc(plName(c))}</small></span></div>`).join('') || '<p class="hint">No accepted invitations.</p>'}
    <h4>Birthdays</h4>${bd.map(({ c, t }) => `<div class="plrow"><span><b>🎂 ${esc(plName(c))}</b><small>${new Date(t).toLocaleDateString([], { month: 'long', day: 'numeric' })}${plIsBirthday(c) ? ' · TODAY' : ''}</small></span></div>`).join('') || '<p class="hint">Save some numbers first.</p>'}</div>`;
  $('#calAdd').onclick = () => { const title = $('#calT').value.trim(), t = new Date($('#calD').value).getTime(), w = $('#calW').value; if (!title || !t) return toast('A name and a time, please');
    d.cal.push({ id: Date.now().toString(36), title, t, with: w || null }); if (w) noticed(w, 'plan', `You and ${S.user} have a plan: "${title}" on ${new Date(t).toLocaleString([], { weekday: 'long', hour: '2-digit', minute: '2-digit' })}`, { mood: 'excited', i: 0.35 });
    plSave(); renderPhone(); };
  scr.querySelectorAll('[data-cdel]').forEach(b => b.onclick = () => { const e = d.cal[+b.dataset.cdel]; d.cal.splice(+b.dataset.cdel, 1);
    if (e?.with && e.t > Date.now()) noticed(e.with, 'plan_cancel', `${S.user} cancelled your plan "${e.title}"`, { mood: 'sad', i: 0.45 }); plSave(); renderPhone(); });
  const p = new Date(Date.now() + 864e5); p.setMinutes(0); $('#calD').value = new Date(p - p.getTimezoneOffset() * 6e4).toISOString().slice(0, 16);
}

// ----- 📞 calls: a short spoken talk (her voice if the voice engine is on) -----
const CALL = { file: null, log: [], t0: 0, busy: false };
function plCall(file) {
  const c = chars.find(x => x.file === file); if (!c) return;
  if (plS().airplane) return toast('✈ Airplane mode is on');
  if (plC(file)?.blocked) return toast('🚫 You blocked her');
  CALL.file = file; CALL.log = []; CALL.t0 = Date.now(); CALL.busy = true;
  PL.doc.calls.unshift({ file, dir: 'out', t: Date.now() }); plSave();
  PHONE.view = 'pl:call:' + file; renderPhone();
  herStatus(c).then(x => {   // she picks up depending on what she is doing
    if (CALL.file !== file) return;
    if (x.avail === 'asleep' || (x.avail === 'busy' && Math.random() < 0.6)) { CALL.file = null; const o = PL.doc.calls.find(y => y.file === file && y.dir === 'out'); if (o) o.noAnswer = true;
      noticed(file, 'missed_his_call', `You missed a call from ${S.user} at ${hm(Date.now())} (you were ${x.doing})`, {}); plSave(); toast(`📵 ${plName(c)} didn't pick up${x.avail === 'asleep' ? ' (asleep?)' : ''}`); PHONE.view = 'pl:calls'; renderPhone(); return; }
    callTurn(c, true);
  });
}
function plCallScreen(scr, file) {
  const c = chars.find(x => x.file === file); if (!c) return;
  const secs = Math.round((Date.now() - CALL.t0) / 1000);
  scr.innerHTML = `<div class="plcall">${avatarHtml(c, 'big')}<b>${esc(plName(c))}</b><small id="callT">${CALL.busy && !CALL.log.length ? 'Calling…' : `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`}</small>
    <div class="callog" id="callLog">${CALL.log.map(x => `<p class="${x.who}">${esc(x.text)}</p>`).join('')}${CALL.busy && CALL.log.length ? '<p class="her">…</p>' : ''}</div>
    <div class="ptype"><input id="callIn" placeholder="Say something…" autocomplete="off"><button id="callSay">➤</button></div>
    <button class="primary danger" id="callEnd">📵 Hang up</button></div>`;
  const lg = $('#callLog'); if (lg) lg.scrollTop = lg.scrollHeight;
  const say = () => { const t = $('#callIn').value.trim(); if (!t || CALL.busy) return; CALL.log.push({ who: 'me', text: t }); callTurn(c); };
  $('#callSay').onclick = say; $('#callIn').onkeydown = (e) => { if (e.key === 'Enter') say(); }; $('#callIn').focus();
  $('#callEnd').onclick = () => plHangUp(c);
}
async function callTurn(c, first = false) {
  CALL.busy = true; renderPhone();
  try {
    const dev = await deviceOf(c), sys = textSystem(c, dev) + `\n\n[A VOICE CALL] ${first ? `${S.user} is calling you; you pick up.` : `You are on the phone with ${S.user}.`} Speak, do not text: 1-2 short spoken sentences, natural, no emoji, no actions, no brackets.`;
    const turns = [{ role: 'system', content: sys }]; for (const x of CALL.log.slice(-12)) turns.push({ role: x.who === 'me' ? 'user' : 'assistant', content: x.text });
    if (turns.length === 1 || turns[turns.length - 1].role === 'assistant') turns.push({ role: 'user', content: first ? '(The call connects. Answer the phone.)' : '(He is silent for a moment.)' });
    const raw = await llmTurns(turns, 90, 0.85), line = String(raw).replace(/\[[^\]]*\]|\*[^*]*\*/g, '').replace(/\s+/g, ' ').trim().slice(0, 300);
    if (line && !OOC_META.test(line)) { CALL.log.push({ who: 'her', text: line });
      try { if (typeof voiceOn === 'function' && voiceOn() && typeof voiceFor === 'function' && voiceFor(c) && typeof speak === 'function') speak(line, voiceFor(c), null, true); } catch (e) {} }
  } catch (e) { toast('⚠️ ' + e.message); }
  CALL.busy = false; if (PHONE.view === 'pl:call:' + c.file) renderPhone();
}
function plHangUp(c) {
  const secs = Math.round((Date.now() - CALL.t0) / 1000), x = PL.doc.calls.find(y => y.file === c.file && y.dir === 'out'); if (x) x.secs = secs;
  if (CALL.log.length > 1 && typeof remember === 'function') remember(c, `Phone call with ${S.user} (${Math.max(1, Math.round(secs / 60))} min): ${CALL.log.filter(y => y.who === 'me').map(y => y.text).slice(-3).join(' / ').slice(0, 160)}`, 3, 'call');
  noticed(c.file, 'call', `You talked with ${S.user} on the phone for ${Math.max(1, Math.round(secs / 60))} min`, {});
  if (typeof stopSpeak === 'function') stopSpeak();
  CALL.file = null; plSave(); PHONE.view = 'pl:calls'; renderPhone();
}
setInterval(() => { if (CALL.file && PHONE.view === 'pl:call:' + CALL.file) { const e = $('#callT'), s = Math.round((Date.now() - CALL.t0) / 1000); if (e && CALL.log.length) e.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; } }, 1000);

// ----- ☎ a wrong number: a girl you have not met texts you by mistake (rare, idle only, she must be from a world with phones) -----
async function plWrongNumber() {
  await plLoad(); const d = PL.doc;
  if (S.textFirst === false || !idleLife() || PHONE.busy || plS().airplane || Date.now() - (d.lastWrong || 0) < 3 * 864e5 || Math.random() > 0.04) return;
  const pool = chars.filter(c => cardKind?.(c) === 'character' && !isGroup(c) && !plC(c.file) && !CMETA?.[c.file]?.last && phoneWorld(c));
  if (!pool.length) return; const c = pool[Math.floor(Math.random() * pool.length)];
  d.lastWrong = Date.now(); d.contacts[c.file] = { has: 'unknown', via: 'wrong', at: Date.now() }; plSave();
  try { const out = await herReply(c, true); if (out.length) { plNotify(c.file, `📱 ${plNumber(c.file)}: ${String(out[0].text || '').slice(0, 70)}`); phoneRefresh(); } else { delete d.contacts[c.file]; plSave(); } }
  catch (e) { delete d.contacts[c.file]; plSave(); }
}
setInterval(() => plWrongNumber().catch(() => {}), 25 * 60e3);
plLoad().then(() => { plGrandfather(); setTimeout(plGrandfather, 6000); });

// ----- sending and the notes shown in her conversation -----
function plCanSend(c) {
  if (plS().airplane) return '✈ Airplane mode is on: no service';
  const k = plC(c.file);
  if (k?.blocked) return `🚫 You blocked ${plName(c)} (⋯ to unblock)`;
  if (!k?.has && !(typeof glMutual === 'function' && glMutual(c.file))) return `You don't have ${c.name.split(' ')[0]}'s number yet. Ask her when you meet, or follow each other on Glimmer.`;
  return '';
}
function plThreadNote(c) {
  const k = plC(c.file), x = typeof herStatusKnown === 'function' ? herStatusKnown(c) : null, notes = [];
  if (plS().airplane) notes.push('✈ Airplane mode: nothing gets in or out.');
  if (k?.blocked) notes.push('🚫 You blocked her. Her texts and calls fail (she can tell).');
  if (k?.has === 'unknown') notes.push(`Unknown number ${esc(plNumber(c.file))} · ⋯ to save the contact`);
  if (!k?.has && typeof glMutual === 'function' && glMutual(c.file)) notes.push('✨ Glimmer DM (you don\'t have her number)');
  if (x?.avail === 'asleep') notes.push('😴 She seems to be asleep: she will answer when she wakes up.');
  else if (x?.avail === 'busy') notes.push(`🟠 She's busy (${esc(x.doing)}): replies may be short.`);
  return notes.length ? `<div class="plnote">${notes.join('<br>')}</div>` : '';
}
// after a good date she may post about it (vaguely) the next time Glimmer refreshes
if (typeof relBump === 'function') { const _relBumpPL = relBump; relBump = function (file, key, n, note) { const r = _relBumpPL.apply(this, arguments);
  try { if (key === 'dates' && typeof SOC !== 'undefined' && SOC.doc) { SOC.doc.hints[file] = { text: `a date with someone special: ${String(note || '').replace(/^Date:\s*/, '')}`, t: Date.now() }; socSave(); } } catch (e) {} return r; }; }

// ---------- 🎬 immersion: scene card, moments, her voice and mind, her day, action chips, immersive prose ----------
const IMM = { moments: null };
const isChat1 = () => !!cur && !isGroup() && !(typeof isAdventure === 'function' && isAdventure());
const dayPart = (h = new Date().getHours()) => h < 5 ? ['night', '🌙'] : h < 11 ? ['morning', '🌅'] : h < 17 ? ['afternoon', '☀️'] : h < 20 ? ['evening', '🌇'] : ['night', '🌙'];
// weather: the same for everyone on a given day and world (code, seeded), so it stays consistent across chats
function weatherNow(c) {
  const wid = c?.data?.extensions?.nightdeck?.world || '', d = new Date(), seed = [...`${wid}${d.toDateString()}${Math.floor(d.getHours() / 6)}`].reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) >>> 0, 7);
  const W = [['clear sky', '☀️'], ['clear sky', '☀️'], ['a few clouds', '⛅'], ['overcast', '☁️'], ['light rain', '🌦'], ['rain', '🌧'], ['windy', '🍃'], ['misty', '🌫']];
  const w = W[seed % W.length]; return dayPart()[0] === 'night' && w[1] === '☀️' ? ['clear night', '✨'] : w;
}
const outfitNow = (c) => (isGroup() ? relState(c.file).outfit : chatState?.outfit) || lookOf?.(c)?.outfit || '';

// ----- 3) scene card: where, when, weather, what she wears, her mood (when you can read it) -----
function renderScene() {
  let el = $('#sceneCard'); const msgsEl = $('#msgs');
  if (!isChat1() || !msgsEl) { el?.remove(); return; }
  if (!el) { el = document.createElement('div'); el.id = 'sceneCard'; msgsEl.before(el); }
  const c = cur, act = typeof nowActivity === 'function' ? nowActivity(c) : null, [dp, dpi] = dayPart(), [wt, wti] = weatherNow(c), o = outfitNow(c), m = typeof moodOf === 'function' ? moodOf(c) : null;
  const place = chatState?.location || act?.place || '';
  const wn = typeof worldOfCard === 'function' ? worldOfCard(c)?.name || (typeof WORLDS !== 'undefined' && Array.isArray(WORLDS) ? WORLDS.find(w => w.id === (c.data?.extensions?.nightdeck?.world || c.data?.extensions?.nightdeck?.rpg?.world))?.name : '') : '';
  const locOff = typeof plS === 'function' && !plS().location;
  el.innerHTML = `<span title="Where you are${locOff ? ' (location sharing is off: nobody sees it)' : ''}">📍 ${esc(place || 'Unknown')}${wn ? ' · ' + esc(wn) : ''}${locOff ? ' 🚫' : ''}</span><span title="Time">${dpi} ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span><span title="Weather">${wti} ${esc(wt)}</span>` +
    `${o ? `<span title="What she is wearing">👗 ${esc(String(o).split(',').slice(0, 2).join(','))}</span>` : ''}${m ? `<span title="Her mood">${typeof moodShown === 'function' && !hasPerk?.(c, 'mood') ? '🔒 mood' : `${MOOD_ICON?.[m.m] || ''} ${m.m}`}</span>` : ''}`;
}
// ----- 9) action chips: things you can do right now, from her closeness, mood, the place and the weather (code) -----
const ACTS = {
  low: ['ask about her day', 'compliment her outfit', 'tease her a little', 'offer to buy her a drink', 'ask what she likes to do'],
  mid: ['take her hand', 'sit a little closer', 'brush a strand of hair from her face', 'invite her for a walk', 'tell her she looks beautiful'],
  high: ['pull her into a hug', 'kiss her', 'whisper something in her ear', 'rest your head on her shoulder', 'hold her close'],
  annoyed: ['apologize', 'ask what is wrong'], angry: ['apologize sincerely', 'give her some space'], sad: ['comfort her', 'hold her quietly'], hurt: ['apologize', 'ask how you can make it right'],
  lonely: ['tell her you missed her', 'stay with her a while'], bored: ['suggest something fun to do', 'challenge her to a game'], shy: ['reassure her gently'], flirty: ['flirt back', 'lean in closer'], jealous: ['reassure her she is the only one'],
  rain: ['share your umbrella', 'wait out the rain together'], night: ['walk her home', 'look at the stars together'], morning: ['bring her a coffee'], cafe: ['order for her', 'share a dessert'], bar: ['buy her a drink'],
};
let chipsSig = '';
function renderChips() {
  let el = $('#actChips'); const row = document.querySelector('.inrow');
  if (!isChat1() || !row || busy || S.actChips === false) { el?.remove(); chipsSig = ''; return; }
  const c = cur, a = chatState?.affection ?? 40, m = typeof moodOf === 'function' ? moodOf(c).m : '', place = String(chatState?.location || nowActivity?.(c)?.place || '').toLowerCase(), wt = weatherNow(c)[0], dp = dayPart()[0];
  const sig = `${c.file}|${msgs.length}|${m}|${place}|${wt}|${dp}`; if (sig === chipsSig && el) return; chipsSig = sig;
  const seed = msgs.length, pick = (l, n) => { const out = []; for (let i = 0; i < l.length && out.length < n; i++) out.push(l[(seed + i * 3) % l.length]); return [...new Set(out)]; };
  const pool = [...(ACTS[m] ? pick(ACTS[m], 1) : []), ...(/rain/.test(wt) ? pick(ACTS.rain, 1) : []), ...(ACTS[dp] ? pick(ACTS[dp], 1) : []), ...(/caf|coffee|tea/.test(place) ? pick(ACTS.cafe, 1) : /bar|club|pub/.test(place) ? pick(ACTS.bar, 1) : []),
    ...pick(a >= 70 ? ACTS.high : a >= 40 ? ACTS.mid : ACTS.low, 2)];
  const acts = [...new Set(pool)].slice(0, 3);
  if (!el) { el = document.createElement('div'); el.id = 'actChips'; row.before(el); }
  el.innerHTML = acts.map(x => `<button class="achip2" data-act="${esc(x)}">${esc(x)}</button>`).join('') + `<button class="achip2 gift" data-gift>🎁 gift</button>` +
    (typeof hasPerk === 'function' && hasPerk(c, 'date') && !(typeof dateOn === 'function' && dateOn()) ? `<button class="achip2" data-date>💞 ask her out</button>` : '');
  el.querySelectorAll('[data-act]').forEach(b => b.onclick = () => { const i = $('#input'); i.value = `*${b.dataset.act.replace(/\bher\b/, c.name.split(' ')[0])}*${i.value ? ' ' + i.value : ' '}`; i.focus(); i.dispatchEvent(new Event('input')); });
  el.querySelector('[data-gift]').onclick = () => typeof openGiftSheet === 'function' && openGiftSheet();
  const dt = el.querySelector('[data-date]'); if (dt) dt.onclick = () => askDate(false);
}
// ----- 6) read her mind, 7) she remembers: shown under her replies -----
function decorateMsgs() {
  if (!cur) return;
  document.querySelectorAll('#msgs .bub[data-mi]').forEach(b => {
    const m = msgs[+b.dataset.mi]; if (!m || m.role === 'user' || m.streaming || b.dataset.imm) return; b.dataset.imm = '1';
    const c = charOf?.(m) || cur;
    if (m.recalled) b.insertAdjacentHTML('afterend', `<div class="mchip" title="Something she remembered">💭 she remembers: ${esc(m.recalled)}</div>`);
    if (m.thought && typeof hasPerk === 'function' && hasPerk(c, 'mind')) b.insertAdjacentHTML('afterend', `<div class="thought" title="What she is really thinking">💭 <i>${esc(m.thought)}</i></div>`);
  });
}
const _renderMsgsI = renderMsgs;
renderMsgs = function () { _renderMsgsI(); try { renderScene(); renderChips(); decorateMsgs(); } catch (e) {} };

// ----- prompts: the scene, her thoughts, immersive prose -----
const _systemPromptI = systemPrompt;
systemPrompt = function () {
  let p = _systemPromptI(); if (!isChat1()) return p;
  const c = cur, act = nowActivity?.(c), [wt] = weatherNow(c), place = chatState?.location || act?.place;
  p += `\n\n[The scene right now] ${place ? 'Place: ' + place + '. ' : ''}Time: ${dayPart()[0]}, ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}. Weather: ${wt}.${outfitNow(c) ? ' She is wearing: ' + outfitNow(c) + '.' : ''} Let the place, light and weather show in the details.`;
  if (S.immersive) p += `\n\n[Writing] Immersive prose: concrete sensory detail (what he sees, hears, smells, feels), her body language and small gestures, short paragraphs, show feelings instead of naming them. Keep her lines natural.`;
  if (typeof hasPerk === 'function' && hasPerk(c, 'mind')) p += `\n\nBefore the [mood] line, add one more hidden line: [thought: what you privately think right now, one sentence in first person; it may contradict what you said]. It is removed before he sees it.`;
  return p;
};
const _afterReplyI = afterReply;
afterReply = function (target) {
  try {
    if (window.LAST_THOUGHT && Date.now() - window.LAST_THOUGHT.at < 30e3) { target.thought = window.LAST_THOUGHT.t; window.LAST_THOUGHT = null; }
    const lr = MEMX?.last; if (lr && cur && lr.file === cur.file && Date.now() - lr.at < 120e3 && target.text) {   // did she actually bring a memory up?
      const kw = new Set(kwOf(target.text)), hit = lr.items.map(e => ({ e, n: e.kw.filter(w => kw.has(w)).length })).sort((a, b) => b.n - a.n)[0];
      if (hit && hit.n >= 2) target.recalled = hit.e.text.length > 90 ? hit.e.text.slice(0, 88) + '…' : hit.e.text;
    }
  } catch (e) {}
  return _afterReplyI(target);
};
// memBlock remembers what it handed over (for the chip)
if (typeof memBlock === 'function') { const _mb = memBlock; memBlock = function (c, q, skip) { const out = _mb(c, q, skip); try { MEMX.last = { file: c.file, items: recall(c, q, 4, skip), at: Date.now() }; } catch (e) {} return out; }; }

// ----- 4) her voice follows her mood (Chatterbox) -----
const MOOD_VOICE = { shy: 0.35, sad: 0.45, hurt: 0.5, neutral: 0.5, curious: 0.55, bored: 0.4, lonely: 0.45, happy: 0.6, annoyed: 0.6, playful: 0.65, jealous: 0.65, flirty: 0.7, aroused: 0.75, excited: 0.8, angry: 0.85 };
const _fetchI = window.fetch;
window.fetch = (u, o = {}) => {
  try { if (typeof u === 'string' && u.startsWith('/tts/api/extra/tts') && voiceInfo?.engine === 'chatterbox' && o.body && cur) { const b = JSON.parse(o.body); b.exaggeration = MOOD_VOICE[moodOf?.(cur)?.m] ?? 0.5; o = { ...o, body: JSON.stringify(b) }; } } catch (e) {}
  return _fetchI(u, o);
};

// ----- 8) her day: she starts where she is, contacts show what she is doing, busy means she answers later -----
const _openCharI = openChar;
openChar = async function (c, go) {
  const r = await _openCharI(c, go);
  try {
    if (isChat1() && cur?.file === c.file) {
      await ensureRoutine?.(c); const act = nowActivity?.(c), last = CMETA?.[c.file]?.last || 0;
      if (act && Date.now() - last > 2 * 36e5 && msgs.length > 1) {
        chatState.location = act.place; chatState.director = { text: `Some time has passed. Right now ${c.name} is ${act.doing} at ${act.place}; the scene picks up there when ${S.user} finds her or arrives.`, keep: false }; renderDirector?.(); saveChat?.();
      }
      renderScene(); renderChips();
    }
  } catch (e) {}
  return r;
};
const _renderPhoneI = renderPhone;
renderPhone = function () {
  _renderPhoneI();
  document.querySelectorAll('#view-phone [data-pc]').forEach(b => {
    const c = chars.find(x => x.file === b.dataset.pc), act = c && nowActivity?.(c); if (!act || b.querySelector('.pact')) return;
    b.querySelector('div')?.insertAdjacentHTML('beforeend', `<small class="pact">📍 ${esc(act.doing)} · until ${esc(act.to)}</small>`);
  });
};
const BUSY = /work|shift|class|lecture|training|duty|study|meeting|sleep|asleep|patrol|practice|exam/i;
let TEXT_NOW = false;
if (typeof textNow === 'function') { const _tn = textNow; textNow = async function (c) { TEXT_NOW = true; try { return await _tn(c); } finally { TEXT_NOW = false; } }; }
const _herReplyI = herReply;
herReply = async function (c, opener = false) {
  const act = nowActivity?.(c);
  if (!opener && c.__late) return [];   // she already owes you an answer: she replies to everything at once when she gets to it
  if (!opener && !TEXT_NOW && act && BUSY.test(act.doing) && Math.random() < 0.6 && !c.__late) {   // she is busy: she answers when she gets a moment
    const wait = (1 + Math.random() * 3) * 60e3; c.__late = true;
    toast(`📱 ${c.name} is ${act.doing}; she'll answer when she can`);
    setTimeout(async () => { try { const out = await _herReplyI(c, false); if (out.length) { toast(`📱 ${c.name}: ${out[0].text || 'sent you something'}`.slice(0, 90)); sfx?.('text'); } phoneRefresh(); if (PHONE.open && PHONE.file === c.file) renderPhone(); } catch (e) {} c.__late = false; }, wait);
    return [];
  }
  return _herReplyI(c, opener);
};

// ----- 2) moments: a milestone gets its own picture, kept in an album -----
const MOMENT_TAGS = { first_date: 'date night, couple, walking side by side, smiling, city lights', first_kiss: 'kiss, couple, close-up, blush, eyes closed', confession: 'confession, blush, hands clasped to chest, looking at viewer, nervous smile',
  first_fight: 'argument, angry, crossed arms, tears in eyes', made_up: 'hug, relieved smile, tears of joy', met_friends: 'group of friends, laughing, cafe table', first_gift: 'holding a wrapped gift, happy, blush',
  first_night: 'night, bedroom, cuddling under a blanket, soft lamp light, tender', said_i_love_you: 'tearful smile, blush, close-up, soft light', moved_in: 'new apartment, cardboard boxes, happy, sunlight', breakup: 'sad, tears, rain, looking away' };
async function momentsLoad() { if (!IMM.moments) IMM.moments = await fetch('/api/kv/moments').then(r => r.json()).catch(() => ({})); return IMM.moments; }
async function snapMoment(c, key) {
  if (!c || !MOMENT_TAGS[key]) return;
  const label = `${MILESTONES?.[key] || key} with ${c.name}`, tags = await charTags(c), styleId = S.charStyle?.[c.file] || S.style || 'anime', face = await faceRefFor(c).catch(() => null);
  const place = chatState?.location || '', [wt] = weatherNow(c), dp = dayPart()[0];
  const pos = `${stylePos(styleId)}, 1girl, 1boy, faceless male, ${MOMENT_TAGS[key]}, ${tags}${place ? ', ' + place : ''}, ${dp}${/rain/.test(wt) ? ', rain' : ''}, cinematic lighting, detailed background`;
  const out = await jobRun(face ? 'imageface' : 'image', sdxlWF(pos, styleNeg(styleId), 1216, 832, styleId, { face, faceWeight: 0.45, faceEnd: 0.6 }), () => {});
  const d = await momentsLoad(); (d[c.file] ||= []).push({ key, label: MILESTONES?.[key] || key, url: out[0].url, t: Date.now() });
  fetch('/api/kv/moments', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ doc: d }) });
  addToGallery?.([{ kind: 'img', url: out[0].url, prompt: pos, style: styleId, label }], c.file); toast(`📸 A moment to remember: ${label}`);
}
if (typeof trackTask === 'function') trackTask('snapMoment', (c, k) => `📸 Moment: ${MILESTONES?.[k] || k} with ${c?.name || 'her'}`, true);
const _onMilestoneI = onMilestone;
onMilestone = function (key, ch) {
  const had = (chatState?.milestones || []).some(m => m.key === key && m.who === ch?.file);
  _onMilestoneI(key, ch); if (!had && S.momentPics !== false) snapMoment(ch, key).catch(() => {});
};
const _openOurStoryI = openOurStory;
openOurStory = async function (c) {
  await momentsLoad(); await _openOurStoryI(c);
  const list = (IMM.moments?.[c.file] || []).slice().reverse(), host = document.querySelector('#sheet .sbody'); if (!host || !list.length) return;
  const box = document.createElement('div'); box.innerHTML = `<h4 class="hubsub">📸 Moments</h4><div class="malbum">${list.map(m => `<figure><img src="${m.url}" data-zoom><figcaption>${esc(m.label)} · ${new Date(m.t).toLocaleDateString([], { month: 'short', day: 'numeric' })}</figcaption></figure>`).join('')}</div>`;
  const firstH = host.querySelector('.hubsub'); firstH ? firstH.before(box) : host.appendChild(box);
};

// ----- 10) immersive writing toggle (➕ menu) -----
(function () {
  const dir = document.getElementById('btnDirect'); if (!dir || document.getElementById('btnImm')) return;
  const b = document.createElement('button'); b.id = 'btnImm';
  const lbl = () => { b.textContent = S.immersive ? '✨ Immersive writing: on' : '✨ Immersive writing: off'; };
  b.onclick = () => { S.immersive = !S.immersive; saveSettings(); lbl(); toast(S.immersive ? '✨ Richer prose: senses, body language, show not tell' : 'Normal writing'); };
  lbl(); dir.before(b);
})();
setInterval(() => { if (isChat1() && $('#sceneCard')) renderScene(); }, 60e3);
// ----- grounding: fewer, non-conflicting instructions + the key facts pinned right before her reply -----
const PIN_TOKENS = 8000;   // older chat lives in the summary and the memory index; a shorter window keeps a mid-size model sharp
const _sysG = systemPrompt;
systemPrompt = function (...a) {
  let s = _sysG.apply(this, a);
  if (!isChat1() || (typeof isAdventure === 'function' && isAdventure())) return s;
  const hers = msgs.filter(m => m.role !== 'user' && !m.streaming).length;
  // the opening scenario is the past once the chat has moved on: the scene below is what is true now
  if (hers >= 3) s = s.replace('\n[Scenario]\n', '\n[How it began (the past; [The scene right now] below is what is true now)]\n');
  // her own replies show her voice by now: the example lines only add noise (and old details)
  // (the example lines stay: on a 12B model they are what keeps her voice hers)
  return s.replace(/\n{3,}/g, '\n\n');
};
function pinFacts(c) {
  const st = typeof chatState !== 'undefined' ? chatState : null, a = st?.affection, stage = a != null && typeof stageOf === 'function' ? stageOf(a) : null;
  const act = typeof nowActivity === 'function' ? nowActivity(c) : null, place = st?.location || act?.place || '', [dp] = dayPart(), [wt] = weatherNow(c);
  const m = typeof moodOf === 'function' ? moodOf(c) : null;
  const sum = String(st?.memory?.summary || '').trim().split(/(?<=[.!?])\s+/).filter(Boolean).slice(-2).join(' ');
  const f = [
    stage ? `${S.user} is a ${stage[1].toLowerCase()} to you (${stage[2].split(';')[0]})` : '',
    `now: ${[place, dp, wt].filter(Boolean).join(', ')}`,
    m ? `you feel ${m.m}` : '',
    sum ? `latest in your story: ${sum.slice(0, 260)}` : '',
  ].filter(Boolean);
  return `\n\n[Keep in mind, ${c.name}: ${f.join('; ')}. Write only ${c.name}'s reply, never ${S.user}'s words or actions${typeof MOOD_TAG === 'function' ? '; end with the hidden [mood: X] line' : ''}.]`;
}
const _histG = history;
history = function (limitChars) {
  const out = _histG(Math.min(limitChars, PIN_TOKENS * 3.2));
  try {
    if (isChat1() && !(typeof isAdventure === 'function' && isAdventure()) && cur) {
      const i = out.length - 1 - [...out].reverse().findIndex(x => x.role === 'user');
      if (i >= 0 && i < out.length && out[i].role === 'user') out[i] = { ...out[i], content: out[i].content + pinFacts(cur) };
    }
  } catch (e) {}
  return out;
};

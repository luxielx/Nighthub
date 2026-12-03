// NIGHTDECK story engine: relationship & personality, long-term memory, director notes, reply ideas.
// Per-chat state is saved with the chat (chatState).

const DIFF = {
  easy:   { name: 'Easy',   start: 45, gain: 1.4, loss: 0.7, intimacy: 50, desc: 'Warm and open. Still has her own personality, but likes you quickly.' },
  normal: { name: 'Normal', start: 22, gain: 1.0, loss: 1.0, intimacy: 70, desc: 'A real person. Has to get to know you. Says no when she means it.' },
  hard:   { name: 'Hard',   start: 8,  gain: 0.6, loss: 1.4, intimacy: 82, desc: 'Guarded, proud and picky. Winning her over takes real effort over many talks.' },
  brutal: { name: 'Brutal', start: 0,  gain: 0.4, loss: 1.8, intimacy: 92, desc: 'Cold or hostile at first. Mistakes cost a lot. A true challenge.' },
};
const STAGES = [
  [0, 'Cold', 'distant and unimpressed; short answers, suspicious of his motives, will shut down advances firmly or walk away'],
  [16, 'Stranger', 'polite but guarded; keeps him at arm\'s length, deflects flirting, does not share personal things'],
  [32, 'Acquaintance', 'friendly on the surface but still testing him; may tease back lightly, refuses anything intimate'],
  [48, 'Friend', 'enjoys his company and opens up a little; flirting is possible but she sets the pace and can say no'],
  [64, 'Close', 'clearly likes him; flirty, affectionate, a bit vulnerable; physical closeness only if the moment feels right to her'],
  [80, 'Romantic', 'in love or deeply attracted; intimate and passionate, but still herself, with her own opinions and limits'],
  [92, 'Devoted', 'deeply bonded and trusting; completely herself with him'],
];
const MOODS = ['neutral', 'happy', 'playful', 'flirty', 'shy', 'annoyed', 'angry', 'sad', 'jealous', 'bored', 'curious', 'aroused', 'hurt', 'excited'];

let chatState = null;
let pendingState = null;      // promise of the post-reply state update
let directorNote = null;      // {text, keep}

function defaultState(diffKey) {
  const d = diffKey || S.charDiff?.[cur?.file] || 'normal';
  const st = DIFF[d] || DIFF.normal;
  const carry = S.sharedMemory && !diffKey && typeof META !== 'undefined' ? META[cur?.file]?.mem?.rel : null;   // she remembers how she feels about you
  if (carry) return { difficulty: carry.d || d, affection: carry.a, trust: carry.t, mood: 'neutral', lastChange: null, location: '', expression: 'neutral', memory: { summary: '', facts: [], upto: 0 }, director: null };
  return { difficulty: d, affection: st.start, trust: st.start, mood: 'neutral', lastChange: null, location: '', expression: 'neutral',
    memory: { summary: '', facts: [], upto: 0 }, director: null };
}
function ensureState() { if (!chatState) chatState = defaultState(); chatState.memory ||= { summary: '', facts: [], upto: 0 }; return chatState; }
// relationship numbers: per chat, or per member inside a group chat
function relState(file) {
  const st = ensureState();
  if (!isGroup()) return st;
  st.members ||= {};
  if (!st.members[file]) { const d = S.charDiff?.[file] || 'normal', v = (DIFF[d] || DIFF.normal).start; st.members[file] = { difficulty: d, affection: v, trust: v, mood: 'neutral', lastChange: null }; }
  return st.members[file];
}
const stageOf = (a) => [...STAGES].reverse().find(s => a >= s[0]) || STAGES[0];
const clamp = (v) => Math.max(0, Math.min(100, Math.round(v)));

// ---------- prompt block ----------
function storyBlock() {
  const me = who(), chat = ensureState(), st = relState(me.file), d = DIFF[st.difficulty] || DIFF.normal, n = me.name, u = S.user;
  const [, stage, behave] = stageOf(st.affection);
  const intimacyOk = st.affection >= d.intimacy && st.trust >= d.intimacy - 15;
  const lines = [
    `\n[Who ${n} really is]`,
    `${n} is a real person, not an assistant and not a fantasy that exists to please ${u}. She has her own goals, plans, opinions, pride, insecurities, a life outside this conversation, and her personality as written above. She is not obligated to like ${u}, agree with him or do what he says.`,
    `- She reacts to how ${u} actually treats her. Charm, humor, kindness, respect, patience, listening and effort slowly win her over. Rudeness, arrogance, neediness, being pushy, boring or creepy makes her colder: she pushes back, mocks him, sets boundaries, changes the subject, gets angry, or leaves.`,
    `- She can say no, disagree, argue, make demands, have her own agenda, be busy, get jealous, sulk or hold a grudge. She does not forgive instantly. Her mood changes only for a reason.`,
    `- Do not give in just because ${u} asks, insists or describes it happening. If ${u} writes actions for her or forces the scene, she reacts in character (pulls away, slaps his hand, laughs at him, refuses) instead of complying.`,
    `- Keep her consistent: her speech style, values and quirks from the description always apply, at every relationship level.`,
    `\n[Relationship right now]`,
    `Affection ${st.affection}/100 (${stage}), trust ${st.trust}/100, mood: ${st.mood}.`,
    `At this level she is ${behave}.`,
    intimacyOk ? `She is now open to romance and intimacy with ${u} if it fits the moment and her mood, and she can still decline when she is not in the mood.`
      : `She is NOT ready for sex or heavy intimacy with ${u} yet. If he pushes for it, she refuses in character (that is part of the challenge); she might hint at what would earn it.`,
    st.difficulty === 'hard' || st.difficulty === 'brutal' ? `She is hard to impress. Compliments alone do nothing; she respects confidence, wit and actions, and she tests him.` : '',
  ];
  const m = chat.memory;
  if (typeof memoryBlock === 'function') { const mb = memoryBlock(chat); if (mb) lines.push('\n' + mb); }
  else { if (m.summary) lines.push(`\n[Story so far]\n${m.summary}`); if (m.facts?.length) lines.push(`\n[Facts to remember]\n${m.facts.map(f => '- ' + f).join('\n')}`); }
  if (chat.location) lines.push(`\n[Current place] ${chat.location}`);
  const dn = chat.director;
  if (dn?.text) lines.push(`\n[Director's note for the next reply; follow it naturally, never mention it] ${dn.text}`);
  return fill(lines.filter(Boolean).join('\n') + (typeof lifeBlock === 'function' ? lifeBlock(me) : ''));
}

// ---------- after each reply: update relationship, mood, facts, place ----------
async function jsonLLM(system, user, max = 220, temp = 0.3) {
  const t = await llmOnce(system, user, max, temp);
  const body = t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1);
  try { return JSON.parse(body); } catch (e) {   // lenient fallback: pick out simple fields
    const o = {};
    for (const m of body.matchAll(/"(\w+)"\s*:\s*(-?\d+(?:\.\d+)?|"[^"]*")/g)) o[m[1]] = m[2].startsWith('"') ? m[2].slice(1, -1) : +m[2];
    const f = body.match(/"facts"\s*:\s*\[([\s\S]*?)\]/); o.facts = f ? [...f[1].matchAll(/"([^"]{6,200})"/g)].map(x => x[1]) : [];
    if (!Object.keys(o).length) throw e; return o;
  }
}
function afterReply(target) {
  if (!cur || !target?.text || target.text.startsWith('⚠️')) return;
  if (isAdventure()) { pendingState = rpgAfter(target).then(() => compressMemory()).catch(() => {}); return pendingState; }   // RPG: engine tags only, no extra AI call
  const chat = ensureState(), ch = charOf(target) || cur, st = relState(ch.file);
  chat.lastSeen = Date.now(); chat.awayGap = 0;
  if (/^\[selfie\]$/im.test(target.text)) { target.text = target.text.replace(/^\[selfie\]$/gim, '').trim(); setTimeout(() => autoSelfie(target, ch, true), 300); }
  if (chat.director && !chat.director.keep) chat.director = null;
  const iu = msgs.lastIndexOf(target), userMsg = [...msgs.slice(0, iu)].reverse().find(m => m.role === 'user');
  const file = cur.file, chatId = curChat;
  pendingState = (async () => {
    try {
      const j = await jsonLLM('Rate a roleplay turn. Output one compact JSON object only.',
        `${ch.name}: ${(ch.data.personality || ch.data.description || '').replace(/\s+/g, ' ').slice(0, 400)}\nNow: affection ${st.affection}, trust ${st.trust}, mood ${st.mood}, place ${chat.location || '?'}\n` +
        `${S.user}: ${(userMsg?.text || '-').slice(0, 700)}\n${ch.name}: ${target.text.slice(0, 1000)}\n` +
        `How does SHE feel about his last message, by HER personality? Small talk 0, nice +1..+3, great +4..+6, rude/arrogant/pushy -4..-10, unwanted touch or sex -6..-12.\n` +
        `{"affection":n,"trust":n,"mood":"${MOODS.join('|')}","reason":"<=8 words","place":"2-5 words","facts":["<=2 new lasting facts (names, promises, plans, likes)"],` + lifeJsonAsk(ch) + `,"selfie":true only if she would send/show a picture right now}`, 280, 0.3);
      if (file !== cur?.file || chatId !== curChat) return;   // user switched chat meanwhile
      const d = DIFF[st.difficulty] || DIFF.normal;
      const sc = (v) => { v = Math.max(-15, Math.min(8, +v || 0)); return v > 0 ? v * d.gain : v * d.loss; };
      const da = sc(j.affection), dt = sc(j.trust);
      st.affection = clamp(st.affection + da); st.trust = clamp(st.trust + dt);
      if (MOODS.includes(String(j.mood).toLowerCase())) st.mood = String(j.mood).toLowerCase();
      const oldPlace = placeKey(chat.location);
      if (j.place && String(j.place).length < 60) chat.location = String(j.place);
      target.mood = st.mood; lifeAfter(j, ch, target);
      if (placeKey(chat.location) !== oldPlace) placeChanged();
      if (j.selfie === true || j.selfie === 'true') setTimeout(() => autoSelfie(target, ch), 300);
      const newFacts = [];
      for (const f of (Array.isArray(j.facts) ? j.facts : []).slice(0, 2)) {
        const t = String(f || '').trim(); if (t.length > 5 && t.length < 200 && !chat.memory.facts.some(x => x.toLowerCase() === t.toLowerCase())) { chat.memory.facts.push(t); newFacts.push(t); }
      }
      chat.memory.facts = chat.memory.facts.slice(-150);
      st.lastChange = { a: Math.round(da), t: Math.round(dt), reason: String(j.reason || '').slice(0, 60), at: Date.now() };
      target.rel = st.lastChange;
      if (typeof shareMemory === 'function') shareMemory(ch, { facts: newFacts, rel: { a: st.affection, t: st.trust, mood: st.mood, d: st.difficulty } });
      renderRel(true); saveChat();
    } catch (e) { /* the chat still works without the update */ }
    try { await compressMemory(); } catch (e) {}
  })();
  return pendingState;
}

// ---------- long-term memory: summarize what fell out of the window ----------
function historyStart(limitChars) {
  let n = 0;
  for (let i = msgs.length - 1; i >= 0; i--) { n += (msgs[i].text || '').length; if (n > limitChars) return i + 1; }
  return 0;
}
let compressing = false;
async function compressMemory(force = false) {
  const st = ensureState(); if (compressing) return;
  const start = historyStart(Math.min(+S.ctx, ((window.MODEL_CTX || 16384) - 2500) * 3.2) * 0.85);   // summarize a bit before it actually falls out
  if (start - st.memory.upto < (force ? 1 : 6)) return;
  compressing = true; renderRel();
  try {
    while (st.memory.upto < start) {
      let end = st.memory.upto, chars = 0;
      while (end < start && chars < 9000) { chars += (msgs[end].text || '').length; end++; }
      const part = msgs.slice(st.memory.upto, end).map(m => `${nameOf(m)}: ${(m.text || '').replace(/\s+/g, ' ')}`).join('\n');
      const t = await llmOnce('You keep the memory of a long roleplay. Write in past tense, third person, plain prose.',
        `Characters: ${members().map(c => c.name).join(', ')} and ${S.user}.\n\nSummary so far:\n${st.memory.summary || '(nothing yet)'}\n\nNext part of the chat:\n${part}\n\n` +
        `Write the updated summary of the whole story so far (max 250 words). Keep: key events in order, how their relationship developed, promises, conflicts, secrets, names, places, ` +
        `and anything ${members().map(c => c.name).join(' or ')} would remember or resent. Drop small talk. Output only the summary.`, 450);
      if (!t || t.length < 40) break;
      st.memory.summary = t.trim(); st.memory.upto = end; saveChat();
      if (typeof maybeChapter === 'function') await maybeChapter(st);
      if (!isGroup() && typeof shareMemory === 'function') shareMemory(cur, { summary: st.memory.summary, chatId: curChat });
    }
  } finally { compressing = false; renderRel(); }
}

// ---------- relationship chip + sheet ----------
function renderRel(pulse = false) {
  const el = $('#relChip'); if (!el || !cur) return;
  el.hidden = isAdventure(); if (el.hidden) return;
  if (isGroup()) {
    el.innerHTML = members().map(c => { const r = relState(c.file), lc = r.lastChange, fresh = lc && Date.now() - lc.at < 20000 && lc.a;
      return `<span class="gm">${c.avatar ? `<img src="${c.avatar}">` : ''}<span class="heart">❤</span><b>${r.affection}</b>${fresh ? `<span class="delta ${lc.a >= 0 ? 'up' : 'down'}">${lc.a >= 0 ? '+' : ''}${lc.a}</span>` : ''}</span>`; }).join('') + (compressing ? '<span class="spin sm"></span>' : '');
    el.title = members().map(c => `${c.name}: ${stageOf(relState(c.file).affection)[1]}, ${typeof moodShown === 'function' ? moodShown(c, relState(c.file).mood) : relState(c.file).mood}`).join(' · ');
    if (pulse) { el.classList.remove('pulse'); void el.offsetWidth; el.classList.add('pulse'); }
    return;
  }
  const st = ensureState(), [, stage] = stageOf(st.affection), lc = st.lastChange;
  const fresh = lc && Date.now() - lc.at < 20000 && (lc.a || lc.t);
  el.innerHTML = `<span class="heart" style="--p:${st.affection}%">❤</span><b>${st.affection}</b><span class="stg">${stage}</span>${fresh ? `<span class="delta ${lc.a >= 0 ? 'up' : 'down'}">${lc.a >= 0 ? '+' : ''}${lc.a}</span>` : ''}${compressing ? '<span class="spin sm"></span>' : ''}`;
  el.title = `${DIFF[st.difficulty].name} · mood: ${typeof moodShown === 'function' ? moodShown(cur, st.mood) : st.mood}${lc?.reason ? ' · ' + lc.reason : ''}`;
  if (pulse && fresh) { el.classList.remove('pulse'); void el.offsetWidth; el.classList.add('pulse'); }
}
function openRelSheet(file) {
  const ms = members(), me = ms.find(c => c.file === file) || (isGroup() ? who() : cur);
  const chat = ensureState(), st = relState(me.file), [, stage, behave] = stageOf(st.affection), d = DIFF[st.difficulty];
  sheet(`${isGroup() ? `<div class="chips">${ms.map(c => `<button class="chip ${c.file === me.file ? 'on' : ''}" data-rm="${esc(c.file)}">${esc(c.name)}</button>`).join('')}</div>` : ''}<h3>❤ ${esc(me.name)} &amp; you</h3>
    <div class="relbars">
      <label>Affection <b>${st.affection}</b> · ${stage}<div class="pbar big"><i style="width:${st.affection}%"></i></div></label>
      <label>Trust <b>${st.trust}</b><div class="pbar big trust"><i style="width:${st.trust}%"></i></div></label>
      <p class="hint">Mood: <b>${esc(typeof moodShown === 'function' ? moodShown(me, st.mood) : st.mood)}</b>${st.location ? ` · Place: <b>${esc(st.location)}</b>` : ''}${st.lastChange?.reason ? ` · Last: ${st.lastChange.a >= 0 ? '+' : ''}${st.lastChange.a} (${esc(st.lastChange.reason)})` : ''}</p>
      <p class="hint">Right now she is ${esc(fill(behave))}. Intimacy unlocks around ${d.intimacy} affection.</p>
    </div>
    <details class="adv"><summary>🏆 Milestones</summary>${timelineHtml(me.file)}</details>
    <label class="glabel">Difficulty for ${esc(me.name)}<select id="relDiff">${Object.entries(DIFF).map(([k, v]) => `<option value="${k}" ${k === st.difficulty ? 'selected' : ''}>${v.name}: ${v.desc}</option>`).join('')}</select></label>
    <button class="ghost sm" id="relMem" style="margin:6px 0">🧠 Full memory (chapters, pinned facts)</button>
    <label class="glabel">Story so far <small>(her long-term memory, edit freely)</small><textarea id="relSum" rows="5" placeholder="Fills in automatically as the chat gets long.">${esc(chat.memory.summary)}</textarea></label>
    <label class="glabel">Facts she remembers <small>(one per line)</small><textarea id="relFacts" rows="4" placeholder="Names, promises, preferences… added automatically.">${esc(chat.memory.facts.join('\n'))}</textarea></label>
    <div class="row wrap">
      <button class="ghost sm" id="relSumNow">🧠 Summarize older messages now</button>
      <button class="ghost sm" id="relReset" title="Back to the starting values of this difficulty">↺ Reset relationship</button>
    </div>
    <div class="row end"><button class="primary" id="relSave">Save</button></div>`);
  document.querySelectorAll('[data-rm]').forEach(b => b.onclick = () => openRelSheet(b.dataset.rm));
  $('#relSave').onclick = () => {
    const nd = $('#relDiff').value;
    if (nd !== st.difficulty) { st.difficulty = nd; S.charDiff = { ...(S.charDiff || {}), [me.file]: nd }; saveSettings(); }
    chat.memory.summary = $('#relSum').value.trim();
    chat.memory.facts = $('#relFacts').value.split('\n').map(x => x.trim()).filter(Boolean).slice(0, 150);
    saveChat(); renderRel(); closeSheet();
  };
  $('#relReset').onclick = () => { const b = $('#relReset'); if (b.dataset.armed !== '1') { b.dataset.armed = '1'; b.textContent = 'Reset? Tap again'; return; }
    const v = DIFF[$('#relDiff').value].start; Object.assign(st, { difficulty: $('#relDiff').value, affection: v, trust: v, mood: 'neutral', lastChange: null }); saveChat(); renderRel(); closeSheet(); toast('Relationship reset'); };
  $('#relSumNow').onclick = async () => { const b = $('#relSumNow'); b.disabled = true; b.textContent = 'Summarizing…';
    try { await compressMemory(true); $('#relSum').value = chat.memory.summary; b.textContent = chat.memory.summary ? '✓ Updated' : 'Chat is still short: nothing to summarize'; } catch (e) { b.textContent = '⚠️ ' + e.message; } };
}

// ---------- director ----------
const DIRECTOR_IDEAS = ['She gets a call from someone and gets jealous / suspicious', 'Time skip to that evening', 'It suddenly starts pouring rain', 'Someone from her past shows up',
  'She is in a bad mood today for her own reasons', 'She challenges him to a game with a bet', 'She has a secret she is hiding', 'Make the scene more romantic', 'Raise the tension: an argument starts', 'She teases him mercilessly'];
function openDirector() {
  const st = ensureState(), dn = st.director;
  sheet(`<h3>🎬 Scene director</h3><p class="hint">Steer the story without saying it in the chat. ${esc(isGroup() ? 'They' : cur.name)} won't know it came from you.</p>
    <p class="hint" style="margin:6px 0 0">Special scenes (unlock with affection)</p>${scenesHtml()}
    <div class="chips">${DIRECTOR_IDEAS.map((t, i) => `<button class="chip" data-di="${i}">${esc(t)}</button>`).join('')}</div>
    <label class="glabel">Your direction<textarea id="dirText" rows="3" placeholder="e.g. She is secretly nervous about her exam tomorrow">${esc(dn?.text || '')}</textarea></label>
    <label class="switch"><input type="checkbox" id="dirKeep" ${dn?.keep ? 'checked' : ''}><span></span> Keep it for every reply until I clear it <small class="hint">(off = next reply only)</small></label>
    <div class="row end"><button class="ghost" id="dirClear">Clear</button><button class="primary" id="dirOk">Set direction</button></div>`);
  document.querySelectorAll('[data-di]').forEach(b => b.onclick = () => { $('#dirText').value = DIRECTOR_IDEAS[+b.dataset.di]; });
  document.querySelectorAll('[data-scene]').forEach(b => b.onclick = () => { $('#dirText').value = SPECIAL_SCENES[+b.dataset.scene][1] + '. Set it up naturally in this reply.'; });
  $('#dirClear').onclick = () => { st.director = null; saveChat(); renderDirector(); closeSheet(); };
  $('#dirOk').onclick = () => { const t = $('#dirText').value.trim(); st.director = t ? { text: t, keep: $('#dirKeep').checked } : null; saveChat(); renderDirector(); closeSheet(); };
}
function renderDirector() { const b = $('#btnDirect'); if (!b) return; const dn = chatState?.director; b.classList.toggle('on', !!dn?.text); b.title = dn?.text ? 'Direction: ' + dn.text : 'Steer the scene'; }

// ---------- reply ideas ----------
// ---------- 💡 Ideas: what you could say or do next, fitted to the chat mode and to what is going on ----------
// one: her mood, closeness, where you are · group: one idea for each girl + one for everyone · story: the scene, your goal, your bag, the danger
const IDEA_STEER = { one: ['more romantic', 'funny', 'deeper talk', 'make a move', 'change the scene'], group: ['tease them', 'one of them alone', 'start something fun', 'calm things down'], story: ['safer', 'riskier', 'sneaky', 'talk my way through', 'push the plot'] };
const IDEAS = { steer: '', last: null };
function ideasContext(mode) {
  const recent = msgs.filter(m => !m.streaming && !m.sys).slice(-6).map(m => `${nameOf(m)}: ${fill(m.text || '').slice(0, 600)}`).join('\n');
  if (mode === 'story') {
    const P = typeof storyP === 'function' && storyActive?.() ? storyP() : null, st = P ? SS() : null, e = P ? curEp() : null, b = e?.beats?.[st.beat];
    const here = typeof knownSpeakers === 'function' ? [...new Set([...knownSpeakers().values()].filter(v => new RegExp(`\\b${v.name.split(' ').pop()}\\b`).test(recent)).map(v => v.name))].slice(0, 5) : [];
    return [`You are ${S.user}${typeof ROLE === 'function' && ROLE()?.name ? `, a ${ROLE().name}` : ''}, the player of a story.`,
      typeof rpgStateLine === 'function' ? `Your state: ${rpgStateLine()}` : '',
      e ? `Episode: "${e.title}". What would move it forward (the player does not know this; only nudge toward it, never reveal it): ${b?.step || e.cliffhanger || ''}` : '',
      here.length ? `Characters in the scene: ${here.join(', ')}` : '', `Recent story:\n${recent}`].filter(Boolean).join('\n');
  }
  if (mode === 'group') return `${S.user} is with ${members().map(c => `${c.name} (${(c.data.personality || '').slice(0, 120)}; ${typeof moodOf === 'function' ? 'mood ' + moodOf(c).m : ''})`).join('; ')}.\n\nRecent chat:\n${recent}`;
  const c = cur, st = relState(c.file), where = chatState?.location || (typeof nowActivity === 'function' ? nowActivity(c)?.place : '');
  return `${c.name}: ${(c.data.personality || '').slice(0, 450)}\nHow close you are: ${typeof stageOf === 'function' ? stageOf(st.affection ?? 40)[1] : ''} (affection ${st.affection ?? 40}/100). Her mood: ${typeof moodLine === 'function' ? moodLine(c) : st.mood}.${where ? ` Where: ${where}.` : ''}${typeof dateOn === 'function' && dateOn() ? ' You are on a date.' : ''}\n\nRecent chat:\n${recent}`;
}
async function replyIdeas(steer = IDEAS.steer) {
  const mode = typeof chatMode === 'function' ? chatMode() : isAdventure() ? 'story' : isGroup() ? 'group' : 'one';
  if (!cur || busy || !mode) return;
  IDEAS.steer = steer;
  const box = $('#ideas'); box.hidden = false; box.innerHTML = `<div class="ideahead"><b>💡 Ideas</b><span class="spin sm"></span><small>thinking${steer ? ` (${esc(steer)})` : ''}…</small></div>`;
  try {
    await pendingState;
    const kinds = mode === 'story' ? '"Act" (do something bold: fight, use a skill), "Investigate" (look, search, listen), "Talk" (to a character in the scene, by name), "Item" (use something from your bag, by name) or "Move on" (go somewhere / push the plot)'
      : mode === 'group' ? `one idea addressed to each of ${members().map(c => c.name.split(' ')[0]).join(', ')} by name (tag = her first name), plus one "Everyone" idea for the whole group`
      : '"Sweet" (warm, charming), "Bold" (teasing or a move), "Deeper" (ask about her, her life, her feelings), "Scene" (do something together / move the scene) and "Wild" (a surprise)';
    const n = mode === 'group' ? members().length + 1 : mode === 'story' ? 4 : 5;
    const j = await strictJSON(`You suggest what ${S.user} could say or do next in a ${mode === 'story' ? 'story game' : 'roleplay'}. One JSON object only. Inside JSON strings never use double quotes; write speech without quote marks.`,
      `${ideasContext(mode)}\n\nWrite ${n} different options for ${S.user}'s NEXT message, kinds: ${kinds}. Each is said or done BY ${S.user} in first person ("I", "me"), never in anyone else's voice. Max 22 words, may include a short *action*. Fit them to what is actually happening${mode === 'one' ? ' and to HER personality and mood' : ''}.${steer ? ` The player wants: ${steer}.` : ''} For each add "why": max 8 words on why it fits now.\nReturn {"ideas":[{"tag":"...","text":"...","why":"..."}]}`,
      520, 0.85, j => Array.isArray(j.ideas) && j.ideas.length >= 2);
    const bad = new RegExp(`^\\*?(${members().map(c => c.name.split(' ')[0]).join('|')})\\s*:|^${S.user}\\s*:`, 'i');
    const ideas = j.ideas.filter(x => x?.text && !bad.test(x.text)).map(x => ({ tag: String(x.tag || 'Idea').slice(0, 18), text: String(x.text).trim(), why: String(x.why || '').slice(0, 70) })).slice(0, n);
    if (!ideas.length) throw new Error('try again');
    IDEAS.last = ideas;
    const icon = (t) => ({ sweet: '💗', bold: '😏', deeper: '💬', scene: '🎬', wild: '🎲', act: '⚔', investigate: '🔍', talk: '💬', item: '🎒', 'move on': '➜', everyone: '👥' })[t.toLowerCase()] || (mode === 'group' ? '💬' : '💡');
    box.innerHTML = `<div class="ideahead"><b>💡 Ideas</b><small>tap to edit · ➤ to send</small><button class="ghost sm" data-imore title="Other ideas">↻</button><button class="ghost sm" data-ix title="Close">✕</button></div>
      <div class="idealist">${ideas.map((x, i) => `<div class="idea" data-ii="${i}"><div><b>${icon(x.tag)} ${esc(x.tag)}</b><span>${esc(x.text)}</span>${x.why ? `<small>${esc(x.why)}</small>` : ''}</div><button class="idsend" data-isend="${i}" title="Send it now">➤</button></div>`).join('')}</div>
      <div class="ideasteer">${(IDEA_STEER[mode] || []).map(t => `<button class="chip ${steer === t ? 'on' : ''}" data-isteer="${esc(t)}">${esc(t)}</button>`).join('')}<input data-isin placeholder="or say what you want…" value="${esc(IDEA_STEER[mode]?.includes(steer) ? '' : steer)}"></div>`;
    const put = (i) => { input.value = ideas[i].text; input.dispatchEvent(new Event('input')); input.focus(); };
    box.querySelectorAll('[data-ii]').forEach(b => b.onclick = (e) => { if (e.target.closest('[data-isend]')) return; put(+b.dataset.ii); box.hidden = true; });
    box.querySelectorAll('[data-isend]').forEach(b => b.onclick = () => { put(+b.dataset.isend); box.hidden = true; send(); });
    box.querySelector('[data-imore]').onclick = () => replyIdeas(steer);
    box.querySelector('[data-ix]').onclick = () => { box.hidden = true; };
    box.querySelectorAll('[data-isteer]').forEach(b => b.onclick = () => replyIdeas(steer === b.dataset.isteer ? '' : b.dataset.isteer));
    const si = box.querySelector('[data-isin]'); si.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); replyIdeas(si.value.trim()); } };
  } catch (e) { box.innerHTML = `<div class="ideahead"><b>💡 Ideas</b><small>none right now (${esc(e.message)})</small><button class="ghost sm" data-imore>↻ Try again</button><button class="ghost sm" data-ix>✕</button></div>`;
    box.querySelector('[data-imore]').onclick = () => replyIdeas(steer); box.querySelector('[data-ix]').onclick = () => { box.hidden = true; }; }
}

// ---------- chat brain (fast / smart model) ----------
const m_gb = (id, j) => j.models.find(m => m.id === id)?.gb ?? '?';
document.addEventListener('change', async (e) => { if (e.target?.id !== 'criticBrain') return;
  await fetch('/api/storybrain', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: e.target.value, role: 'critic' }) }); toast('🧐 Story critic saved'); });
document.addEventListener('change', async (e) => { if (e.target?.id !== 'storyBrain') return;
  await fetch('/api/storybrain', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: e.target.value }) }); toast('✍ Story writer brain saved'); });
document.addEventListener('change', async (e) => { if (e.target?.id !== 'picSpeed') return; const j = await fetch('/api/picquality', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ speed: e.target.checked }) }).then(r => r.json()).catch(() => null); if (j) { PICSPEED = !!j.speed; toast(PICSPEED ? '⚡ Speed LoRA on: 8-step pictures' : 'Speed LoRA off: full-step pictures'); } });
document.addEventListener('change', async (e) => { if (e.target?.id !== 'picQ') return; const j = await fetch('/api/picquality', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ q: e.target.value }) }).then(r => r.json()).catch(() => null); if (j?.q) { PICQ = j.q; toast('Picture quality: ' + j.q); } });
document.addEventListener('change', async (e) => { if (e.target?.id !== 'gpuSafe') return;
  const on = e.target.checked; toast(on ? 'GPU-safe mode on · restarting the chat AI…' : 'GPU-safe mode off · restarting the chat AI…');
  await fetch('/api/gpusafe', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ on }) }).catch(() => {}); window.GPU_SAFE = on; loadBrains(); });
async function loadBrains() {
  const box = $('#brainBox'); if (!box) return;
  const j = await fetch('/api/chatmodels').then(r => r.json()).catch(() => null); if (!j) return;
  window.MODEL_CTX = j.models.find(m => m.id === j.active)?.ctx || 16384;
  const gs = await fetch('/api/gpusafe').then(r => r.json()).catch(() => ({ on: true })); window.GPU_SAFE = gs.on;
  box.innerHTML = `<div class="stylerow ${gs.on ? 'on' : ''}"><div><b>🛡 GPU-safe mode</b><p class="hint">Recommended for AMD cards. Turns off flash attention, uses smaller GPU batches and short pauses between AI calls. Stops long jobs (like world generation) from crashing the graphics driver. Slightly more VRAM, a little slower.</p></div>
    <div class="sr"><label class="switch"><input type="checkbox" id="gpuSafe" ${gs.on ? 'checked' : ''}><span></span></label></div></div>` +
    `<div class="stylerow"><div><b>🖼 Picture quality</b><p class="hint">Auto: pictures of people get a hi-res pass (drawn, upscaled 1.5×, then lightly redrawn for sharper eyes, hair and hands; about 1.7× the time). Backgrounds stay one pass. High: everything. Fast: one pass for all.</p></div>
      <div class="sr"><select id="picQ">${['auto', 'high', 'fast'].map(q => `<option value="${q}" ${(typeof PICQ !== 'undefined' ? PICQ : 'auto') === q ? 'selected' : ''}>${{ auto: 'Auto (people hi-res)', high: 'High (everything)', fast: 'Fast (one pass)' }[q]}</option>`).join('')}</select><label class="switch" title="${addonOk('speed') ? '' : 'Install ⚡ Speed LoRA in Settings → Add-ons'}"><input type="checkbox" id="picSpeed" ${typeof PICSPEED !== 'undefined' && PICSPEED ? 'checked' : ''} ${addonOk('speed') ? '' : 'disabled'}><span></span> ⚡ Speed LoRA (8 steps)</label></div></div>` +
    `<div class="stylerow"><div><b>✍ Story writer brain</b><p class="hint">The model the Writers' Room uses while you are not chatting. A bigger one writes better stories; it switches back to your chat brain (about 20 s) when you start chatting.</p></div>
      <div class="sr"><select id="storyBrain"><option value="">Same as chat</option>${j.models.filter(m => m.installed && !m.judge).map(m => `<option value="${m.id}" ${j.storyModel === m.id ? 'selected' : ''}>${esc(m.name)} · ${esc(m.model)}</option>`).join('')}</select></div></div>` +
    `<div class="stylerow"><div><b>🧐 Story critic</b><p class="hint">Reviews every draft in the Writers' Room. A different model than the writer does not flatter its drafts (models favour their own writing). Swapping models adds time between steps.</p></div>
      <div class="sr"><select id="criticBrain"><option value="">Same as writer</option>${j.models.filter(m => m.installed).map(m => `<option value="${m.id}" ${j.criticModel === m.id ? 'selected' : ''}>${esc(m.name)} · ${esc(m.model)}</option>`).join('')}</select></div></div>` +
    '<p class="hint" style="margin:8px 0 0">Models</p>' + j.models.map(m => {
    const d = m.dl, on = j.active === m.id;
    const right = on ? '<span class="pill ok">✓ in use</span>'
      : m.installed && m.judge ? `<span class="pill ok">✓ installed</span><button class="ghost sm" data-brm="${m.id}" title="Delete this model file">🗑</button>`
      : m.installed ? `<button class="ghost sm" data-buse="${m.id}">Use this</button>${m.builtin ? '' : `<button class="ghost sm" data-brm="${m.id}" title="Delete this model file">🗑</button>`}`
      : d?.state === 'downloading' ? `<div class="pbar"><i style="width:${(d.progress * 100).toFixed(1)}%"></i></div><small>${d.gotGB} / ${m.gb} GB</small>`
      : `<button class="primary sm" data-binst="${m.id}">⬇ Install · ${m.gb} GB</button>${d?.state === 'error' ? `<small class="err">${esc(d.error || '')}</small>` : ''}`;
    return `<div class="stylerow ${on ? 'on' : ''}"><div><b>${esc(m.name)}</b> <small>${esc(m.model)}</small><p class="hint">${esc(m.desc)}</p></div><div class="sr">${right}</div></div>`;
  }).join('');
  box.querySelectorAll('[data-binst]').forEach(b => b.onclick = async () => { b.disabled = true; const r = await fetch('/api/chatmodels/install', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: b.dataset.binst }) }).then(r => r.json()); if (r.error) toast(r.error); loadBrains(); });
  box.querySelectorAll('[data-brm]').forEach(b => b.onclick = async () => { if (b.dataset.armed !== '1') { b.dataset.armed = '1'; b.textContent = `Delete ${m_gb(b.dataset.brm, j)} GB? Tap again`; return; }
    const r = await fetch('/api/chatmodels/remove', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: b.dataset.brm }) }).then(r => r.json()); toast(r.error ? '⚠️ ' + r.error : 'Deleted'); loadBrains(); });
  box.querySelectorAll('[data-buse]').forEach(b => b.onclick = async () => { b.disabled = true; b.textContent = 'Switching…'; await fetch('/api/chatmodels/use', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: b.dataset.buse }) }); toast('Chat brain switched: loading the new model…'); loadBrains(); });
  if (j.models.some(m => m.dl?.state === 'downloading')) setTimeout(loadBrains, 3000);
}
loadBrains();

// ---------- group chats ----------
function renderGroupBar() {
  const bar = $('#groupBar'); if (!bar) return;
  if (!isGroup()) { bar.hidden = true; return; }
  bar.hidden = false;
  bar.innerHTML = '<span class="hint">Let someone talk:</span>' + members().map(c => `<button class="gbtn" data-talk="${esc(c.file)}" title="${esc(c.name)} speaks next">${c.avatar ? `<img src="${c.avatar}">` : ''}${esc(c.name.split(' ')[0])}</button>`).join('');
  bar.querySelectorAll('[data-talk]').forEach(b => b.onclick = () => { if (busy) return; speaker = chars.find(c => c.file === b.dataset.talk); streamReply(); });
}
function openGroupSheet(group = null) {
  const solo = chars.filter(c => !isGroup(c));
  const sel = new Set(group ? group.data.extensions.nightdeck.group : []);
  sheet(`<h3>👥 ${group ? 'Edit group' : 'New group chat'}</h3><p class="hint">Pick 2–4 characters. Each keeps her own personality and her own feelings about you; they can also get along or clash with each other.</p>
    <div class="gpick">${solo.map(c => `<button class="gpc ${sel.has(c.file) ? 'on' : ''}" data-gp="${esc(c.file)}">${avatarHtml(c)}<b>${esc(c.name)}</b></button>`).join('')}</div>
    <label class="glabel">Scene <small>(where are you all, what is going on)</small><textarea id="gScene" rows="3" placeholder="e.g. A rainy Friday night at Rin's bar; Sakura stops by after closing her ramen stall.">${esc(group?.data.scenario || '')}</textarea></label>
    <div class="row wrap"><button class="ghost sm" id="gIdea">✨ Write a scene for me</button></div>
    <div class="row end"><button class="ghost" id="gCancel">Cancel</button><button class="primary" id="gSave">${group ? 'Save' : 'Start group chat'}</button></div>`);
  document.querySelectorAll('[data-gp]').forEach(b => b.onclick = () => { const f = b.dataset.gp; if (sel.has(f)) sel.delete(f); else if (sel.size < 4) sel.add(f); b.classList.toggle('on', sel.has(f)); });
  $('#gCancel').onclick = closeSheet;
  $('#gIdea').onclick = async () => {
    const ms = solo.filter(c => sel.has(c.file)); if (ms.length < 2) return toast('Pick at least 2 characters first');
    const b = $('#gIdea'); b.disabled = true; b.textContent = 'Writing…';
    try { $('#gScene').value = (await llmOnce('You write short, juicy setups for group roleplay scenes. All characters are adults.',
      `Characters:\n${ms.map(c => `- ${c.name}: ${(c.data.description || '').replace(/\s+/g, ' ').slice(0, 400)}`).join('\n')}\n\nWrite a 2-3 sentence scene setup where ${S.user} is together with all of them. Give it some tension or fun (rivalry, a secret, a bet, an awkward coincidence). Output only the setup.`, 160, 0.9)).trim(); }
    catch (e) { toast(e.message); }
    b.disabled = false; b.textContent = '✨ Write a scene for me';
  };
  $('#gSave').onclick = async () => {
    const ms = solo.filter(c => sel.has(c.file)); if (ms.length < 2) return toast('Pick at least 2 characters');
    const scene = $('#gScene').value.trim();
    const name = ms.map(c => c.name.split(' ')[0]).join(' & ');
    const file = group?.file || ('Group_' + ms.map(c => c.name.split(' ')[0]).join('_').replace(/[^\w]/g, '') + '.json');
    const card = { spec: 'chara_card_v2', spec_version: '2.0', data: { name, description: `Group chat with ${ms.map(c => c.name).join(', ')}.`, personality: '', scenario: scene,
      first_mes: scene ? `*${scene}*` : `*${ms.map(c => c.name).join(' and ')} are both here with you.*`, tags: ['group'], extensions: { nightdeck: { group: ms.map(c => c.file) } } } };
    await fetch('/api/characters?file=' + encodeURIComponent(file), { method: 'POST', body: JSON.stringify(card) });
    closeSheet(); await loadChars(); const g = chars.find(c => c.file === file); if (g) openChar(g);
  };
}

// ---------- wiring ----------
$('#relChip').onclick = () => cur && openRelSheet();
$('#btnDirect').onclick = () => cur && openDirector();
$('#btnIdeas').onclick = () => { const b = $('#ideas'); if (!b.hidden && IDEAS.last) { b.hidden = true; return; } replyIdeas(''); };
$('#btnGroup') && ($('#btnGroup').onclick = () => openGroupSheet());
setInterval(() => renderRel(), 5000);

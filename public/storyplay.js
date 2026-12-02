// ---------- playing a written story: the narrator follows a hidden plan, the player stays free ----------
// Narrative chain: each episode is a few small beats. The narrator only sees the current beat + a pressure level.
// The Director (riding the existing per-turn extraction call) reports whether the beat happened or the player wandered off.
// Wandering raises pressure slowly: a hint -> a character pushes -> an event brings the plot to the player. Never forces actions.
const STORYP = {};   // story id -> play data (kept out of view: spoilers)
const storyId = () => cur?.data?.extensions?.nightdeck?.rpg?.story || null;
const storyP = () => STORYP[storyId()] || null;
const storyActive = () => !!(storyId() && storyP() && !SS().finished);
function SS() { const st = ensureState(); st.story ||= { ep: 1, beat: 0, drift: 0, pressure: 0, recaps: [], endAsked: false, choiceOpen: false, finished: false }; return st.story; }
async function loadStoryPlay(id = storyId()) {
  if (!id) return null; if (STORYP[id]) return STORYP[id];
  try { STORYP[id] = await fetch(`/api/stories/${id}/play`).then(r => r.json()); } catch (e) { return null; }
  return STORYP[id];
}
const curEp = () => storyP()?.episodes?.[SS().ep - 1] || null;
const PRESSURE_TXT = ['Let the player lead; the beat can wait.', 'Drop a subtle hint toward the beat (a sound, a rumor, a detail).', 'Have a character actively push toward the beat.', 'Make an event bring the beat to the player right now (it still reacts to what he does).'];

function playBlock() {   // (was a second "storyBlock": it silently replaced the relationship block in every chat)
  if (!storyActive()) return '';
  const P = storyP(), st = SS(), e = curEp(); if (!e) return '';
  const b = (e.beats || [])[st.beat], c = P.concept || {};
  const castHere = (P.cast || []).filter(x => !x.episodes?.length || x.episodes.includes(st.ep) || (b?.who || '').includes(x.name)).slice(0, 6);
  const lastBeat = st.beat >= (e.beats || []).length;
  return [`[Story plan: "${P.title}", episode ${st.ep} of ${P.episodes.length} "${e.title}". HIDDEN from the player: never mention episodes, beats or this plan.]`,
    c.voice ? `Narration voice: ${c.voice}` : '',
    st.recaps.length ? `Story so far: ${st.recaps.slice(-3).join(' ')}` : '',
    lastBeat ? '' : `Current beat (${st.beat + 1}/${e.beats.length}): ${b.step}${b.who ? ' [' + b.who + ']' : ''}. It counts as done when: ${b.done_when || b.step}.`,
    lastBeat ? '' : `Pressure ${st.pressure}/3: ${PRESSURE_TXT[st.pressure]}`,
    (e.must_happen || []).length ? `Before this episode can end: ${e.must_happen.join('; ')}` : '',
    (e.optional || []).length ? `Side moments the player may stumble on: ${e.optional.join('; ')}` : '',
    castHere.length ? `Cast (GM-only motives): ${castHere.map(x => `${x.name} (${x.role}) wants ${x.want || '?'}; secret: ${x.secret || '-'}`).join(' | ')}` : '',
    st.choiceOpen && e.choice?.question ? `Choice moment now: put this choice in front of the player inside the scene, in-world, without listing options: ${e.choice.question}` : '',
    st.endAsked ? `This reply ENDS THE EPISODE: bring the scene to this cliffhanger and stop there: ${e.cliffhanger}` : '',
    `The player is free. Never force his actions or speak for him. If he takes the story elsewhere, follow him and let the world and characters pull back toward the plan.`].filter(Boolean).join('\n');
}
// extra fields for the per-turn extraction call (no extra AI call)
function directorAsk() {
  if (!storyActive()) return '';
  const e = curEp(), b = (e?.beats || [])[SS().beat];
  return b ? `,"beat_done":true|false (true only if this clearly happened in the narration: ${b.done_when || b.step}),"beat_quote":"copy 4-12 words from the narration that prove it, or empty","drifting":true|false (true if the player is busy with something unrelated to: ${b.step})` +
    (SS().choiceOpen ? `,"choice":-1 (index of the option the player clearly chose: ${(e.choice?.options || []).map((o, i) => i + '=' + o.label).join(', ')}; -1 if not yet)` : '') : '';
}
async function directorOnly(target) {   // the narrator tagged its reply, so the big extraction was skipped
  const e = curEp(), b = (e?.beats || [])[SS().beat]; if (!b) return {};
  const act = [...msgs.slice(0, msgs.lastIndexOf(target))].reverse().find(m => m.role === 'user' && !m.sys);
  try { return await jsonLLM('You judge story progress. One compact JSON object only.', `Player did: ${(act?.text || '').slice(0, 300)}\nNarration: ${target.text.slice(0, 1200)}\n\nReturn {${directorAsk().slice(1)}}`, 90, 0.2); } catch (er) { return {}; }
}
async function storyDirector(j, target) {
  if (!storyActive()) return;
  const st = SS(), e = curEp(); if (!e) return;
  if (st.endAsked) { await polishReply(target); return episodeEnd(); }
  if (st.choiceOpen && Number.isInteger(+j?.choice) && +j.choice >= 0) { const o = e.choice.options?.[+j.choice]; if (o) { st.choices = [...(st.choices || []), { ep: st.ep, label: o.label, consequence: o.consequence }]; st.recaps.push(`(Chose: ${o.label}.)`); if (typeof earnJade === 'function') earnJade('choice', 45, `c:${st.ep}`, 'A choice that matters'); if (typeof recordStoryMemory === 'function') recordStoryMemory(st.ep, '', [], o.label); } st.choiceOpen = false; }
  // a step only counts when the judge can quote the narration that shows it (cheap guard against wishful "true")
  const norm = (t) => String(t || '').toLowerCase().replace(/[^\p{L}\p{N} ]/gu, ' ').replace(/\s+/g, ' ').trim();
  const q = norm(j?.beat_quote), proved = q.split(' ').length >= 3 && norm(target?.text).includes(q.split(' ').slice(0, 4).join(' '));
  if ((j?.beat_done === true || j?.beat_done === 'true') && proved) {
    st.beat++; st.drift = 0; st.pressure = 0;
    if (typeof earnJade === 'function') earnJade('beat', 25, `b:${st.ep}:${st.beat}`, 'Story progress');
    const n = (e.beats || []).length;
    if (e.choice?.question && !st.choices?.some(c => c.ep === st.ep) && st.beat === Math.max(1, n - 1)) st.choiceOpen = true;
    if (st.beat >= n) st.endAsked = true;   // next reply delivers the cliffhanger
  } else if (j?.drifting === true || j?.drifting === 'true') {
    st.drift++; st.pressure = st.drift >= 6 ? 3 : st.drift >= 4 ? 2 : st.drift >= 2 ? 1 : 0;
  } else st.drift = Math.max(0, st.drift - 1), st.pressure = Math.min(st.pressure, st.drift >= 2 ? 1 : 0);
  saveChat();
}
function episodeEnd() {
  const P = storyP(), st = SS(), e = curEp();
  st.recaps.push(`Ep${st.ep}: ${e.recap || e.title}`);
  if (typeof earnJade === 'function') earnJade('episode', 240, `ep:${st.ep}`, `Episode ${st.ep} complete`);
  if (typeof recordStoryMemory === 'function') { const here = (P.cast || []).filter(x => x.episodes?.includes(st.ep) || (e.beats || []).some(b => String(b.who || '').includes(x.name))).map(x => x.name); recordStoryMemory(st.ep, e.recap || e.title, here); }
  msgs.push({ role: 'user', sys: true, card: { kind: 'end', n: st.ep, title: e.title, img: P.assets?.cards?.[st.ep] || null }, text: `(End of episode ${st.ep}: "${e.title}")` });
    st.endAsked = false; st.choiceOpen = false; st.beat = 0; st.drift = 0; st.pressure = 0;
  if (st.ep >= P.episodes.length) { st.finished = true; if (typeof earnJade === 'function') earnJade('finale', 900, 'finale', 'Season complete!'); msgs.push({ role: 'user', sys: true, card: { kind: 'finale', title: P.title, img: P.assets?.cover || null }, text: '(The season is over.)' }); saveChat(); renderMsgs(); return; }
  st.ep++; saveChat(); renderMsgs();
  setTimeout(() => nextEpisode(), 600);
}
async function nextEpisode() {
  const P = storyP(), st = SS(), e = curEp(); if (!e) return;
  episodeCard(P, st.ep, 'start');
  const m = { role: 'char', text: '', streaming: true, wait: 'Next episode…' }; msgs.push(m); renderMsgs();
  try { m.text = await polishedScene(P, st.ep, `Write the opening scene of episode ${st.ep}. Setting: ${e.opening || ''} Time: ${typeof clockStr === 'function' ? clockStr() + ', ' + period()[1] : ''}. Start the first beat happening (do not resolve it): ${e.beats?.[0]?.step || ''}`, ROLE()); }
  catch (er) { m.text = `*${e.opening || ''}*`; }
  m.streaming = false; delete m.wait; saveChat(); renderMsgs();
}
function episodeCard(P, n, kind, first = false) {
  const e = P.episodes[n - 1] || {};
  msgs[first ? 'unshift' : 'push']({ role: 'user', sys: true, card: { kind, n, title: e.title || '', img: P.assets?.cards?.[n] || P.assets?.cover || null, of: P.episodes.length, story: P.title }, text: `(Episode ${n}: "${e.title || ''}")` });
  saveChat(); renderMsgs();
}
function storyCardHtml(m) {
  const c = m.card;
  if (c.kind === 'finale') return `<div class="epcard finale">${c.img ? `<img src="${c.img}">` : ''}<div class="ept"><small>THE END</small><b>${esc(c.title)}</b><span>Season complete</span></div></div>`;
  return `<div class="epcard ${c.kind}">${c.img ? `<img src="${c.img}">` : ''}<div class="ept"><small>${c.kind === 'end' ? 'END OF EPISODE ' + c.n : (c.story ? esc(c.story) + ' · ' : '') + 'EPISODE ' + c.n + (c.of ? ' / ' + c.of : '')}</small><b>${esc(c.title)}</b>${c.kind === 'end' ? '<span>To be continued…</span>' : ''}</div></div>`;
}
// key moments get a second pass: draft, then a line editor polishes it
async function polishedScene(P, n, instruction, me) {
  const w = await getWorld(P.worldId).catch(() => null);
  const c = P.concept || {}, e = P.episodes[n - 1] || {};
  const castHere = (P.cast || []).filter(x => (e.beats?.[0]?.who || '').includes(x.name) || x.episodes?.includes(n)).slice(0, 4);
  const draft = await llmOnce(`You are the narrator of an anime-style interactive story. Second person, present tense. ${c.voice || ''} Write every line of dialogue on its own line like: Name: "words". Never decide the player's actions.`,
    `World: ${w?.name || ''}. ${(w?.lore || '').slice(0, 400)}\nStory: ${P.title}. ${c.logline || ''}\nPlayer: ${P.protagonist?.name || S.user}, ${me?.name || ''}. ${typeof roleText === 'function' ? roleText(me) : me?.concept || ''}\n` +
    `Characters here: ${castHere.map(x => `${x.name} (${x.role})`).join(', ') || '-'}\n${instruction}\nWrite 2-3 vivid paragraphs. End on a moment that invites the player to act.`, 520, 0.9);
  return polishText(draft);
}
async function polishText(text) {
  if (!text || text.length < 80) return text;
  try {
    const out = await llmOnce(`You are a line editor for an anime-style interactive story. Improve the prose: sharper verbs, concrete sensory detail, natural dialogue, varied rhythm. Remove clichés (${CLICHE.split('stock phrases')[1] || 'shivers down spines, pools of eyes'}). ` +
      `Keep every event, name and line of dialogue's meaning, keep the "Name: words" dialogue lines, keep second person present tense, keep about the same length. Output only the improved text.`, text, Math.min(900, Math.round(text.length / 2.6) + 120), 0.6);
    return out.length > text.length * 0.5 ? out.trim() : text;
  } catch (e) { return text; }
}
async function polishReply(target) { const t = await polishText(target.text); if (t && t !== target.text) { target.text = t; renderMsgs(); } }
// choice buttons under the newest narrator message
function storyChoicesHtml(i) {
  if (!storyActive() || !SS().choiceOpen) return '';
  const last = msgs.map((m, k) => [m, k]).filter(([m]) => m.role !== 'user').pop(); if (!last || last[1] !== i) return '';
  const e = curEp(); return (e?.choice?.options || []).length ? `<div class="choices">${e.choice.options.map((o, k) => `<button class="choice" data-choice="${k}">${esc(o.label)}</button>`).join('')}<small class="hint">…or write your own</small></div>` : '';
}
document.addEventListener('click', (ev) => {
  const b = ev.target.closest?.('[data-choice]'); if (!b) return;
  const o = curEp()?.choice?.options?.[+b.dataset.choice]; if (!o) return;
  const inp = $('#input'); inp.value = `*${o.label}*`; send();
});
// load the hidden plan when a story playthrough is opened
const _openChar0 = openChar;
openChar = async function (c, go) { const r = await _openChar0(c, go); if (c?.data?.extensions?.nightdeck?.rpg?.story) { await loadStoryPlay(c.data.extensions.nightdeck.rpg.story); renderMsgs(); } return r; };
// ---------- ⚔ a fight in the story: played as a team battle, the narrator gets the result ----------
const teamFightOk = () => storyActive() && typeof openBattleWith === 'function';
function storyFightHtml(i) {
  const m = msgs[i]; if (!m?.fight || m.fight.done || m.role === 'user') return '';
  return `<div class="sfight"><b>⚔ A fight breaks out: ${esc(m.fight.desc)}</b><div class="row wrap"><button class="primary sm" data-sfight="${i}">⚔ Fight it out</button><button class="ghost sm" data-sfskip="${i}">📖 Let the story decide</button></div></div>`;
}
function fightResultText(m, r) {
  const who = m.fight.desc;
  return r.won ? `⚔ Fight against ${who}: VICTORY after ${r.rounds} rounds. ${r.allies}.${r.mvp ? ' Strongest at the end: ' + r.mvp + '.' : ''} (Narrate how the fight ends and what happens right after. No new fight.)`
    : `⚔ Fight against ${who}: DEFEAT after ${r.rounds} rounds. ${r.allies}. Still standing: ${r.foesLeft.join(', ') || 'the enemy'}. (Narrate the defeat and a real consequence: wounded, captured, forced to flee or rescued at a cost. The story goes on.)`;
}
document.addEventListener('click', async (ev) => {
  const f = ev.target.closest?.('[data-sfight]'), sk = ev.target.closest?.('[data-sfskip]'); if (!f && !sk) return;
  const i = +(f || sk).dataset[f ? 'sfight' : 'sfskip'], m = msgs[i]; if (!m?.fight || m.fight.done) return;
  if (sk) { m.fight.done = { skipped: true }; systemLine(`⚔ The fight against ${m.fight.desc} plays out in the story. (Narrate the whole fight and decide the outcome fairly from who is stronger.)`); saveChat(); renderMsgs(); return narrateShort(); }
  const scope = 'story:' + storyId();
  const d = await fetch('/api/battle/story', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ scope, desc: m.fight.desc, ep: SS().ep }) }).then(r => r.json()).catch(e => ({ error: e.message }));
  if (d.error) return toast('⚠️ ' + d.error);
  openBattleWith(scope, 0, d, { done: async (r) => { m.fight.done = r; systemLine(fightResultText(m, r)); saveChat(); renderMsgs(); await narrateShort(); } });
});

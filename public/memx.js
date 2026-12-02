// ---------- 🧠 her memories: every moment worth keeping is its own entry; before each reply code finds the few that fit ----------
// 1) Saving: the scene check that already runs after each reply also writes one sentence she would remember (in her words),
//    with how important it is; dates, gifts, kisses and keepsakes are saved by code.
// 2) Recall: before she answers (chat or texts), code scores her memories against what you just said (shared words,
//    importance, how recent) and puts only the best 3-5 in front of the model. Old moments come back when they matter.
const MEMX = { doc: null, saving: 0 };
async function memxLoad() { if (!MEMX.doc) MEMX.doc = await fetch('/api/kv/memx').then(r => r.json()).catch(() => ({})); return MEMX.doc; }
function memxSave() { clearTimeout(MEMX.saving); MEMX.saving = setTimeout(() => fetch('/api/kv/memx', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ doc: MEMX.doc }) }), 1000); }
memxLoad();
const STOP = new Set('the a an and or but if then so to of in on at by for with from as is are was were be been being am i you he she it we they me him her us them my your his its our their this that these those there here what which who whom whose when where why how all any both each few more most other some such no nor not only own same than too very can will just do does did done have has had having would could should might must shall may also into over under again further once about above below up down out off said says say tell told like really yeah okay ok well get got go going know think want just one two'.split(' '));
const stem = (w) => w.replace(/(ings?|ed|es|s|ly)$/, '').replace(/(.)\1$/, '$1');
const kwOf = (t) => [...new Set(String(t || '').toLowerCase().replace(/[^a-z0-9' ]+/g, ' ').split(/\s+/).filter(w => w.length > 2 && !STOP.has(w)).map(stem).filter(w => w.length > 2))];
const memOf = (file) => ((MEMX.doc ||= {})[file] ||= []);
function remember(c, text, imp = 3, src = 'chat') {
  text = String(text || '').replace(/\s+/g, ' ').trim(); if (!c?.file || text.length < 8 || /^(none|n\/a|nothing)/i.test(text)) return;
  const list = memOf(c.file), kw = kwOf(text);
  if (list.slice(-30).some(e => e.text.toLowerCase() === text.toLowerCase() || (kw.length && e.kw.filter(k => kw.includes(k)).length >= Math.max(3, kw.length * 0.8)))) return;   // already remembered
  list.push({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 5), t: Date.now(), text: text.slice(0, 220), imp: Math.max(1, Math.min(5, +imp || 3)), mood: typeof moodOf === 'function' ? moodOf(c).m : '', kw, src, n: 0 });
  if (list.length > 400) { list.sort((a, b) => (b.imp * 2 + b.n) - (a.imp * 2 + a.n) || b.t - a.t); list.length = 360; list.sort((a, b) => a.t - b.t); }   // keep the important ones
  memxSave();
}
// score her memories against what was just said
function recall(c, query, k = 4, skipNewerThan = 0) {
  const list = MEMX.doc?.[c?.file] || []; if (!list.length) return [];
  const q = new Set(kwOf(query)), now = Date.now();
  return list.filter(e => now - e.t > skipNewerThan).map(e => {
    const hit = e.kw.filter(w => q.has(w)).length, days = (now - e.t) / 864e5;
    return { e, hit, sc: hit * 3 + e.imp * 0.6 + Math.exp(-days / 30) * 1.5 - e.n * 0.05 };
  }).filter(x => x.hit || (x.e.imp >= 5 && Math.random() < 0.2)).sort((a, b) => b.sc - a.sc).slice(0, k).map(x => x.e);
}
const memAgo = (t) => { const d = (Date.now() - t) / 864e5; return d < 1 ? 'earlier today' : d < 2 ? 'yesterday' : d < 14 ? `${Math.round(d)} days ago` : d < 60 ? `${Math.round(d / 7)} weeks ago` : `${Math.round(d / 30)} months ago`; };
function memBlock(c, query, skipNewerThan) {
  const got = recall(c, query, 4, skipNewerThan); if (!got.length) return '';
  got.forEach(e => { e.n++; }); memxSave();
  return `\n\n[Things you remember that fit this moment: bring them up only if it feels natural]\n${got.map(e => `- (${memAgo(e.t)}) ${e.text}`).join('\n')}`;
}

// ----- 1) saving: the scene check writes the moment in her words -----
const _lifeJsonAskX = lifeJsonAsk;
lifeJsonAsk = function (ch) { return _lifeJsonAskX(ch) + `,"moment":"ONE sentence in ${ch?.name || 'her'}'s own first person about something from THIS exchange worth remembering for weeks (what he told her about himself, a promise, a first, a fight, a feeling), else empty","importance":"1-5 (5 = life-changing)"`; };
const _lifeAfterX = lifeAfter;
lifeAfter = function (j, ch, target) { _lifeAfterX(j, ch, target); try { if (j?.moment) remember(ch, j.moment, j.importance, 'chat'); } catch (e) {} };
// events counted by code are memories too
const _relBumpX = relBump;
relBump = function (file, key, n = 1, note) {
  _relBumpX(file, key, n, note); const c = chars.find(x => x.file === file); if (!c || !note) return;
  const imp = { dates: 4, kisses: 4, intimate: 5, keepsakes: 4, giftsLoved: 3, gifts: 2, datesDeclined: 2, perksOpened: 0 }[key]; if (!imp) return;
  remember(c, `${note} (with ${S.user})`, imp, 'event');
};

// ----- 2) recall: before she answers -----
const _systemPromptX = systemPrompt;
systemPrompt = function () {
  const p = _systemPromptX();
  try {
    if (!cur || isGroup() || (typeof isAdventure === 'function' && isAdventure())) return p;
    const lastMe = [...msgs].reverse().find(m => m.role === 'user')?.text || '', lastHer = [...msgs].reverse().find(m => m.role === 'char')?.text || '';
    return p + memBlock(cur, `${lastMe} ${lastMe} ${lastHer}`, 2 * 36e5);   // what is already in this chat is skipped
  } catch (e) { return p; }
};
const _textSystemX = textSystem;
textSystem = function (c, dev) {
  const p = _textSystemX(c, dev);
  try { const t = (PHONE.cache[c.file] || []).slice(-4).map(m => m.text || '').join(' '); return p + memBlock(c, t, 30 * 60e3); } catch (e) { return p; }
};

// ----- see and manage what she remembers (in "Our story") -----
const _openOurStoryX = openOurStory;
openOurStory = async function (c) {
  await memxLoad(); await _openOurStoryX(c);
  const list = (MEMX.doc?.[c.file] || []).slice().reverse(), host = document.querySelector('#sheet .sbody'); if (!host) return;
  const box = document.createElement('div'); box.className = 'memx';
  const draw = () => { box.innerHTML = `<h4 class="hubsub">🧠 What she remembers <small class="hint">${list.length}</small></h4>${list.length ? `<div class="rhist">${list.slice(0, 40).map(e => `<div data-mx="${e.id}"><small>${new Date(e.t).toLocaleDateString([], { month: 'short', day: 'numeric' })} ${'★'.repeat(e.imp)}</small>${esc(e.text)}<button class="ghost sm" data-mxd="${e.id}" title="Make her forget this">✕</button></div>`).join('')}</div>` : '<p class="hint">Nothing yet: moments worth remembering are saved as you talk.</p>'}`;
    box.querySelectorAll('[data-mxd]').forEach(b => b.onclick = () => { const all = memOf(c.file), i = all.findIndex(e => e.id === b.dataset.mxd); if (i >= 0) all.splice(i, 1); const j = list.findIndex(e => e.id === b.dataset.mxd); if (j >= 0) list.splice(j, 1); memxSave(); draw(); }); };
  draw(); host.appendChild(box);
};

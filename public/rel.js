// ---------- 💗 Our story: relationship stats per girl (dates, intimacy, gifts, texts…) ----------
const REL = { doc: null, saving: null };
async function relLoad() { if (!REL.doc) REL.doc = await fetch('/api/kv/rel').then(r => r.json()).catch(() => ({})); return REL.doc; }
function relSave() { clearTimeout(REL.saving); REL.saving = setTimeout(() => fetch('/api/kv/rel', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ doc: REL.doc }) }), 800); }
function relOf(file) {
  const d = REL.doc || (REL.doc = {}); const s = d[file] ||= { met: Date.now(), dates: 0, datesDeclined: 0, kisses: 0, intimate: 0, gifts: 0, giftsLoved: 0, texts: 0, photos: 0, photosSeen: 0, keepsakes: 0, lastDate: 0, history: [] };
  return s;
}
// count something and keep a short history line
function relBump(file, key, n = 1, note) {
  if (!file) return; const s = relOf(file); s[key] = (s[key] || 0) + n;
  if (note) { s.history.unshift({ t: Date.now(), text: note }); s.history = s.history.slice(0, 40); }
  relSave();
}
relLoad();
// intimacy from the scene: ask for it in the after-reply check and count it
const _lifeJsonAskR = lifeJsonAsk;
lifeJsonAsk = function (ch) { return _lifeJsonAskR(ch) + `,"intimacy":"none|kiss|intimate: what physically happened between them in THIS reply only"`; };
const _lifeAfterR = lifeAfter;
lifeAfter = function (j, ch, target) {
  _lifeAfterR(j, ch, target);
  try { const v = String(j?.intimacy || '').toLowerCase(); if (v === 'kiss') relBump(ch.file, 'kisses', 1, 'Kissed'); else if (v === 'intimate') relBump(ch.file, 'intimate', 1, 'Spent an intimate moment together'); } catch (e) {}
};
// will she say yes to a date? affection + trust + her mood + her personality + how recent the last date was + what she is doing
function dateOdds(c, ticket = false) {
  const st = chatState || {}, s = relOf(c.file), why = [];
  let score = (st.affection ?? 40) * 0.75 + (st.trust ?? 40) * 0.25;
  const mood = String(st.mood || '').toLowerCase();
  if (/happy|playful|flirty|excited|affection|loving|warm/.test(mood)) { score += 10; why.push('she is in a good mood'); }
  else if (/angry|annoyed|upset|sad|hurt|jealous|cold/.test(mood)) { score -= 18; why.push(`she is ${mood}`); }
  const p = `${c.data?.personality || ''} ${c.data?.description || ''}`.toLowerCase();
  if (/\b(shy|reserved|timid|introvert|guarded|aloof|cold|proud|tsundere)\b/.test(p)) { score -= 8; why.push('she is guarded by nature'); }
  if (/\b(flirt|bold|playful|outgoing|romantic|teas|confident|forward)\b/.test(p)) { score += 8; why.push('she likes a bold invitation'); }
  const since = Date.now() - (s.lastDate || 0);
  if (s.lastDate && since < 18 * 36e5) { score -= 20; why.push('you just went out'); } else if (s.lastDate && since < 3 * 864e5) score -= 5;
  if (s.dates >= 3) score += 6;
  const act = typeof nowActivity === 'function' ? nowActivity(c) : null;
  if (act && /work|shift|class|training|duty|study|meeting/.test(String(act.doing).toLowerCase())) { score -= 8; why.push(`she is busy (${act.doing})`); }
  if (ticket) { score += 25; why.push('you brought a real invitation'); }
  const roll = score + (Math.random() * 20 - 10);
  return { yes: roll >= 42, score: Math.round(score), why };
}
// "Our story" sheet
async function openOurStory(c) {
  await relLoad(); const s = relOf(c.file), st = (cur?.file === c.file ? chatState : null) || {};
  const moodTxt = typeof moodOf === 'function' ? (() => { const x = moodOf(c); return moodShown(c, `${MOOD_ICON?.[x.m] || ''} ${x.m}${x.why ? ' (' + x.why + ')' : ''}`); })() : st.mood;
  const aff = st.affection ?? META?.[c.file]?.mem?.rel?.a, stage = aff != null && typeof stageOf === 'function' ? stageOf(aff) : null;
  const days = Math.max(1, Math.round((Date.now() - (s.met || Date.now())) / 864e5));
  const tile = (n, label) => `<div class="rstat"><b>${n}</b><small>${label}</small></div>`;
  sheet(`<h3>${avatarHtml(c)} You & ${esc(c.name)}</h3>
    ${stage ? `<div class="rstage"><b>${esc(stage[1])}</b><div class="cbar"><i style="width:${aff}%"></i></div><small>Affection ${aff}/100${st.trust != null ? ` · trust ${st.trust}/100` : ''}${moodTxt ? ` · mood: ${esc(moodTxt)}` : ''}</small></div>` : ''}
    <div class="rgrid">${tile(days, days === 1 ? 'day known' : 'days known')}${tile(s.dates, 'dates')}${tile(s.kisses, 'kisses')}${tile(s.intimate, 'intimate nights')}${tile(s.gifts, `gifts (${s.giftsLoved} loved)`)}${tile(s.texts, 'texts sent')}${tile(`${s.photosSeen}/${s.photos}`, 'photos opened')}${tile(s.keepsakes, 'keepsakes')}</div>
    ${s.datesDeclined ? `<p class="hint">She turned down ${s.datesDeclined} invitation${s.datesDeclined > 1 ? 's' : ''}.</p>` : ''}
    <h4 class="hubsub">Moments</h4>${s.history.length ? `<div class="rhist">${s.history.slice(0, 15).map(h => `<div><small>${new Date(h.t).toLocaleDateString([], { month: 'short', day: 'numeric' })}</small>${esc(h.text)}</div>`).join('')}</div>` : '<p class="hint">Nothing yet.</p>'}`);
}
const _cardMenuR = cardMenu;
cardMenu = function (c) {
  _cardMenuR(c); if (cardKind(c) !== 'character') return;
  const list = document.querySelector('.pwrlist'); if (!list) return;
  const b = document.createElement('button'); b.className = 'pwr'; b.innerHTML = '<b>💗 Our story</b><small>Dates, kisses, gifts, texts: everything you two have shared</small>';
  b.onclick = () => openOurStory(c); list.insertBefore(b, list.children[1] || null);
};
(function () {   // ➕ menu entry in chats
  const dir = document.getElementById('btnDirect'); if (!dir || document.getElementById('btnOurStory')) return;
  const b = document.createElement('button'); b.id = 'btnOurStory'; b.textContent = '💗 Our story';
  b.onclick = () => { $('#moreMenu') && ($('#moreMenu').hidden = true); if (cur && !isGroup()) openOurStory(who()); }; dir.before(b);
})();

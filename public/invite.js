// ---------- 💌 Invitations in texts + 💞 Short Dates (a short scene you play when an invitation is accepted) ----------
// She can invite you ([invite: place | when | plan]) when the conversation calls for it; you can invite her with the 💌 button,
// or just ask in your own words: she answers in character and accepts ([accept: …]) or declines ([decline]).
// An accepted invitation gets a "Start the date" button: the date is planned and played in the Short Dates tab.
const DT = { doc: null, cur: null, busy: false };
const INV_SAFE = (s) => String(s || '').replace(/["“”]/g, "'").trim();
async function dtLoad() { if (DT.doc) return DT.doc; DT.doc = await fetch('/api/kv/dates').then(r => r.json()).catch(() => ({})); DT.doc.list ||= []; return DT.doc; }
async function dtSave() { await fetch('/api/kv/dates', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ doc: DT.doc }) }).catch(() => {}); }
const dtOf = (id) => (DT.doc?.list || []).find(d => d.id === id);
function mkInvite(body, by, status) {
  const [place, when, plan] = String(body || '').split('|').map(x => INV_SAFE(x));
  return { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 5), place: (place || 'somewhere nice').slice(0, 80), when: (when || 'soon').slice(0, 40), plan: (plan || '').slice(0, 160), by, status };
}

// ----- what she knows about invitations -----
const _textSystemInv = textSystem;
textSystem = function (c, dev) {
  const p = _textSystemInv(c, dev), th = PHONE.cache[c.file] || [];
  const lastInv = th.filter(m => m.invite).slice(-1)[0], open = th.some(m => m.invite && ['open', 'pending'].includes(m.invite.status));
  const herMayInvite = !open && (!lastInv || Date.now() - lastInv.t > 6 * 36e5), pend = [...th].reverse().find(m => m.from === 'me' && m.invite?.status === 'pending');
  return p + `\n\n[Meeting up]` +
    (herMayInvite ? `\nIf it truly fits the conversation (you want to see him, a plan comes up naturally), you may invite ${S.user} to a real place in your world: put one line [invite: place | when | what you would do there] after your texts. Not often: only when it feels natural.` : '') +
    `\nIf ${S.user} invites you somewhere or suggests meeting up, decide in character (how you feel about him, your mood, your plans). If you say yes, add one line [accept: place | when | what you will do]; if you say no, add [decline]. Your texts still answer him normally.` +
    (pend ? `\n[Right now] ${S.user} has just invited you: ${pend.invite.place}, ${pend.invite.when}${pend.invite.plan ? ' (' + pend.invite.plan + ')' : ''}. Answer this invitation in your texts now, and end with [accept: …] or [decline].` : '');
};
// her answer to your invitation, when she forgot the [accept]/[decline] line: one tiny yes/no question to the AI
const _herReplyInv = herReply;
herReply = async function (c, opener = false) {
  const out = await _herReplyInv(c, opener);
  try {
    const th = PHONE.cache[c.file] || [], mine = [...th].reverse().find(m => m.from === 'me' && m.invite?.status === 'pending');
    const said = (out || []).filter(m => m.text).map(m => m.text).join(' / ');
    if (mine && said) {
      const j = await strictJSON('You read text messages and answer one question with JSON only.', `He invited her: "${mine.text}"\nShe replied: "${said}"\nDid she accept the invitation? Return {"answer":"yes"|"no"|"unclear"}`, 40, 0.1, j => /yes|no|unclear/.test(j.answer || ''), 2);
      if (j.answer === 'yes' || j.answer === 'no') { mine.invite.status = j.answer === 'yes' ? 'accepted' : 'declined'; await saveThread(c.file); if (PHONE.file === c.file) renderPhone(); }
    }
  } catch (e) {}
  return out;
};
// ----- read the invitation lines out of her texts -----
const _parseTextsInv = parseTexts;
parseTexts = function (t, c, dev) {
  const inv = [], acc = []; let dec = false;
  t = String(t || '')
    .replace(/^\s*\[(?:invite|invitation)\s*:\s*([^\]]+)\]\s*$/gim, (x, b) => { inv.push(b); return ''; })
    .replace(/^\s*\[accept(?:s|ed)?\s*(?::\s*([^\]]*))?\]\s*$/gim, (x, b) => { acc.push(b || ''); return ''; })
    .replace(/^\s*\[declin(?:e|es|ed)[^\]]*\]\s*$/gim, () => { dec = true; return ''; });
  const out = _parseTextsInv(t, c, dev), th = PHONE.cache[c.file] || [];
  const mine = [...th].reverse().find(m => m.from === 'me' && m.invite?.status === 'pending');
  if (acc.length) {
    if (mine) { mine.invite.status = 'accepted'; const [pl, wh, pn] = String(acc[0]).split('|').map(INV_SAFE); if (pl) mine.invite.place = pl.slice(0, 80); if (wh) mine.invite.when = wh.slice(0, 40); if (pn) mine.invite.plan = pn.slice(0, 160); }
    else out.push({ from: 'her', text: '', invite: mkInvite(acc[0] || 'somewhere you both like | soon |', 'me', 'accepted') });   // you asked in your own words
  } else if (dec && mine) mine.invite.status = 'declined';
  if (mine && mine.invite.status !== 'pending') setTimeout(() => saveThread(c.file), 400);   // her answer changed your invitation card
  for (const b of inv.slice(0, 1)) out.push({ from: 'her', text: '', invite: mkInvite(b, 'her', 'open') });
  return out;
};
// ----- the invitation card inside the thread -----
function inviteCard(c, m) {
  const v = m.invite, who = v.by === 'her' ? `${esc(c.name)} invited you` : `You invited ${esc(c.name)}`;
  const st = v.status === 'accepted' ? `<b class="ok">✓ ${v.by === 'her' ? 'You said yes' : 'She said yes'}</b>` : v.status === 'declined' ? `<b class="no">✗ ${v.by === 'her' ? 'You said no' : 'She said no'}</b>` : v.status === 'pending' ? '<b>Waiting for her answer…</b>' : v.status === 'done' ? '<b class="ok">💞 You went</b>' : '';
  const btns = v.status === 'open' ? `<button class="primary sm" data-iv="yes">✓ Agree</button><button class="ghost sm" data-iv="no">Not this time</button>`
    : v.status === 'accepted' ? `<button class="primary sm" data-iv="go">💞 ${v.date ? 'Open the date' : 'Start the date'}</button>` : v.status === 'done' && v.date ? `<button class="ghost sm" data-iv="go">💞 See the date</button>` : '';
  return `<div class="invcard"><small>💌 ${who}</small><b>${esc(v.place)}</b><span>${esc(v.when)}${v.plan ? ' · ' + esc(v.plan) : ''}</span>${st}<div class="invbtns">${btns}</div></div>`;
}
const _renderPhoneInv = renderPhone;
renderPhone = function (...a) {
  _renderPhoneInv.apply(this, a);
  try {
    if (PHONE.view !== 'thread' || !PHONE.file) return; const c = chars.find(x => x.file === PHONE.file); if (!c) return;
    const msgs = PHONE.cache[c.file] || [];
    msgs.forEach((m, i) => { if (!m.invite) return; const del = document.querySelector(`#phMsgs [data-pdel="${i}"]`), b = del?.parentElement; if (!b) return;
      b.classList.add('pinv'); b.insertAdjacentHTML('afterbegin', inviteCard(c, m));
      b.querySelectorAll('[data-iv]').forEach(x => x.onclick = (e) => { e.stopPropagation(); inviteAct(c, m, x.dataset.iv); }); });
    const t = document.querySelector('#phoneScr .ptype'); if (t && !t.querySelector('#phInv')) { const b = document.createElement('button'); b.id = 'phInv'; b.title = 'Invite her somewhere'; b.textContent = '💌'; b.onclick = () => inviteSheet(c); t.prepend(b); }
    const box = $('#phMsgs'); if (box) box.scrollTop = box.scrollHeight;
  } catch (e) {}
};
async function inviteAct(c, m, act) {
  if (act === 'go') return startShortDate(c, m);
  if (PHONE.busy) return;
  m.invite.status = act === 'yes' ? 'accepted' : 'declined'; await saveThread(c.file);
  const text = act === 'yes' ? pick(["I'm in 😊", "Deal. See you there", "Yes! Can't wait", "Sounds perfect, count me in"])[0] : pick(["Can't this time, sorry", "Rain check? Not today", "I'll have to pass this time"])[0];
  const me = { from: 'me', text, t: Date.now(), read: true }; (PHONE.cache[c.file] ||= []).push(me); await pApi('/t', { file: c.file, msg: me });
  PHONE.busy = true; renderPhone(); try { await herReply(c); } catch (e) {} PHONE.busy = false; renderPhone(); phoneRefresh();
  if (act === 'yes') toast(`💞 Date with ${c.name}: tap "Start the date" when you are ready`);
}
function inviteSheet(c) {
  const ideas = phoneWorld(c) ? ['a cozy café', 'the night market', 'a movie', 'the beach at sunset', 'a ramen place', 'the arcade', 'a rooftop bar'] : ['the tavern', 'the market square', 'a walk by the river', 'the old ruins', 'a quiet garden'];
  sheet(`<h3>💌 Invite ${esc(c.name)}</h3><p class="hint">She decides in character: how she feels about you, her mood and plans all count.</p>
    <label class="glabel">Where<input id="ivPlace" maxlength="80" placeholder="${esc(ideas[0])}"></label>
    <div class="chips">${ideas.map(x => `<button class="chip" data-ivp="${esc(x)}">${esc(x)}</button>`).join('')}</div>
    <label class="glabel">When<select id="ivWhen"><option>right now</option><option selected>tonight</option><option>tomorrow</option><option>this weekend</option></select></label>
    <label class="glabel">What you'd do <small>(optional)</small><input id="ivPlan" maxlength="160" placeholder="grab a drink and talk"></label>
    <div class="row end"><button class="ghost" onclick="closeSheet()">Cancel</button><button class="primary" id="ivGo">Send invitation</button></div>`);
  document.querySelectorAll('[data-ivp]').forEach(b => b.onclick = () => { $('#ivPlace').value = b.dataset.ivp; });
  $('#ivGo').onclick = async () => {
    const place = $('#ivPlace').value.trim() || ideas[0], when = $('#ivWhen').value, plan = $('#ivPlan').value.trim(); closeSheet();
    const text = `Want to go to ${place} ${when}?${plan ? ` We could ${plan.replace(/^we could\s*/i, '')}.` : ''}`;
    const m = { from: 'me', text, t: Date.now(), read: true, invite: { ...mkInvite(`${place}|${when}|${plan}`, 'me', 'pending') } };
    (PHONE.cache[c.file] ||= []).push(m); await saveThread(c.file); relBump?.(c.file, 'texts');
    PHONE.busy = true; renderPhone(); await new Promise(r => setTimeout(r, 900 + Math.random() * 1200));
    try { await herReply(c); } catch (e) { toast('⚠️ ' + e.message); }
    PHONE.busy = false; await saveThread(c.file); renderPhone(); phoneRefresh();
  };
}

// ----- 💞 Short Dates: plan, play, remember -----
async function startShortDate(c, m) {
  await dtLoad();
  if (m?.invite?.date && dtOf(m.invite.date)) { show('dates'); return openShortDate(m.invite.date); }
  const inv = m?.invite || { place: 'somewhere you both like', when: 'today', plan: '' };
  toast(`Planning your date with ${c.name}…`);
  const d = c.data || {}, a = herAff(c), stage = typeof stageOf === 'function' ? stageOf(a) : null;
  let plan;
  try {
    plan = await strictJSON('You design short, memorable date scenes for an adult anime romance game. Reply with one JSON object only. Never use double quotes inside strings.',
      `She is ${c.name}: ${String(d.description || '').slice(0, 700)}\nPersonality: ${String(d.personality || '').slice(0, 400)}\n${d.scenario ? 'Their situation: ' + String(d.scenario).slice(0, 300) + '\n' : ''}` +
      `Where they stand: ${stage ? stage[1] + ' (' + stage[2] + ')' : 'getting to know each other'}.\nThe date they agreed on by text: ${inv.place}, ${inv.when}${inv.plan ? ', ' + inv.plan : ''} (${inv.by === 'her' ? 'she invited him' : 'he invited her'}).\n` +
      `The whole date happens at that place (they meet there). Plan this ONE date: small and specific beats a grand plan. Return {"title":"3-6 words","place":"${INV_SAFE(inv.place)}: keep this place, you may add a concrete detail","vibe":"3-5 words","setup":"2 sentences, second person: you two meet AT that place and the date begins there (not at her work or home)","beats":["moment 1","moment 2 (something fun or tender)","moment 3"],"twist":"one small surprise during it","ending":"how it can end if it goes well","keepsake":{"name":"something small she could give him","note":"one line she says giving it","icon":"${(typeof DATE_ICONS !== 'undefined' ? DATE_ICONS : ['heart']).join('|')}"}}`,
      700, 0.95, j => j.title && j.place && Array.isArray(j.beats));
  } catch (e) { return toast('Could not plan the date: ' + e.message); }
  const words = String(inv.place).toLowerCase().match(/[a-z\u00c0-\uffff]{4,}/g) || [];
  if (words.length && !words.some(w => String(plan.place).toLowerCase().includes(w))) plan.place = inv.place;   // the place you agreed on is the place
  if (words.length && !words.some(w => String(plan.setup).toLowerCase().includes(w))) plan.setup = `You meet ${c.name} at ${plan.place}. ${plan.setup}`;
  const dt = { id: 'd' + Date.now().toString(36), file: c.file, name: c.name, by: inv.by || 'me', inviteAt: m?.t || null, when: inv.when, status: 'playing', created: Date.now(), plan, log: [{ role: 'narr', text: `💞 ${plan.title} · ${plan.place}\n\n${plan.setup}` }] };
  DT.doc.list.unshift(dt); await dtSave();
  if (m?.invite) { m.invite.date = dt.id; await saveThread(c.file); }
  show('dates'); openShortDate(dt.id); dateTurn(dt, null);
}
function dateSystem(c, dt) {
  const d = c.data || {}, p = dt.plan, n = dt.log.filter(x => x.role === 'her').length, a = herAff(c), stage = typeof stageOf === 'function' ? stageOf(a) : null;
  const beat = n === 0 ? `Open the date: ${p.beats[0]}` : n === 1 ? `Next moment: ${p.beats[1]}` : n === 2 ? `The surprise happens now: ${p.twist}` : n === 3 ? `Next moment: ${p.beats[2]}` :
    `Wrap the date up in THIS reply: ${p.ending}${p.keepsake?.name ? ` If it went well, she gives him ${p.keepsake.name} ("${p.keepsake.note}").` : ''} End warmly.`;
  const ex = d.mes_example ? `\n[How she talks]\n${String(d.mes_example).replace(/<START>/gi, '').trim().slice(0, 1200)}` : '';
  return [`You are ${c.name}, on a date with ${S.user}, in person. This is a short romantic scene in an adult anime roleplay; both are adults.`,
    `\n[${c.name}]\n${String(d.description || '').slice(0, 2500)}`, d.personality ? `\n[Personality]\n${String(d.personality).slice(0, 800)}` : '', ex,
    stage ? `\n[How she feels about ${S.user}] ${stage[1]}: ${stage[2]} (affection ${a}/100)` : '',
    typeof memBlock === 'function' ? memBlock(c, `${p.place} ${p.title} date`, 0) || '' : '',
    `\n[The date] "${p.title}" at ${p.place} (${dt.when || 'today'}), vibe: ${p.vibe}. ${beat}`,
    `\nWrite ${c.name}'s next part of the scene: what she does (in *italics*, third person) and what she says, 2-4 short paragraphs, vivid and compact, with the place in the details. React to what ${S.user} just did or said first. Never write ${S.user}'s words, thoughts or actions; leave room for him to answer.`]
    .filter(Boolean).join('\n').replace(/\{+\s*char\s*\}+/gi, c.name).replace(/\{+\s*user\s*\}+/gi, S.user);
}
async function dateTurn(dt, said) {
  const c = chars.find(x => x.file === dt.file); if (!c) return toast('She is no longer in your characters');
  if (DT.busy) return; DT.busy = true;
  if (said) dt.log.push({ role: 'me', text: said });
  renderDates();
  try {
    const turns = [];
    for (const x of dt.log) { if (x.role === 'pic') continue; const role = x.role === 'me' ? 'user' : 'assistant', t = x.text;
      if (turns.length && turns[turns.length - 1].role === role) turns[turns.length - 1].content += '\n\n' + t; else turns.push({ role, content: t }); }
    if (turns[0]?.role === 'assistant') turns.unshift({ role: 'user', content: `(The date begins.)` });
    if (turns[turns.length - 1].role !== 'user') turns.push({ role: 'user', content: `*${S.user} is there with her.*` });
    let raw = await llmTurns([{ role: 'system', content: dateSystem(c, dt) }, ...turns], 450, 0.9);
    raw = stripThink(raw).replace(/\[mood:[^\]]*\]/gi, '').replace(new RegExp(`\\n+${S.user}\\s*:[\\s\\S]*$`), '').trim();
    if (!raw || (typeof OOC_META !== 'undefined' && OOC_META.test(raw))) throw new Error('she lost the thread, try again');
    dt.log.push({ role: 'her', text: raw });
    if (dt.log.filter(x => x.role === 'her').length >= 5) await finishDate(dt, c, true);
    await dtSave();
  } catch (e) { toast('⚠️ ' + e.message); }
  DT.busy = false; renderDates();
}
async function finishDate(dt, c, good) {
  if (dt.status === 'done') return; dt.status = 'done'; dt.ended = Date.now();
  const n = dt.log.filter(x => x.role === 'her').length; dt.good = good && n >= 3;
  if (dt.good) {
    relBump?.(c.file, 'dates', 1, `Date: ${dt.plan.title} (${dt.plan.place})`);
    if (typeof remember === 'function') remember(c, `Went on a date with ${S.user}: ${dt.plan.title} at ${dt.plan.place}. ${dt.plan.ending || ''}`.slice(0, 220), 5, 'date');
    if (typeof relOf === 'function') { relOf(c.file).lastDate = Date.now(); relSave?.(); }
    if (dt.plan.keepsake?.name && herAff(c) >= 35 && typeof giveKeepsake === 'function') giveKeepsake(c, { kind: 'date', key: 'sd:' + dt.id, name: dt.plan.keepsake.name, desc: dt.plan.keepsake.note, icon: dt.plan.keepsake.icon });
    typeof onMilestone === 'function' && onMilestone('first_date', c);
    toast(`💞 Date over: ${dt.plan.title}`);
  }
  const th = PHONE.cache[c.file] || await threadOf(c.file), m = th.find(x => x.invite?.date === dt.id);
  if (m) { m.invite.status = 'done'; await saveThread(c.file); }
}
async function dtPicture(dt) {
  const c = chars.find(x => x.file === dt.file); if (!c) return;
  const last = [...dt.log].reverse().find(x => x.role === 'her')?.text || dt.plan.setup;
  const tags = typeof charTags === 'function' ? await charTags(c) : '';
  const o = await genDialog({ kind: 'image', ctx: 'chat', char: c, ideas: false, title: `🎨 A picture of this moment`, go: '🎨 Draw it', size: '832x1216',
    base: `solo, 1girl, ${tags}, ${dt.plan.place}, date, ${String(dt.plan.vibe || '').toLowerCase()}, looking at viewer, upper body, (clear face, well-lit face:1.1)` });
  if (!o) return; toast('Queued: the picture lands in this date and your gallery');
  const res = await runImages(o, () => {}); const ok = res.filter(Boolean);
  if (ok.length) { dt.log.push({ role: 'pic', url: ok[0].url }); addToGallery(ok, c.file); await dtSave(); renderDates(); }
  void last;
}

// ----- the tab -----
(function addDatesTab() {
  const main = document.querySelector('main'); if (!main || document.getElementById('view-dates')) return;
  const s = document.createElement('section'); s.id = 'view-dates'; s.className = 'view tabview';
  s.innerHTML = '<div class="tabhead"><h1>Short Dates</h1><p class="hint">Dates from invitations you and the girls send by text. Each is a short scene: a few moments, one surprise, and she remembers it.</p></div><div class="dtbody"></div>'; main.appendChild(s);
  const side = document.querySelector('.side nav'), bar = document.getElementById('tabbar');
  for (const [nav, mobile] of [[side, false], [bar, true]]) { if (!nav || nav.querySelector('[data-view="dates"]')) continue;
    const b = document.createElement('button'); b.dataset.view = 'dates'; b.innerHTML = mobile ? '<i>💞</i><span>Dates</span>' : '💞 Short Dates'; b.onclick = () => show('dates');
    const after = nav.querySelector('[data-view="phone"]') || nav.querySelector('[data-view="chat"]'); after ? after.after(b) : nav.appendChild(b); }
})();
const _showDT = show;
show = function (v, keep) { _showDT(v, keep); if (v === 'dates') { dtLoad().then(renderDates); } };
function openShortDate(id) { DT.cur = id; renderDates(); }
function renderDates() {
  const box = $('#view-dates .dtbody'); if (!box || !DT.doc) return;
  const dt = DT.cur && dtOf(DT.cur);
  if (!dt) {
    const list = DT.doc.list;
    box.innerHTML = `<div class="row"><button class="primary" id="dtNew">＋ New date</button></div>` + (list.length ? `<div class="dtlist">${list.map(d => { const c = chars.find(x => x.file === d.file);
      return `<button class="dtcard" data-dt="${esc(d.id)}">${c ? avatarHtml(c, 'dtav') : ''}<div><b>${esc(d.plan.title)}</b><small>${esc(d.name)} · ${esc(d.plan.place)}</small><small>${new Date(d.created).toLocaleDateString([], { month: 'short', day: 'numeric' })} · ${d.status === 'done' ? (d.good ? '💞 went well' : 'ended early') : '▶ in progress'}</small></div></button>`; }).join('')}</div>`
      : '<p class="hint">No dates yet. Invite a girl with 💌 in her phone thread, or say yes when she invites you.</p>');
    box.querySelectorAll('[data-dt]').forEach(b => b.onclick = () => openShortDate(b.dataset.dt));
    $('#dtNew').onclick = () => newDateSheet();
    return;
  }
  const c = chars.find(x => x.file === dt.file), her = dt.log.filter(x => x.role === 'her').length;
  box.innerHTML = `<div class="dthead"><button class="ghost sm" id="dtBack">‹ All dates</button><div><b>${esc(dt.plan.title)}</b><small>${esc(dt.name)} · ${esc(dt.plan.place)} · ${esc(dt.plan.vibe || '')}</small></div>
      <span class="dtprog">${dt.status === 'done' ? (dt.good ? '💞 Done' : 'Ended') : `Moment ${Math.min(5, her + (DT.busy ? 1 : 0))}/5`}</span></div>
    <div class="dtlog" id="dtLog">${dt.log.map(x => x.role === 'pic' ? `<img class="dtpic" src="${x.url}">` : `<div class="dtm ${x.role}">${x.role === 'her' && c ? avatarHtml(c, 'dtav') : ''}<div>${typeof fmt === 'function' ? fmt(x.text) : esc(x.text).replace(/\n/g, '<br>')}</div></div>`).join('')}
      ${DT.busy ? `<div class="dtm her">${c ? avatarHtml(c, 'dtav') : ''}<div class="typing"><span></span><span></span><span></span></div></div>` : ''}</div>
    ${dt.status === 'done' ? `<div class="row"><button class="ghost" id="dtPic">🎨 Picture</button><button class="ghost danger-b" id="dtDel">Delete this date</button></div>`
      : `<div class="dtin"><textarea id="dtIn" rows="2" placeholder="What you do or say… (*actions* in asterisks)" ${DT.busy ? 'disabled' : ''}></textarea><div class="col"><button class="primary" id="dtSend" ${DT.busy ? 'disabled' : ''}>➤</button></div></div>
         <div class="row"><button class="ghost sm" id="dtPic">🎨 Picture of this moment</button><button class="ghost sm" id="dtRetry" ${DT.busy || !her ? 'disabled' : ''}>↻ Retry her last part</button><button class="ghost sm" id="dtEnd">End the date</button></div>`}`;
  const log = $('#dtLog'); log.scrollTop = log.scrollHeight;
  log.querySelectorAll('img.dtpic').forEach(i => i.onclick = () => zoom(i.src, 'IMG'));
  $('#dtBack').onclick = () => { DT.cur = null; renderDates(); };
  $('#dtPic') && ($('#dtPic').onclick = () => dtPicture(dt));
  if ($('#dtDel')) $('#dtDel').onclick = async () => { const b = $('#dtDel'); if (b.dataset.armed !== '1') { b.dataset.armed = '1'; b.textContent = 'Delete for good?'; return; } DT.doc.list = DT.doc.list.filter(x => x.id !== dt.id); DT.cur = null; await dtSave(); renderDates(); };
  if ($('#dtSend')) {
    const go = () => { const t = $('#dtIn').value.trim(); if (!t || DT.busy) return; dateTurn(dt, t); };
    $('#dtSend').onclick = go; $('#dtIn').onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); go(); } }; $('#dtIn').focus();
    $('#dtRetry').onclick = () => { if (DT.busy) return; const i = dt.log.map(x => x.role).lastIndexOf('her'); if (i < 0) return; dt.log.splice(i, 1); const me = dt.log[dt.log.length - 1]?.role === 'me' ? dt.log.pop().text : null; dateTurn(dt, me); };
    $('#dtEnd').onclick = async () => { if (c) await finishDate(dt, c, true); await dtSave(); renderDates(); };
  }
}
function newDateSheet() {
  const list = contacts();
  if (!list.length) return toast('Meet someone first');
  sheet(`<h3>💞 New short date</h3><p class="hint">Skip the texting: pick who and where, and the date starts.</p>
    <label class="glabel">With<select id="ndWho">${list.map(c => `<option value="${esc(c.file)}">${esc(c.name)}</option>`).join('')}</select></label>
    <label class="glabel">Where<input id="ndPlace" maxlength="80" placeholder="a cozy café"></label>
    <label class="glabel">When<select id="ndWhen"><option>right now</option><option selected>tonight</option><option>this weekend</option></select></label>
    <div class="row end"><button class="ghost" onclick="closeSheet()">Cancel</button><button class="primary" id="ndGo">Start</button></div>`);
  $('#ndGo').onclick = () => { const c = chars.find(x => x.file === $('#ndWho').value); const place = $('#ndPlace').value.trim() || 'a cozy café', when = $('#ndWhen').value; closeSheet(); if (c) startShortDate(c, { invite: { place, when, plan: '', by: 'me' } }); };
}

// ---------- 📱 Phone: text threads with the girls, separate from being together in person ----------
const PHONE = { open: false, view: 'list', file: null, cache: {}, threads: {}, busy: false };
const pApi = (p, b) => fetch('/api/phone' + p, b ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) } : undefined).then(r => r.json());
// does her world have phones? (a fantasy kingdom or a wuxia empire does not)
const NO_PHONE = /\b(kingdom|empire|dynasty|medieval|feudal|sword|sorcer|magic|mage|witch|cultivat|sect|wuxia|xianxia|monaster|knight|castle|guild|oath|tribe|ancient|edo|heian|joseon|tang|ming|victorian|steampunk|samurai|ronin|elven|dragon|realm|fae)\b/i;
const HAS_PHONE = /\b(modern|contemporary|city|cyber|neon|sci-?fi|future|space|school|college|universit|office|idol|phone|smartphone|internet|online|stream|corporate|apartment|subway|tokyo|seoul|shanghai|bar|caf[eé]|club|hacker|android)\b/i;
function phoneWorld(c) {
  const nd = c?.data?.extensions?.nightdeck || {}, wid = nd.world || nd.rpg?.world, w = wid && typeof WCACHE !== 'undefined' ? WCACHE[wid] : null;
  if (S.phoneOK?.[c.file] != null) return S.phoneOK[c.file];
  const text = w ? `${w.genre || ''} ${w.name || ''} ${w.tagline || ''} ${w.tone || ''} ${(w.lore || '').slice(0, 600)}` : `${c.data?.scenario || ''} ${(c.data?.description || '').slice(0, 800)}`;
  if (w?.tech) return w.tech === 'phone';
  const yes = (text.match(new RegExp(HAS_PHONE, 'gi')) || []).length, no = (text.match(new RegExp(NO_PHONE, 'gi')) || []).length;
  return w ? yes > no : no <= yes || no < 2;   // your own characters: modern unless clearly not
}
function contacts() {
  return chars.filter(c => cardKind(c) === 'character' && !isGroup(c) && phoneWorld(c) &&
    (CMETA?.[c.file]?.last || PHONE.threads[c.file]?.n || (typeof JADE !== 'undefined' && JADE.unlocked?.has(c.file)) || !c.data?.extensions?.nightdeck?.world));
}
const herAff = (c) => META?.[c.file]?.mem?.rel?.a ?? (cur?.file === c.file ? chatState?.affection : null) ?? 35;
function unreadTotal() { return Object.values(PHONE.threads).reduce((a, t) => a + (t.unread || 0), 0); }
async function phoneRefresh() {
  const j = await pApi('').catch(() => null); if (j?.threads) PHONE.threads = j.threads;
  const b = $('#wbPhone'); if (b) { const n = unreadTotal(); b.querySelector('em').textContent = n || ''; b.classList.toggle('has', !!n); }
}
async function threadOf(file) { const j = await pApi('/t?file=' + encodeURIComponent(file)).catch(() => ({ msgs: [] })); PHONE.cache[file] = j.msgs || []; return PHONE.cache[file]; }
const timeLbl = (t) => { const d = new Date(t), now = new Date(); return d.toDateString() === now.toDateString() ? d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : d.toLocaleDateString([], { month: 'short', day: 'numeric' }); };

// ----- her texting voice -----
function textSystem(c) {
  const d = c.data || {}, a = herAff(c), stage = typeof stageOf === 'function' ? stageOf(a) : null;
  const act = typeof nowActivity === 'function' ? nowActivity(c) : null;
  return [
    `You are ${c.name}, texting ${S.user} on your phone. You are NOT together right now: this is a text conversation, not a roleplay scene.`,
    `Write like real texts from ${c.name}: 1-3 short messages, each on its own line, casual, her own way of typing (her emoji habits, slang, punctuation). Never *actions*, never narration, never describe what you are doing in third person. You may mention what you are up to. To send a photo of yourself write [selfie] on its own line (rarely, when it fits).`,
    `It is ${typeof nowText === 'function' ? nowText() : new Date().toString()}.${act ? ` Around now she is usually: ${act.doing} (${act.place}).` : ''}`,
    `\n[${c.name}]\n${(d.description || '').slice(0, 1200)}`, d.personality ? `\n[Personality]\n${d.personality.slice(0, 600)}` : '',
    stage ? `\n[How she feels about ${S.user}] ${stage[1]}: ${stage[2]} (affection ${a}/100)` : '',
    typeof sharedBlock === 'function' ? sharedBlock(c) || '' : '',
    `\nYou remember everything that happened between you in person too; texting can refer to it ("last night at the bar…"). Both are adults.`,
  ].filter(Boolean).join('\n').replace(/\{\{char\}\}/gi, c.name).replace(/\{\{user\}\}/gi, S.user);
}
const threadText = (msgs, c) => msgs.slice(-16).map(m => `${m.from === 'her' ? c.name : S.user}: ${m.img ? '[photo] ' : ''}${m.text}`).join('\n');
function splitTexts(t, c) {
  return String(t || '').replace(new RegExp('^' + c.name + '\\s*:\\s*', 'gim'), '').replace(/\*[^*]+\*/g, '').split(/\n+/).map(x => x.trim().replace(/^["“]|["”]$/g, '')).filter(x => x && x.length < 400).slice(0, 3);
}
async function herReply(c, opener = false) {
  const msgs = PHONE.cache[c.file] || await threadOf(c.file);
  const gap = msgs.length ? Date.now() - msgs[msgs.length - 1].t : null;
  const ask = opener
    ? `(She texts ${S.user} first${gap ? `; the last text was ${typeof gapText === 'function' ? gapText(gap) : Math.round(gap / 36e5) + ' hours'} ago` : ' for the first time; she got his number recently'}. Something fitting her day, mood and feelings for him. Recent thread:\n${threadText(msgs, c) || '(none)'}\nWrite only her texts.)`
    : `(Text thread so far:\n${threadText(msgs, c)}\n\nWrite ${c.name}'s next text(s) only.)`;
  const raw = await llmOnce(textSystem(c), ask, 140, 0.9);
  const lines = splitTexts(raw, c); if (!lines.length) return [];
  const out = []; let selfie = false;
  for (const l of lines) { if (/^\[selfie\]$/i.test(l)) { selfie = true; continue; } out.push({ from: 'her', text: l.replace(/\[selfie\]/ig, '').trim(), t: Date.now() + out.length }); }
  if (selfie) out.push({ from: 'her', text: '', img: 'pending', t: Date.now() + 9 });
  await pApi('/t', { file: c.file, msg: out.map(m => ({ ...m, read: PHONE.open && PHONE.file === c.file })) });
  (PHONE.cache[c.file] ||= []).push(...out);
  if (selfie) phoneSelfie(c).catch(() => {});
  return out;
}
async function phoneSelfie(c) {
  const styleId = preferredStyle('chat'), face = await faceRefFor(c).catch(() => null), tags = await charTags(c);
  const wf = sdxlWF(`${stylePos(styleId)}, solo, 1girl, ${tags}, selfie, holding phone, looking at viewer, smile, upper body, casual, natural light`, styleNeg(styleId), 832, 1216, styleId, { face, faceWeight: 0.5, faceEnd: 0.6 });
  const o = await jobRun(face ? 'imageface' : 'image', wf, () => {});
  const list = PHONE.cache[c.file] || []; const m = [...list].reverse().find(x => x.img === 'pending'); if (m) m.img = o[0].url;
  await pApi('/clear', { file: c.file }); await pApi('/t', { file: c.file, msg: list.map(x => ({ ...x, img: x.img === 'pending' ? null : x.img })) });
  if (PHONE.open && PHONE.file === c.file) renderPhone();
}
// ----- UI -----
function renderPhone() {
  let el = $('#phoneScr'); if (!PHONE.open) { el?.remove(); return; }
  if (!el) { el = document.createElement('div'); el.id = 'phoneScr'; el.innerHTML = '<div class="phone"><div class="pstat"><span id="phClock"></span><b>NIGHTDECK</b><button id="phX" title="Close">✕</button></div><div class="pscreen"></div></div>'; document.body.appendChild(el);
    el.onclick = (e) => { if (e.target === el) closePhone(); }; $('#phX').onclick = closePhone; }
  $('#phClock').textContent = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const scr = el.querySelector('.pscreen');
  if (PHONE.view === 'list') {
    const list = contacts().map(c => ({ c, t: PHONE.threads[c.file] })).sort((a, b) => (b.t?.last?.t || 0) - (a.t?.last?.t || 0));
    const off = chars.filter(c => cardKind(c) === 'character' && !isGroup(c) && !phoneWorld(c) && (CMETA?.[c.file]?.last || JADE?.unlocked?.has(c.file)));
    scr.innerHTML = `<div class="phead"><h3>Messages</h3></div><div class="plist">${list.map(({ c, t }) => `<button class="pcontact" data-pc="${esc(c.file)}">${avatarHtml(c)}<div><b>${esc(c.name)}</b><small>${t?.last ? esc((t.last.from === 'me' ? 'You: ' : '') + (t.last.img ? '📷 Photo' : t.last.text)).slice(0, 60) : 'Say hi'}</small></div><span>${t?.last ? timeLbl(t.last.t) : ''}${t?.unread ? `<em>${t.unread}</em>` : ''}</span></button>`).join('') || '<p class="hint">No contacts yet. Meet someone first.</p>'}</div>
      ${off.length ? `<p class="hint poff">Not reachable by phone (their world has no phones): ${off.map(c => esc(c.name)).join(', ')}</p>` : ''}`;
    scr.querySelectorAll('[data-pc]').forEach(b => b.onclick = () => openThread(b.dataset.pc));
  } else {
    const c = chars.find(x => x.file === PHONE.file); if (!c) { PHONE.view = 'list'; return renderPhone(); }
    const msgs = PHONE.cache[c.file] || [];
    scr.innerHTML = `<div class="phead thread"><button class="pback" id="phBack">‹</button>${avatarHtml(c)}<div><b>${esc(c.name)}</b><small>${PHONE.busy ? 'typing…' : 'text messages'}</small></div><button class="ghost sm" id="phMeet" title="Go see her (in-person chat)">Meet</button></div>
      <div class="pmsgs" id="phMsgs">${msgs.map((m, i) => { const day = i === 0 || new Date(m.t).toDateString() !== new Date(msgs[i - 1].t).toDateString();
        return `${day ? `<div class="pday">${new Date(m.t).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })}</div>` : ''}<div class="pb ${m.from}">${m.img ? (m.img === 'pending' ? '<i class="ppend">📷 sending a photo…</i>' : `<img src="${m.img}" class="pimg">`) : ''}${m.text ? esc(m.text) : ''}<i>${new Date(m.t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</i></div>`; }).join('')}
      ${PHONE.busy ? '<div class="pb her typing"><span></span><span></span><span></span></div>' : ''}</div>
      <div class="pin"><input id="phIn" placeholder="Text ${esc(c.name)}…" autocomplete="off"><button id="phSend">➤</button></div>`;
    const box = $('#phMsgs'); box.scrollTop = box.scrollHeight;
    $('#phBack').onclick = () => { PHONE.view = 'list'; phoneRefresh().then(renderPhone); };
    $('#phMeet').onclick = () => { closePhone(); openChar(c); };
    const go = () => phoneSend(c); $('#phSend').onclick = go; $('#phIn').onkeydown = (e) => { if (e.key === 'Enter') go(); }; $('#phIn').focus();
    box.querySelectorAll('.pimg').forEach(i => i.onclick = () => window.open(i.src, '_blank'));
  }
}
async function openThread(file) {
  PHONE.view = 'thread'; PHONE.file = file; await threadOf(file); renderPhone();
  await pApi('/read', { file }); phoneRefresh();
}
async function phoneSend(c) {
  const inp = $('#phIn'), text = inp.value.trim(); if (!text || PHONE.busy) return; inp.value = '';
  const m = { from: 'me', text, t: Date.now() }; (PHONE.cache[c.file] ||= []).push(m); await pApi('/t', { file: c.file, msg: m });
  PHONE.busy = true; renderPhone();
  await new Promise(r => setTimeout(r, 900 + Math.random() * 1500));   // she is typing…
  try { await herReply(c); } catch (e) { toast('⚠️ ' + e.message); }
  PHONE.busy = false; renderPhone(); await pApi('/read', { file: c.file }); phoneRefresh();
}
function openPhone(file) { PHONE.open = true; if (file) { openThread(file); } else { PHONE.view = 'list'; phoneRefresh().then(renderPhone); } }
function closePhone() { PHONE.open = false; renderPhone(); }
// top-bar phone button with an unread badge
(function () {
  const add = () => { const bar = $('#workBar'); if (!bar || $('#wbPhone')) return; const b = document.createElement('div'); b.id = 'wbPhone'; b.title = 'Phone'; b.innerHTML = '📱<em></em>'; b.onclick = (e) => { e.stopPropagation(); PHONE.open ? closePhone() : openPhone(); }; bar.insertBefore(b, $('#wbPerf')); phoneRefresh(); };
  setInterval(add, 1500); setTimeout(add, 300);
})();
// the old in-chat "Text her" button now opens her phone thread
setTimeout(() => { const b = $('#btnPhone'); if (b) b.onclick = () => { if (!cur) return; if (!phoneWorld(cur)) return toast(`${cur.name}'s world has no phones.`); if (chatState?.mode === 'text') { chatState.mode = ''; saveChat(); renderMode?.(); } openPhone(cur.file); }; }, 500);
// in person she knows what you texted
const _systemPromptP = systemPrompt;
systemPrompt = function () {
  let p = _systemPromptP();
  try { if (cur && !isGroup() && !isAdventure()) { const t = PHONE.cache[cur.file]; if (t?.length) p += `\n\n[Your recent text messages with ${S.user} (on the phone, before this; you are together in person now)]\n${threadText(t.slice(-8), cur)}`; } } catch (e) {}
  return p;
};
const _lifeOpenP = lifeOpen;
lifeOpen = async function (d) { if (cur && !isGroup() && !isAdventure()) threadOf(cur.file).catch(() => {}); return _lifeOpenP(d); };
// she texts first (only while the PC is not busy writing stories, so it never slows the writers' room)
async function phonePing() {
  if (PHONE.busy || typeof WORK !== 'undefined' && (['writing', 'painting'].includes(WORK.story?.status) || WORK.jobs?.length)) return;
  if (S.textFirst === false) return;
  await phoneRefresh();
  const cands = contacts().filter(c => (CMETA?.[c.file]?.last || PHONE.threads[c.file]?.n) && !(PHONE.threads[c.file]?.unread)).filter(c => {
    const last = PHONE.threads[c.file]?.last?.t || 0, gap = Date.now() - last; return gap > 4 * 36e5; });
  if (!cands.length) return;
  const c = cands[Math.floor(Math.random() * cands.length)]; await loadMeta?.(c);
  if (Math.random() > 0.15 + herAff(c) / 200) return;
  try { const out = await herReply(c, true); if (out.length) { toast(`📱 ${c.name}: ${out[0].text || '📷 Photo'}`.slice(0, 90)); phoneRefresh(); if (PHONE.open && PHONE.view === 'list') renderPhone(); } } catch (e) {}
}
setTimeout(phonePing, 90e3); setInterval(phonePing, 20 * 60e3);
setInterval(() => { if (PHONE.open) $('#phClock') && ($('#phClock').textContent = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })); }, 30e3);

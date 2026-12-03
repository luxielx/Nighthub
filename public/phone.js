// ---------- 📱 Phone: texts with the girls (and their world's version of a phone), apart from being together ----------
const PHONE = { open: false, view: 'social', file: null, cache: {}, threads: {}, busy: false, dev: {} };
const pApi = (p, b) => fetch('/api/phone' + p, b ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) } : undefined).then(r => r.json());
// ----- does her world have phones? if not, what do they use instead? -----
const NO_PHONE = /\b(kingdom|empire|dynasty|medieval|feudal|sword|sorcer|magic|mage|witch|cultivat|sect|wuxia|xianxia|monaster|knight|castle|guild|oath|tribe|ancient|edo|heian|joseon|tang|ming|victorian|steampunk|samurai|ronin|elven|dragon|realm|fae)\b/i;
const HAS_PHONE = /\b(modern|contemporary|city|cyber|neon|sci-?fi|future|space|school|college|universit|office|idol|phone|smartphone|internet|online|stream|corporate|apartment|subway|tokyo|seoul|shanghai|bar|caf[eé]|club|hacker|android)\b/i;
const worldOfCard = (c) => { const nd = c?.data?.extensions?.nightdeck || {}, wid = nd.world || nd.rpg?.world; return wid && typeof WCACHE !== 'undefined' ? WCACHE[wid] || null : null; };
function phoneWorld(c) {   // true = a modern world with real phones (also used by the social app)
  if (S.phoneOK?.[c.file] != null) return S.phoneOK[c.file];
  const w = worldOfCard(c); if (w?.device) return !!w.device.modern;
  const text = w ? `${w.genre || ''} ${w.name || ''} ${w.tagline || ''} ${w.tone || ''} ${(w.lore || '').slice(0, 600)}` : `${c.data?.scenario || ''} ${(c.data?.description || '').slice(0, 800)}`;
  const yes = (text.match(new RegExp(HAS_PHONE, 'gi')) || []).length, no = (text.match(new RegExp(NO_PHONE, 'gi')) || []).length;
  return w ? yes > no : no <= yes || no < 2;
}
// what people use instead of phones, picked from the world's own words (no AI)
const DEVICES = [
  [/cultivat|sect|xianxia|wuxia|immortal|jade|\bqi\b|dao/, { name: 'jade message slip', how: 'a carved jade slip; words written on it appear on its twin', images: false }],
  [/shrine|onmyo|yokai|kami|spirit|heian|edo/, { name: 'paper spirit crane', how: 'a folded paper crane that flies a written note to its owner', images: false }],
  [/mage|magic|sorcer|wizard|arcane|witch|academy|enchant|rune/, { name: 'sending stone', how: 'paired enchanted stones; words written on one glow on the other, with a faint image of the sender', images: true }],
  [/pirate|ship|sea|island|harbor|port|sail/, { name: 'message gull', how: 'trained gulls carry rolled notes between ports and ships', images: false }],
  [/steam|clockwork|victorian|aether|gaslight/, { name: 'pocket telegraph', how: 'a brass pocket telegraph that prints short messages on paper tape', images: false }],
  [/kingdom|castle|knight|feudal|medieval|empire|samurai|dynasty|tribe/, { name: 'messenger hawk', how: 'a trained hawk carries short letters', images: false }],
];
const deviceFor = (text) => { const t = String(text).toLowerCase(); return { ...(DEVICES.find(([re]) => re.test(t))?.[1] || { name: 'message stone', how: 'a pair of stones that carry written words', images: false }) }; };
async function deviceOf(c) {
  if (PHONE.dev[c.file]) return PHONE.dev[c.file];
  const nd = c?.data?.extensions?.nightdeck || {}, wid = nd.world || nd.rpg?.world, w = wid ? await getWorld(wid).catch(() => null) : null;
  let d = { name: 'phone', images: true, video: true, modern: true, how: '' };
  if (w?.device) d = w.device;
  else if (!phoneWorld(c) && w) {
    d = { ...deviceFor(`${w.name} ${w.genre || ''} ${w.tagline || ''} ${w.tone || ''} ${(w.lore || '').slice(0, 900)} ${w.rules?.magic || ''} ${w.rules?.tech || ''}`), video: false, modern: false };
    w.device = d; await putWorld(w).catch(() => {});
  }
  return PHONE.dev[c.file] = d;
}
function contacts() {   // everyone whose number is in your phone (earned: ask her; people you knew before numbers mattered keep theirs). Until the phone data loads: the old rule
  const old = (c) => CMETA?.[c.file]?.last || PHONE.threads[c.file]?.n || (typeof JADE !== 'undefined' && JADE.unlocked?.has(c.file)) || !c.data?.extensions?.nightdeck?.world;
  return chars.filter(c => cardKind(c) === 'character' && !isGroup(c) && (typeof PL !== 'undefined' && PL.doc?.grandfathered ? plHas(c.file) : old(c)));
}
const herAff = (c) => META?.[c.file]?.mem?.rel?.a ?? (cur?.file === c.file ? chatState?.affection : null) ?? 35;
const unreadTotal = () => Object.values(PHONE.threads).reduce((a, t) => a + (t.unread || 0), 0);
async function phoneRefresh() {
  const j = await pApi('').catch(() => null); if (j?.threads) PHONE.threads = j.threads;
  const b = $('#wbPhone'); if (b) { const n = unreadTotal(); b.querySelector('em').textContent = n || ''; b.classList.toggle('has', !!n); }
  document.querySelectorAll('[data-view="phone"]').forEach(x => { let e = x.querySelector('.tbadge'); if (!e) { e = document.createElement('b'); e.className = 'tbadge'; x.appendChild(e); } const n = unreadTotal(); e.textContent = n || ''; e.hidden = !n; });
}
async function threadOf(file) { const j = await pApi('/t?file=' + encodeURIComponent(file)).catch(() => ({ msgs: [] })); PHONE.cache[file] = (j.msgs || []).filter(m => m.media || !/^\[\s*(mood\s*:)?\s*[a-z ]{2,20}\]$/i.test((m.text || '').trim())); return PHONE.cache[file]; }
const saveThread = (file) => pApi('/save', { file, msgs: PHONE.cache[file] || [] });
const timeLbl = (t) => { const d = new Date(t), now = new Date(); return d.toDateString() === now.toDateString() ? d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : d.toLocaleDateString([], { month: 'short', day: 'numeric' }); };

// ----- her texting voice -----
function textSystem(c, dev) {   // (never write times or timestamps: the app adds them)
  const d = c.data || {}, a = herAff(c), stage = typeof stageOf === 'function' ? stageOf(a) : null, act = typeof nowActivity === 'function' ? nowActivity(c) : null;
  const media = dev.images ? ` Now and then (rarely, when it fits) you may send a photo of yourself: write [photo: what the photo shows] on its own line${dev.video ? ', or a short clip: [video: what happens in it]' : ''}.` : ' Your device carries words only, no pictures.';
  return [
    dev.modern ? `You are ${c.name}, texting ${S.user} on your phone. You are NOT together right now: this is a text conversation, not a roleplay scene.`
      : `You are ${c.name}, sending messages to ${S.user} through your ${dev.name} (${dev.how}). In your world this is how people talk at a distance: always call it your ${dev.name}, never a phone. You are NOT together right now.`,
    `Write like real messages from ${c.name}: 1-3 short messages, each on its own line, in her own way of writing${dev.modern ? ' (her emoji habits, slang, punctuation)' : ' (the manners of her world)'}. Never *actions*, never narration.${media}`,
    `It is ${typeof nowText === 'function' ? nowText() : new Date().toString()}.${act ? ` Around now she is usually: ${act.doing} (${act.place}).` : ''}`,
    `\n[${c.name}]\n${(d.description || '').slice(0, 1200)}`, d.scenario ? `\n[Your life with ${S.user}]\n${d.scenario.slice(0, 500)}` : '', d.personality ? `\n[Personality]\n${d.personality.slice(0, 600)}` : '',
    stage ? `\n[How she feels about ${S.user}] ${stage[1]}: ${stage[2]} (affection ${a}/100)` : '',
    typeof sharedBlock === 'function' ? sharedBlock(c) || '' : '', typeof socialNote === 'function' ? socialNote(c) : '',
    `\nYou remember everything that happened between you in person too, and can refer to it. Both are adults.`,
  ].filter(Boolean).join('\n').replace(/\{\{char\}\}/gi, c.name).replace(/\{\{user\}\}/gi, S.user);
}
function threadText(msgs, c) {
  return msgs.slice(-16).map((m, i, arr) => {
    if (m.media) return `${c.name}: [sent a ${m.media.kind}: ${m.media.desc}] (${m.media.seen ? `${S.user} opened it` : `${S.user} has NOT opened it yet`})`;
    const rcpt = typeof plS !== 'function' || plS().receipts, read = m.from === 'her' && i === arr.length - 1 && m.read && rcpt ? ` (${S.user} read this${Date.now() - m.t > 2 * 36e5 ? ' and has not replied for a while' : ''})` : '';
    return `${m.from === 'her' ? c.name : S.user}: ${m.img ? '[photo] ' : ''}${m.text}${read}`;
  }).join('\n');
}
const OOC_META = /\b(as an ai|language model|i can'?t (generate|write|continue|roleplay)|i cannot (generate|write)|could you (share|provide) the (previous|earlier)|i'?m happy to:|i don'?t have (the )?context)\b/i;
const STRAY_TAG = /^\[\s*(mood\s*:)?\s*[a-z ]{2,20}\]$/i;
function parseTexts(t, c, dev) {
  const out = [];
  for (let l of String(t || '').replace(new RegExp('^' + c.name + '\\s*:\\s*', 'gim'), '').replace(/\*([^*]+)\*/g, (x, a) => /\b(sends?|sent|attaches?|shares?)\b.*\b(gif|photo|pic|picture|selfie|snap|image|video|clip|sticker)\b/i.test(a) ? '\n(' + a + ')\n' : '').split(/\n+/)) {
    l = l.trim().replace(/^[\[(]?\s*\d{1,2}:\d{2}\s*(am|pm)?\s*[\])]?\s*[-–:]?\s*/i, '').replace(new RegExp('^' + c.name.split(' ')[0] + '\\s*:\\s*', 'i'), '').replace(/^\(\s*([^\w\s]{1,6})\s*\)$/u, '$1').trim();   // timestamps the model imitates, "(😏)" -> "😏"
    if (STRAY_TAG.test(l) && !/^\[(photo|selfie|video)/i.test(l)) continue;
    if (/^\[[^\]]{3,}\]$/.test(l) && !/^\[(photo|selfie|video)/i.test(l)) continue;
    if (/^\(?[\p{Extended_Pictographic}\uFE0F\u200D\s]*\)?$/u.test(l) && /^\(/.test(l)) continue;   // "(😏)": an emoji in brackets is a stage note
    if (/^\[?\d{1,2}:\d{2}\s*(am|pm)?\]?$/i.test(l)) continue;   // a bare timestamp   // "[i can hear you typing]": a stage direction, not a text
    if (/^\((?!\s*(she\s+)?(sends?|sent|attaches?|shares?)\b).{3,}\)$/i.test(l)) l = l.slice(1, -1).trim();   // "(You know I was joking)" -> a plain text   // a stray mood tag like [annoyed]
    l = l.replace(/^["“]|["”]$/g, ''); if (!l || l.length > 400 || /^[\[(]?\s*\d{1,2}:\d{2}\s*(am|pm)?\s*[\])]?$/i.test(l)) continue;
    const said = l.match(/^[\[(*]?\s*(?:she\s+|\w+\s+)?(?:sends?|sent|attaches?|shares?)\s+(?:you\s+)?(?:a|an|another)?\s*(gif|photo|pic|picture|selfie|snap|image|video|clip|sticker)\s*(?:of|showing|:)?\s*(.*?)[\])*.]*$/i);   // "(She sends a gif of ...)" is a picture too
    if (said) { const kind = /video|clip|gif/i.test(said[1]) && dev.video ? 'video' : 'photo'; if (dev.images) out.push({ from: 'her', text: '', media: { kind, desc: (said[2] || 'a selfie').trim(), state: 'locked', seen: false } }); continue; }
    const m = l.match(/^\[(photo|selfie|video)\s*:?\s*([^\]]*)\]$/i);
    if (m) { const kind = /video/i.test(m[1]) && dev.video ? 'video' : 'photo'; if (dev.images) out.push({ from: 'her', text: '', media: { kind, desc: (m[2] || 'a selfie').trim(), state: 'locked', seen: false } }); continue; }
    out.push({ from: 'her', text: l.replace(/\[(photo|selfie|video)[^\]]*\]/ig, '').trim() });
  }
  return out.filter(x => x.text || x.media).slice(0, 4);
}
async function llmTurns(messages, max = 160, temp = 0.85) {   // multi-turn chat call (texts): same pacing as llmOnce
  if (window.GPU_SAFE !== false && typeof llmLastEnd !== 'undefined') { const wait = llmLastEnd + 2500 - Date.now(); if (wait > 0) await new Promise(r => setTimeout(r, wait)); }
  try { const r = await fetch('/kobold/v1/chat/completions', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ messages, max_tokens: max, temperature: temp, min_p: 0.05, nd_creative: true }) });
    if (!r.ok) throw new Error('The chat AI is not running'); const j = await r.json(); return stripThink(j.choices?.[0]?.message?.content || '').trim(); }
  finally { if (typeof llmLastEnd !== 'undefined') llmLastEnd = Date.now(); }
}
async function herReply(c, opener = false) {
  const dev = await deviceOf(c), msgs = PHONE.cache[c.file] || await threadOf(c.file);
  const gap = msgs.length ? Date.now() - msgs[msgs.length - 1].t : null;
  const ask = opener
    ? `(She messages ${S.user} first${gap ? `; the last message was ${typeof gapText === 'function' ? gapText(gap) : Math.round(gap / 36e5) + ' hours'} ago` : ' for the first time'}. Something fitting her day, mood and feelings for him. Thread so far:\n${threadText(msgs, c) || '(none)'}\nWrite only her messages.)`
    : `(Thread so far:\n${threadText(msgs, c)}\n\nWrite ${c.name}'s next message(s) only.)`;
  let raw;
  if (opener) raw = await llmTurns([{ role: 'system', content: textSystem(c, dev) }, { role: 'user', content: ask }], 160, 0.9);
  else {   // a real conversation: his texts are his turns, hers are hers, so she answers what he JUST said
    const turns = []; for (const m of msgs.slice(-20)) { if (!m.media && STRAY_TAG.test((m.text || '').trim())) continue; const role = m.from === 'me' ? 'user' : 'assistant', txt = m.media ? `[${m.media.kind}: ${m.media.desc}]` : `${m.img ? '[photo] ' : ''}${m.text || ''}`; if (!txt.trim()) continue;
      if (turns.length && turns[turns.length - 1].role === role) turns[turns.length - 1].content += '\n' + txt; else turns.push({ role, content: txt }); }
    while (turns.length && turns[0].role === 'assistant') turns.shift();
    const rules = `1-3 short texts, one per line. No narration, no stage directions in brackets, no tags except a [photo: …] line if you decided to send one.`;
    if (turns.length && turns[turns.length - 1].role === 'user') {
      const lastMine = turns[turns.length - 1].content;
      turns[turns.length - 1] = { role: 'user', content: `${lastMine}\n\n(Reply as ${c.name} to what ${S.user} just texted: "${lastMine.slice(-200)}". React to it directly first; stay on the topic of your conversation. ${rules})` };
    } else {   // he hasn't answered her last texts: she follows up, she does not answer her own question
      const hers = turns.length ? turns[turns.length - 1].content.split('\n').slice(-2).join(' / ') : '';
      turns.push({ role: 'user', content: `(${S.user} has not replied yet${gap ? ` (${typeof gapText === 'function' ? gapText(gap) : Math.round(gap / 6e4) + ' min'} since your last text)` : ''}. ${hers ? `Your last text was: "${hers.slice(-200)}". ` : ''}Send ${c.name}'s follow-up as ${S.user}'s silence would make her feel; do not answer your own question or speak for him. ${rules})` });
    }
    raw = await llmTurns([{ role: 'system', content: textSystem(c, dev) }, ...turns], 160, 0.85);
  }
  if (OOC_META.test(raw || '')) {   // the model stepped out of character ("Sorry, I can't generate messages as…"): one firm retry, else stay quiet
    raw = await llmTurns([{ role: 'system', content: textSystem(c, dev) }, { role: 'user', content: `(Roleplay text messages. You ARE ${c.name}, texting ${S.user} on your phone right now. Write 1-3 short texts in her voice, one per line, about her day or what you two last talked about. Nothing else.)` }], 120, 0.8);
    if (OOC_META.test(raw || '')) return [];
  }
  const out = parseTexts(raw, c, dev).map((m, i) => ({ ...m, t: Date.now() + i, read: PHONE.open && PHONE.file === c.file }));
  if (!out.length) return [];
  (PHONE.cache[c.file] ||= []).push(...out); await saveThread(c.file);
  out.filter(m => m.media).forEach(() => relBump?.(c.file, 'photos'));
  return out;
}
// ----- tap to open: nothing is drawn until you want to see it -----
async function unveil(c, i) {
  const list = PHONE.cache[c.file], m = list?.[i]; if (!m?.media || m.media.state === 'loading' || m.media.state === 'ready') return;
  const tags = await charTags(c);
  const g = await genDialog({ kind: 'image', ctx: 'phone', title: `📷 ${m.media.kind === 'video' ? 'Her video' : 'Her photo'}${m.media.kind === 'video' ? ' (the first frame, then it moves)' : ''}`, base: `solo, 1girl, ${tags}, ${m.media.desc}, selfie, looking at viewer, upper body, phone photo`, char: c, go: m.media.kind === 'video' ? '🎬 Make it' : '📷 Open it' });
  if (!g) return;
  m.media.state = 'loading'; renderPhone();
  try {
    g.count = 1; g.faceWeight = 0.5;
    const r = await runImages(g, (i, x) => { if (x?.label) { m.media.label = x.label; if (PHONE.file === c.file) renderPhone(); } });
    if (!r[0]) throw new Error('The picture failed');
    m.media.url = r[0].url;
    if (m.media.kind === 'video') {
      m.media.label = 'Making the clip…'; renderPhone();
      const vo = await askVideo(m.media.url, { ctx: 'phone', base: `${m.media.desc}, natural motion`, title: '🎬 Her video: how it moves', char: c });   // the same video window as everywhere
      if (!vo) { m.media.kind = 'photo'; m.media.state = 'ready'; m.media.seen = true; m.media.seenAt = Date.now(); m.media.label = ''; await saveThread(c.file); addToGallery?.([{ kind: 'img', url: m.media.url }], c.file); renderPhone(); toast('📷 No clip: kept it as a photo'); return; }
      const vwf = await wanWorkflow(m.media.url, vo);
      const v = await jobRun('video', vwf, (t) => { m.media.label = t; if (PHONE.file === c.file) renderPhone(); });
      m.media.poster = m.media.url; m.media.url = v[0].url;
    }
    m.media.state = 'ready'; m.media.seen = true; m.media.seenAt = Date.now(); relBump?.(c.file, 'photosSeen');
    addToGallery?.([{ kind: m.media.kind === 'video' ? 'vid' : 'img', url: m.media.url }], c.file);
  } catch (e) { m.media.state = 'locked'; toast('⚠️ ' + e.message); }
  await saveThread(c.file); if (PHONE.file === c.file) renderPhone();
}
// ----- UI -----
function mediaBubble(c, m, i) {
  const md = m.media, what = md.kind === 'video' ? 'a video' : 'a photo';
  if (md.state === 'ready') return md.kind === 'video' ? `<video src="${md.url}" class="pimg" controls playsinline loop ${md.poster ? `poster="${md.poster}"` : ''}></video>` : `<img src="${md.url}" class="pimg">`;
  if (md.state === 'loading') return `<div class="plock busy"><span class="spin"></span><b>Opening…</b><small>${esc(md.label || '')}</small></div>`;
  return `<button class="plock" data-unveil="${i}"><span>${md.kind === 'video' ? '🎬' : '📷'}</span><b>${esc(c.name)} sent you ${what}</b><small>Tap to open</small></button>`;
}
function renderPhone() {
  const tab = $('#view-phone .ptab');   // the phone lives in its own main tab
  if (!PHONE.open || !tab) { $('#phoneScr')?.remove(); return; }
  let el = tab.querySelector('#phoneScr');
  if (!el) { tab.innerHTML = ''; el = document.createElement('div'); el.id = 'phoneScr'; el.className = 'intab'; el.innerHTML = '<div class="phone"><div class="pstat"><span id="phClock"></span><b>NIGHTDECK</b><span></span></div><div class="pscreen"></div><div class="phomebar" id="phHome" title="Home"></div></div>'; tab.appendChild(el);
    $('#phHome').onclick = () => { PHONE.view = 'home'; renderPhone(); }; }
  $('#phClock').textContent = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const scr = el.querySelector('.pscreen');
  const sb = el.querySelector('.pstat span:last-child'); if (sb && typeof plStatusIcons === 'function') sb.textContent = plStatusIcons();
  if (PHONE.view === 'home' && typeof plHome === 'function') return plHome(scr);
  if (PHONE.view.startsWith('pl:') && typeof plRender === 'function') return plRender(scr);
  if (PHONE.view === 'home') {
    const n = unreadTotal();
    scr.innerHTML = `<div class="phomescr"><div class="pclock">${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}<small>${new Date().toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' })}</small></div>
      <div class="papps"><button data-app="social"><span class="pappi soc">✨${n ? `<em>${n}</em>` : ''}</span>Glimmer</button></div></div>`;
    scr.querySelectorAll('[data-app]').forEach(b => b.onclick = () => openSocial(n ? 'dms' : 'feed'));
  } else if (PHONE.view === 'social') { if (typeof renderSocial === 'function') renderSocial(scr); }
  else if (PHONE.view === 'list') { PHONE.view = 'social'; SOC.view = 'dms'; return renderPhone(); }
  else if (PHONE.view === '__oldlist') {
    const list = contacts().map(c => ({ c, t: PHONE.threads[c.file] })).sort((a, b) => (b.t?.last?.t || 0) - (a.t?.last?.t || 0));
    scr.innerHTML = `<div class="phead"><button class="pback" id="phBack">‹</button><h3>Messages</h3></div><div class="plist">${list.map(({ c, t }) => `<button class="pcontact" data-pc="${esc(c.file)}">${avatarHtml(c)}<div><b>${esc(c.name)}</b><small>${t?.last ? esc((t.last.from === 'me' ? 'You: ' : '') + (t.last.media ? (t.last.media.kind === 'video' ? '🎬 Video' : '📷 Photo') : t.last.img ? '📷 Photo' : t.last.text)).slice(0, 60) : (phoneWorld(c) ? 'Say hi' : 'Write to her')}</small></div><span>${t?.last ? timeLbl(t.last.t) : ''}${t?.unread ? `<em>${t.unread}</em>` : ''}</span></button>`).join('') || '<p class="hint">No contacts yet. Meet someone first.</p>'}</div>`;
    $('#phBack').onclick = () => { PHONE.view = 'home'; renderPhone(); };
    scr.querySelectorAll('[data-pc]').forEach(b => b.onclick = () => openThread(b.dataset.pc));
  } else {
    const c = chars.find(x => x.file === PHONE.file); if (!c) { PHONE.view = 'list'; return renderPhone(); }
    const msgs = PHONE.cache[c.file] || [], dev = PHONE.dev[c.file] || { name: 'phone', modern: true };
    const lastMine = msgs.map((m, i) => m.from === 'me' ? i : -1).filter(i => i >= 0).pop(), seenMine = lastMine != null && msgs.slice(lastMine + 1).some(m => m.from === 'her');
    scr.innerHTML = `<div class="phead thread"><button class="pback" id="phBack">‹</button><span class="pwho" id="phWho" title="${phoneWorld(c) ? 'View her profile' : ''}">${avatarHtml(c)}<div><b>${typeof plName === 'function' ? esc(plName(c)) : esc(c.name)}</b><small>${PHONE.busy ? 'typing…' : typeof herStatusKnown === 'function' && herStatusKnown(c) ? `${AVAIL_LBL[herStatusKnown(c).avail]} · ${esc(herStatusKnown(c).doing)}` : dev.modern ? (SOC?.doc?.profiles?.[c.file]?.handle || 'Glimmer') : 'via ' + esc(dev.name)}</small></div></span>${typeof plContactSheet === 'function' && plC(c.file) ? '<button class="ghost sm" id="phInfo" title="Contact: nickname, mute, block, call">⋯</button>' : ''}<button class="ghost sm" id="phClear" title="Delete this conversation">🗑</button><button class="ghost sm" id="phMeet" title="Go see her (in-person chat)">Meet</button></div>
      <div class="pmsgs" id="phMsgs">${msgs.map((m, i) => { const day = i === 0 || new Date(m.t).toDateString() !== new Date(msgs[i - 1].t).toDateString();
        return `${day ? `<div class="pday">${new Date(m.t).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })}</div>` : ''}<div class="pb ${m.from} ${m.media ? 'pm' : ''}">${m.media ? mediaBubble(c, m, i) : m.img ? `<img src="${m.img}" class="pimg">` : ''}${m.text ? esc(m.text) : ''}<button class="pdel" data-pdel="${i}" title="Delete this text">✕</button><i>${new Date(m.t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}${m.media?.seen ? ' · opened' : ''}</i></div>${i === lastMine ? `<div class="pseen">${seenMine ? 'Seen' : 'Delivered'}</div>` : ''}`; }).join('')}
      ${!msgs.length && !PHONE.busy ? `<div class="pempty">${avatarHtml(c)}<b>${esc(c.name)}</b><small>${dev.modern ? 'No messages yet. Say hi 👋' : `You can write to her ${esc(dev.how ? 'with a ' + dev.name : 'from afar')}.`}</small></div>` : ''}
      ${PHONE.busy ? '<div class="pb her typing"><span></span><span></span><span></span></div>' : ''}</div>
      ${typeof plThreadNote === 'function' ? plThreadNote(c) : ''}
      <div class="ptype"><input id="phIn" placeholder="${dev.modern ? 'Text' : 'Write to'} ${esc(c.name)}…" autocomplete="off"><button id="phSend">➤</button></div>`;
    if ($('#phInfo')) $('#phInfo').onclick = () => plContactSheet(c.file);
    const box = $('#phMsgs'); box.scrollTop = box.scrollHeight;
    $('#phBack').onclick = () => { PHONE.view = 'social'; SOC.view = 'dms'; phoneRefresh().then(renderPhone); };
    $('#phWho').onclick = () => { if (!phoneWorld(c)) return; PHONE.view = 'social'; SOC.view = 'prof:' + c.file; socLoad().then(() => { ensureProfiles().then(renderSocialIf); renderPhone(); }); };
    $('#phMeet').onclick = () => { closePhone(); openChar(c); };
    box.querySelectorAll('[data-pdel]').forEach(b => b.onclick = async (e) => { e.stopPropagation(); (PHONE.cache[c.file] || []).splice(+b.dataset.pdel, 1); await saveThread(c.file); phoneRefresh(); renderPhone(); });
    $('#phClear').onclick = async () => { const b = $('#phClear'); if (b.dataset.armed !== '1') { b.dataset.armed = '1'; b.textContent = 'Delete all?'; b.classList.add('danger-b'); setTimeout(() => { if (b.isConnected) { b.dataset.armed = ''; b.textContent = '🗑'; b.classList.remove('danger-b'); } }, 3000); return; }
      PHONE.cache[c.file] = []; await saveThread(c.file); await phoneRefresh(); toast(`Conversation with ${c.name} deleted`); renderPhone(); };
    box.querySelectorAll('[data-unveil]').forEach(b => b.onclick = () => unveil(c, +b.dataset.unveil));
    box.querySelectorAll('img.pimg').forEach(i => i.onclick = () => zoom(i.src, 'IMG'));
    const go = () => phoneSend(c); $('#phSend').onclick = go; $('#phIn').onkeydown = (e) => { if (e.key === 'Enter') go(); }; $('#phIn').focus();
  }
}
async function openThread(file) {
  PHONE.view = 'thread'; PHONE.file = file; const c = chars.find(x => x.file === file);
  await Promise.all([threadOf(file), c ? deviceOf(c) : null]); renderPhone();
  await pApi('/read', { file }); (PHONE.cache[file] || []).forEach(m => m.read = true); phoneRefresh();
  const last = (PHONE.cache[file] || []).slice(-1)[0];   // your last text never got an answer (the app closed, the AI restarted…): she answers now
  if (c && last?.from === 'me' && Date.now() - last.t > 3 * 60e3 && !c.__late && !PHONE.busy) { PHONE.busy = true; renderPhone(); try { await herReply(c); } catch (e) {} finally { PHONE.busy = false; } if (PHONE.file === file) renderPhone(); phoneRefresh(); }
}
async function phoneSend(c) {
  const inp = $('#phIn'), text = inp.value.trim(); if (!text || PHONE.busy) return;
  if (typeof plCanSend === 'function') { const why = plCanSend(c); if (why) return toast(why); }
  inp.value = ''; if (typeof PL !== 'undefined' && PL.doc) { PL.doc.lastActive = Date.now(); }
  const m = { from: 'me', text, t: Date.now(), read: true }; (PHONE.cache[c.file] ||= []).push(m); await pApi('/t', { file: c.file, msg: m }); relBump?.(c.file, 'texts');
  PHONE.busy = true; renderPhone();
  await new Promise(r => setTimeout(r, 900 + Math.random() * 1500));   // she is typing…
  try { await herReply(c); } catch (e) { toast('⚠️ ' + e.message); }
  PHONE.busy = false; renderPhone(); await pApi('/read', { file: c.file }); phoneRefresh();
}
function openPhone(file) { if (!$('#view-phone')?.classList.contains('on') && typeof show === 'function') show('phone', true); PHONE.open = true; if (file) openThread(file); else { if (PHONE.view === 'thread' && !PHONE.file) PHONE.view = 'home'; phoneRefresh().then(renderPhone); } }
function closePhone() { if (typeof show === 'function') show('chat'); }
// top-bar phone button with an unread badge
(function () {
  const add = () => { const bar = $('#workBar'); if (!bar || $('#wbPhone')) return; const b = document.createElement('div'); b.id = 'wbPhone'; b.title = 'Phone'; b.innerHTML = '📱<em></em>'; b.onclick = (e) => { e.stopPropagation(); show('phone'); }; bar.insertBefore(b, $('#wbPerf')); phoneRefresh(); };
  setInterval(add, 1500); setTimeout(add, 300);
})();
// the old in-chat "Text her" button opens her thread
setTimeout(() => { const b = $('#btnPhone'); if (b) b.onclick = () => { if (!cur) return; if (chatState?.mode === 'text') { chatState.mode = ''; saveChat(); renderMode?.(); } openPhone(cur.file); }; }, 500);
// in person she knows what you messaged
const _systemPromptP = systemPrompt;
systemPrompt = function () {
  let p = _systemPromptP();
  try { if (cur && !isGroup() && !isAdventure()) { const t = PHONE.cache[cur.file], dev = PHONE.dev[cur.file]; if (t?.length) p += `\n\n[Your recent messages with ${S.user}${dev && !dev.modern ? ` (through your ${dev.name})` : ' (on the phone)'}, before this; you are together in person now]\n${threadText(t.slice(-8), cur)}`; } } catch (e) {}
  return p;
};
const _lifeOpenP = lifeOpen;
lifeOpen = async function (d) { if (cur && !isGroup() && !isAdventure()) { threadOf(cur.file).catch(() => {}); deviceOf(cur).catch(() => {}); } return _lifeOpenP(d); };
// she writes first (only while the PC is not busy with stories, so it never slows the writers' room); phone-less worlds write less often
async function phonePing() {
  if (PHONE.busy) return;   // while the queue works, her text waits in it (see the Hub)
  if (S.textFirst === false || !idleLife() || (typeof WORK !== 'undefined' && (WORK.lq || []).some(t => /text/i.test(t.label)))) return;   // one waiting text at a time; it queues behind the story   // passive: only in idle life, while you are away
  await phoneRefresh();
  const cands = contacts().filter(c => (CMETA?.[c.file]?.last || PHONE.threads[c.file]?.n) && !(PHONE.threads[c.file]?.unread) && Date.now() - (PHONE.threads[c.file]?.last?.t || 0) > 4 * 36e5);
  if (!cands.length) return;
  const c = cands[Math.floor(Math.random() * cands.length)]; await loadMeta?.(c);
  if (Math.random() > (0.15 + herAff(c) / 200) * (phoneWorld(c) ? 1 : 0.4) * (typeof moodPull === 'function' ? moodPull(c) : 1)) return;   // lonely: more likely; angry: less
  if (typeof plGate === 'function' && plGate(c) !== 'ok') return;   // airplane mode / blocked: it never arrives (she remembers trying); or she called instead
  try { const out = await herReply(c, true); if (out.length) { toast(`📱 ${c.name}: ${out[0].text || (out[0].media ? 'sent you ' + (out[0].media.kind === 'video' ? 'a video' : 'a photo') : '')}`.slice(0, 90)); phoneRefresh(); if (PHONE.open && PHONE.view === 'list') renderPhone(); } } catch (e) {}
}
setTimeout(phonePing, 90e3); setInterval(phonePing, 20 * 60e3);
setInterval(() => { const k = $('#phClock'); if (PHONE.open && k) k.textContent = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }); }, 30e3);

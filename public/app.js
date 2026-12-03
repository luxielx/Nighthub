// NightHub client
const $ = (s) => document.querySelector(s);
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ---------- settings ----------
const PROMPT_DEFAULTS = {
  imgPos: 'masterpiece, best quality, high score, great score, absurdres, highly detailed, beautiful detailed eyes, cinematic lighting, adult',
  imgNeg: 'lowres, bad anatomy, bad hands, extra fingers, missing fingers, extra digits, fused fingers, deformed, disfigured, bad proportions, text, error, cropped, worst quality, low quality, low score, bad score, average score, jpeg artifacts, signature, watermark, username, blurry, child, loli, shota, aged down',
  vidPos: 'smooth natural motion, subtle realistic movement, consistent face and outfit, cinematic lighting, high quality, detailed',
  vidNeg: 'blurry, low quality, worst quality, static, still image, frozen, distorted, deformed, disfigured, morphing face, extra limbs, bad hands, jpeg artifacts, flicker, jitter, text, watermark, child',
};
const DEFAULTS = { user: 'Luxiel', temp: 0.9, max: 700, ctx: 24000, style: 'anime', charStyle: {}, styleP: {}, voices: {}, autoSpeak: false, speak: 'dialogue', voiceLen: 'short', ...PROMPT_DEFAULTS };
let S = { ...DEFAULTS };
try { S = { ...DEFAULTS, ...JSON.parse(localStorage.getItem('nh_settings') || '{}') }; } catch (e) {}
if (!S.v9) { if (+S.max <= 400) S.max = 700; S.v9 = 1; try { localStorage.setItem('nh_settings', JSON.stringify(S)); } catch (e) {} }
const saveSettings = () => { try { localStorage.setItem('nh_settings', JSON.stringify(S)); } catch (e) {} };

const SAFE_NEG = 'child, loli, shota, aged down';   // always appended

// ---------- state ----------
let chars = [];          // {file, name, data, avatar}
let cur = null;          // current character
let msgs = [];           // {role:'char'|'user', text, media:[{kind,url,prompt}]}
let busy = false, abortCtl = null;
let gallery = [];            // server items {id,kind,url,prompt,style,char,t} + local job placeholders {kind:'job'}
let galFilter = 'all', galSelect = null, galSort = 'new', galKind = 'all';   // galSelect: Set of ids while selecting
async function loadGallery() {
  try {   // one-time move of the old per-browser gallery to the shared server gallery
    const old = JSON.parse(localStorage.getItem('nh_gallery') || '[]').filter(x => x.kind !== 'job');
    if (old.length) { await fetch('/api/gallery', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ items: old }) }); }
    localStorage.removeItem('nh_gallery');
  } catch (e) {}
  try { const items = await fetch('/api/gallery').then(r => r.json()); gallery = [...gallery.filter(x => x.kind === 'job'), ...items]; } catch (e) {}
  renderGallery();
}

// ---------- character cards ----------
function parsePngCard(buf) {
  const b = new Uint8Array(buf), dv = new DataView(buf);
  let i = 8, found = {};
  while (i < b.length) {
    const len = dv.getUint32(i), type = String.fromCharCode(...b.slice(i + 4, i + 8));
    if (type === 'tEXt') {
      const d = b.slice(i + 8, i + 8 + len), z = d.indexOf(0);
      const key = new TextDecoder('latin1').decode(d.slice(0, z));
      found[key] = new TextDecoder('latin1').decode(d.slice(z + 1));
    }
    if (type === 'IEND') break;
    i += 12 + len;
  }
  const raw = found.ccv3 || found.chara;
  if (!raw) throw new Error('No character data in this PNG');
  const bytes = Uint8Array.from(atob(raw), c => c.charCodeAt(0));
  const j = JSON.parse(new TextDecoder('utf-8').decode(bytes));
  return j.data || j;
}
async function loadChars() {
  const files = await fetch('/api/characters').then(r => r.json());
  try { CMETA = await fetch('/api/characters/meta').then(r => r.json()); } catch (e) { CMETA = {}; }
  chars = [];
  for (const file of files) {
    try {
      const buf = await fetch('/characters/' + encodeURIComponent(file)).then(r => r.arrayBuffer());
      const data = file.toLowerCase().endsWith('.png') ? parsePngCard(buf) : (j => j.data || j)(JSON.parse(new TextDecoder().decode(buf)));
      chars.push({ file, name: data.name || file, data, avatar: file.toLowerCase().endsWith('.png') ? '/characters/' + encodeURIComponent(file) : null });
    } catch (e) { console.warn('skip', file, e); }
  }
  for (const g of chars.filter(c => isGroup(c))) { const ms = g.data.extensions.nightdeck.group.map(f => chars.find(c => c.file === f)).filter(Boolean); g.avatar = ms[0]?.avatar || null; g.groupAvatars = ms.map(m => m.avatar).filter(Boolean); }
  renderCharList();
}
function avatarHtml(c, cls = '') {
  return c.avatar ? `<img class="${cls}" src="${c.avatar}" alt="">` : `<div class="ini ${cls}">${esc(c.name[0] || '?')}</div>`;
}
// ---------- character list: sorting, ⋯ menu, delete ----------
let CMETA = {};
const cardKind = (c) => c.data?.extensions?.nightdeck?.rpg ? 'adventure' : c.data?.extensions?.nightdeck?.group ? 'group' : 'character';
const SORTS = { recent: 'Recent', group: 'By story / world', az: 'A → Z', new: 'Newest', type: 'Type' };
function charGroup(c) {   // which story or world a card belongs to
  const nd = c.data?.extensions?.nightdeck || {}, sid = nd.story || nd.rpg?.story, wid = nd.world || nd.rpg?.world;
  if (sid) { const st = (typeof ST !== 'undefined' ? ST.list : []).find(x => x.id === sid); return '📖 ' + (st?.title || 'Story'); }
  if (wid) { const w = (typeof WORLDS !== 'undefined' ? WORLDS : []).find(x => x.id === wid); return '🌍 ' + (w?.name || 'World'); }
  return isGroup(c) ? '👥 Group chats' : nd.rpg ? '⚔ Adventures' : '💗 Your characters';
}
function sortedChars() {
  const sort = S.charSort || 'recent', kindRank = { character: 0, group: 1, adventure: 2 };
  const t = (c) => CMETA[c.file] || {};
  return chars.map((c, i) => ({ c, i })).sort((A, B) => {
    const a = A.c, b = B.c;
    if (sort === 'az') return a.name.localeCompare(b.name);
    if (sort === 'new') return (t(b).created || 0) - (t(a).created || 0);
    if (sort === 'group') { const ga = charGroup(a), gb = charGroup(b); if (ga !== gb) return ga.startsWith('💗') ? -1 : gb.startsWith('💗') ? 1 : ga.localeCompare(gb); }
    if (sort === 'type') return kindRank[cardKind(a)] - kindRank[cardKind(b)] || a.name.localeCompare(b.name);
    return Math.max(t(b).last || 0, t(b).created || 0) - Math.max(t(a).last || 0, t(a).created || 0);
  });
}
function sortSelect(id) { return `<select id="${id}" class="sortsel" title="Sort">${Object.entries(SORTS).map(([k, v]) => `<option value="${k}" ${k === (S.charSort || 'recent') ? 'selected' : ''}>${v}</option>`).join('')}</select>`; }
// long-press (phone) or right-click (PC) on a card opens its menu
function holdMenu(el, fn) {
  let t = null, fired = false;
  el.addEventListener('contextmenu', (e) => { e.preventDefault(); fn(); });
  el.addEventListener('touchstart', () => { fired = false; t = setTimeout(() => { fired = true; navigator.vibrate?.(15); fn(); }, 550); }, { passive: true });
  ['touchend', 'touchmove', 'touchcancel'].forEach(ev => el.addEventListener(ev, (e) => { clearTimeout(t); if (fired && ev === 'touchend') e.preventDefault(); }));
  el.addEventListener('click', (e) => { if (fired) { e.stopImmediatePropagation(); e.preventDefault(); fired = false; } }, true);
}
function cardMenu(c) {
  const kind = cardKind(c), n = esc(c.name);
  sheet(`<h3>${avatarHtml(c)} ${n}</h3><p class="hint">${kind === 'adventure' ? 'Adventure' : kind === 'group' ? 'Group chat' : 'Character'}${CMETA[c.file]?.last ? ' · last played ' + new Date(CMETA[c.file].last).toLocaleString() : ''}</p>
    <div class="pwrlist">
      <button class="pwr" id="cmOpen"><b>💬 Open</b></button>
      ${kind === 'character' ? '<button class="pwr" id="cmEdit"><b>✏ Edit card</b></button>' : kind === 'group' ? '<button class="pwr" id="cmEdit"><b>✏ Edit group</b></button>' : ''}
      ${kind === 'character' ? '<button class="pwr" id="cmClone"><b>📄 Clone card</b><small>A fresh copy of her: same card and picture, but no chats, affection, mood, memories, texts or Glimmer history. The original stays as it is.</small></button>' : ''}
      <button class="pwr danger" id="cmDel"><b>🗑 Delete ${n}</b><small>The card${kind === 'character' ? ', all chats with her and her mood avatars' : ' and all its chats'} go to the trash folder (data\\trash), so it can be recovered.</small></button>
    </div>`);
  $('#cmOpen').onclick = () => { closeSheet(); openChar(c); };
  const ed = $('#cmEdit'); if (ed) ed.onclick = () => { closeSheet(); if (kind === 'group') { openChar(c).then?.(() => openGroupSheet(c)); } else if (window.editCharacter) { show('create'); if (typeof crType === 'function') crType('char'); window.editCharacter(c); } };
  const cl = $('#cmClone'); if (cl) cl.onclick = async () => {
    cl.disabled = true; const data = JSON.parse(JSON.stringify(c.data || {})), nd = data.extensions?.nightdeck || {};
    delete nd.persona; nd.cloneOf = c.file; nd.clonedAt = Date.now();
    data.tags = ['fresh copy', ...(data.tags || []).filter(t => t !== 'fresh copy')];
    const r = await fetch('/api/cards/save', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ data, avatar: c.avatar, cover: nd.cover || undefined }) }).then(r => r.json()).catch(e => ({ error: e.message }));
    if (r.error) { cl.disabled = false; return toast('⚠️ ' + r.error); }
    try { const ex = await loadExpressions(c.file); if (ex?.body) await fetch('/api/expressions/' + encodeURIComponent(r.file), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mood: 'body', url: ex.body.split('?')[0] }) }); } catch (e) {}   // her full body too
    closeSheet(); await loadChars(); toast(`📄 ${c.name} cloned: a fresh start (marked "fresh copy" in your list)`);
  };
  $('#cmDel').onclick = async () => { const b = $('#cmDel'); if (b.dataset.armed !== '1') { b.dataset.armed = '1'; b.querySelector('b').textContent = `Really delete ${c.name}? Tap again`; return; }
    const r = await fetch('/api/characters?file=' + encodeURIComponent(c.file), { method: 'DELETE' }).then(r => r.json()).catch(e => ({ error: e.message }));
    if (r.error) return toast('⚠️ ' + r.error);
    closeSheet(); toast(`${c.name} moved to trash`);
    if (cur?.file === c.file) { cur = null; msgs = []; show('deck'); }
    await loadChars();
  };
}
function renderCharList() {
  const hidden = (c) => !!c.data?.extensions?.nightdeck?.world && !(cur && cur.file === c.file) && !(typeof JADE !== 'undefined' && JADE.unlocked.has(c.file));   // world NPCs live in their world's roster
  const list = sortedChars().filter(({ c }) => !hidden(c));
  const ss = $('#sideSort'); if (ss) { ss.innerHTML = sortSelect('sideSortSel'); $('#sideSortSel').onchange = (e) => { S.charSort = e.target.value; saveSettings(); renderCharList(); }; }
  let lastG = null; const gh = (c, cls) => { if (S.charSort !== 'group') return ''; const g = charGroup(c); if (g === lastG) return ''; lastG = g; return `<div class="${cls}">${esc(g)}</div>`; };
  $('#charList').innerHTML = list.map(({ c, i }) => `${gh(c, 'chgrp')}<div class="char ${cur && cur.file === c.file ? 'act' : ''}" data-i="${i}">
    ${avatarHtml(c)}<div><b>${esc(c.name)}</b><small>${esc((c.data.tags || []).slice(0, 3).join(' · '))}</small></div><button class="cmore" data-more="${i}" title="More">⋯</button></div>`).join('')
    || '<p class="hint">No characters yet. Click ＋ to import a card.</p>';
  document.querySelectorAll('#charList .char').forEach(el => holdMenu(el, () => cardMenu(chars[+el.dataset.i])));
  document.querySelectorAll('#charList .char').forEach(el => el.onclick = (e) => { const c = chars[+el.dataset.i]; if (e.target.closest('[data-more]')) return cardMenu(c); if (e.target.tagName === 'IMG') return zoom(c.avatar); openChar(c); });
  const dc = $('#deckChars');
  if (dc) {
    const ds = $('#deckSort'); if (ds) { ds.innerHTML = sortSelect('deckSortSel'); $('#deckSortSel').onchange = (e) => { S.charSort = e.target.value; saveSettings(); renderCharList(); if (typeof renderDeckWorlds === 'function') renderDeckWorlds(); }; }
    lastG = null; dc.innerHTML = list.map(({ c, i }) => `${gh(c, 'dgrp')}<div class="dchar" data-i="${i}">${avatarHtml(c)}<button class="cmore" data-more="${i}" title="More">⋯</button><b>${esc(c.name)}</b><small>${esc(cardKind(c) === 'character' ? (c.data.tags || []).slice(0, 2).join(' · ') : cardKind(c))}</small></div>`).join('')
      + `<div class="dchar add" data-go="create"><div class="ini">＋</div><b>New</b><small>Create a character</small></div>`
      + `<div class="dchar addg"><div class="ini">👥</div><b>Group</b><small>Chat with several</small></div>`
      + `<div class="dchar adda"><div class="ini">⚔</div><b>Adventure</b><small>Text RPG</small></div>`;
    dc.querySelectorAll('.dchar[data-i]').forEach(el => holdMenu(el, () => cardMenu(chars[+el.dataset.i])));
    dc.querySelectorAll('.dchar[data-i]').forEach(el => el.onclick = (e) => { const c = chars[+el.dataset.i]; if (e.target.closest('[data-more]')) return cardMenu(c); openChar(c); });
    dc.querySelector('.add').onclick = () => { show('create'); if (typeof crType === 'function') crType('char'); };
    dc.querySelector('.addg').onclick = () => openGroupSheet();
    dc.querySelector('.adda').onclick = () => openAdventureSheet();
  }
}
// ---------- group chats: cur is the group card, who() is the member speaking ----------
const isGroup = (c = cur) => !!c?.data?.extensions?.nightdeck?.group;
const members = () => isGroup() ? cur.data.extensions.nightdeck.group.map(f => chars.find(c => c.file === f)).filter(Boolean) : (cur ? [cur] : []);
let speaker = null;
function lastSpeaker() { for (let i = msgs.length - 1; i >= 0; i--) if (msgs[i].who) { const c = chars.find(x => x.file === msgs[i].who); if (c) return c; } return null; }
const who = () => isGroup() ? (speaker || lastSpeaker() || members()[0] || cur) : cur;
const charOf = (m) => m.role === 'user' ? null : (m.who && chars.find(c => c.file === m.who)) || (isGroup() ? null : cur);
const nameOf = (m) => m.role === 'user' ? S.user : (charOf(m)?.name || (isGroup() ? 'Scene' : cur?.name) || 'Narrator');
function pickSpeaker(text = '') {
  const ms = members(); if (ms.length < 2) return ms[0];
  const low = text.toLowerCase();
  const named = ms.map(c => ({ c, at: low.indexOf(c.name.split(' ')[0].toLowerCase()) })).filter(x => x.at >= 0).sort((a, b) => a.at - b.at);
  if (named.length) return named[0].c;
  const lastIdx = (c) => { for (let i = msgs.length - 1; i >= 0; i--) if (msgs[i].who === c.file) return i; return -1; };
  return [...ms].sort((a, b) => lastIdx(a) - lastIdx(b))[0];   // whoever has been quiet the longest
}
const fill = (t) => String(t || '').replace(/\{+\s*char\s*\}+/gi, who()?.name || '').replace(/\{+\s*user\s*\}+/gi, S.user).replaceAll('<USER>', S.user).replaceAll('<BOT>', who()?.name || '');

async function openChar(c, go = true) {
  cur = c;
  try { localStorage.setItem('nh_last', c.file); } catch (e) {}
  $('#chName').textContent = c.name;
  $('#chTag').textContent = (c.data.tags || []).slice(0, 5).join(' · ');
  $('#chAvatar').src = c.avatar || '';
  $('#chAvatar').style.visibility = c.avatar ? 'visible' : 'hidden';
  const cover = c.data?.extensions?.nightdeck?.cover;
  $('#backdrop').style.backgroundImage = (cover || c.avatar) ? `url("${cover || c.avatar}")` : 'none';
  const list = await fetch('/api/chats/' + encodeURIComponent(c.file)).then(r => r.json()).catch(() => []);
  let want = null; try { want = localStorage.getItem('nd_chat_' + c.file); } catch (e) {}
  const pick = list.find(x => x.id === want) || list[0];
  if (pick) await loadChat(pick.id); else await newChat(0, false);
  renderCharList(); renderHero(); renderVoiceUI(); if (go) show('chat');
}
let curChat = null;
const greetings = (c = cur) => [c.data.first_mes || `*${c.name} looks at you.*`, ...(c.data.alternate_greetings || [])].filter(Boolean);
async function loadChat(id) {
  stopSpeak();
  const d = await fetch(`/api/chats/${encodeURIComponent(cur.file)}/${id}`).then(r => r.json()).catch(() => null);
  curChat = id; msgs = d?.messages?.length ? d.messages : [{ role: 'char', text: greetings()[0] }];
  chatState = d?.state || defaultState();
  if (!d?.state && msgs.length > 10) { chatState.affection = chatState.trust = 60; }   // existing long chats: don't suddenly turn cold
  chatState.memory.upto = Math.min(chatState.memory.upto || 0, msgs.length);
  pendingState = null; $('#ideas').hidden = true; renderRel(); renderDirector(); renderGroupBar(); applyBackdrop(); renderHud(); lifeOpen(d);
  Promise.all(members().map(c => loadExpressions(c.file))).then(() => { renderedCount = msgs.length; renderMsgs(); });
  try { localStorage.setItem('nd_chat_' + cur.file, id); } catch (e) {}
  renderedCount = 0; renderMsgs();
}
async function newChat(greeting = 0, render = true) {
  const first = [{ role: 'char', text: greetings()[greeting] || greetings()[0] }];
  const r = await fetch(`/api/chats/${encodeURIComponent(cur.file)}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ messages: first }) }).then(r => r.json());
  curChat = r.id; msgs = first; chatState = defaultState(); pendingState = null; $('#ideas').hidden = true; renderRel(); renderDirector(); renderGroupBar(); renderHud(); renderMode(); saveChat();
  try { localStorage.setItem('nd_chat_' + cur.file, r.id); } catch (e) {}
  renderedCount = 0; if (render) renderMsgs(); else renderMsgs();
}
let saveT;
function saveChat() {
  clearTimeout(saveT);
  const file = cur?.file, id = curChat, data = msgs.filter(m => !m.streaming).map(({ wait, ...m }) => ({ ...m, media: (m.media || []).filter(x => x.kind !== 'job') }));
  saveT = setTimeout(() => file && id && fetch(`/api/chats/${encodeURIComponent(file)}/${id}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ messages: data, state: chatState }) }), 400);
}
async function openChatsSheet() {
  if (!cur) return;
  const list = await fetch('/api/chats/' + encodeURIComponent(cur.file)).then(r => r.json()).catch(() => []);
  const g = greetings();
  sheet(`<h3>Chats with ${esc(cur.name)}</h3>
    <div class="row"><select id="ngGreet" class="grow">${g.map((t, i) => `<option value="${i}">Start with greeting ${i + 1}: ${esc(t.replace(/\*/g, '').slice(0, 60))}…</option>`).join('')}</select><button class="primary" id="ngGo">＋ New chat</button></div>
    <div class="chatlist">${list.map(c => `<div class="chatrow ${c.id === curChat ? 'act' : ''}" data-id="${c.id}">
      <div class="grow"><b>${esc(c.title || (c.preview ? c.preview.slice(0, 40) : 'New chat'))}</b><small>${new Date(c.updated).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })} · ${c.count} messages</small>
      <p>${esc(c.preview)}</p></div>
      <button class="ghost sm" data-ren="${c.id}" title="Rename">✏️</button><button class="ghost sm" data-del="${c.id}" title="Delete">🗑</button></div>`).join('')}</div>`);
  $('#ngGo').onclick = async () => { closeSheet(); await newChat(+$('#ngGreet').value); toast('New chat started. Your old chats are kept here.'); };
  document.querySelectorAll('.chatrow').forEach(el => el.onclick = async (e) => { if (e.target.closest('button')) return; closeSheet(); await loadChat(el.dataset.id); });
  document.querySelectorAll('[data-ren]').forEach(b => b.onclick = async () => {
    const row = b.closest('.chatrow'), t = row.querySelector('b'); const inp = document.createElement('input'); inp.value = t.textContent; t.replaceWith(inp); inp.focus();
    const done = async () => { await fetch(`/api/chats/${encodeURIComponent(cur.file)}/${b.dataset.ren}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title: inp.value }) }); openChatsSheet(); };
    inp.onkeydown = (e) => { if (e.key === 'Enter') done(); }; inp.onblur = done;
  });
  document.querySelectorAll('[data-del]').forEach(b => b.onclick = async () => {
    if (b.dataset.armed !== '1') { b.dataset.armed = '1'; b.textContent = 'Delete?'; b.classList.add('danger-b'); setTimeout(() => { b.dataset.armed = ''; b.textContent = '🗑'; }, 3000); return; }
    await fetch(`/api/chats/${encodeURIComponent(cur.file)}/${b.dataset.del}`, { method: 'DELETE' });
    if (b.dataset.del === curChat) { const rest = list.filter(x => x.id !== curChat); if (rest[0]) await loadChat(rest[0].id); else await newChat(0); }
    openChatsSheet();
  });
}
// generic bottom sheet / modal
function sheet(html, cls = '') { const m = $('#sheet'); m.className = cls; m.querySelector('.sbody').innerHTML = html; m.hidden = false; requestAnimationFrame(() => m.classList.add('open')); }
function closeSheet() { const m = $('#sheet'); m.classList.remove('open'); setTimeout(() => { m.hidden = true; }, 200); }

// ---------- rendering ----------
// 'single-quoted speech' -> "double-quoted" (keeps apostrophes like I'm / don't intact)
const normQuotes = (t) => String(t || '').replace(/(^|[\s*(—-])['‘]((?:(?!['‘’]\s).)+?[.!?,…—~-])['’](?=[\s*)]|$)/gm, '$1"$2"');
function fmt(t) {
  t = normQuotes(stripThink(String(t || '')).replace(/\[\[\w+:[^\]]*\]\]/g, '').replace(/^\[selfie\]$/gim, ''));
  return esc(fill(t)).replace(/\*([^*\n]+)\*/g, '<em>$1</em>').replace(/&quot;([^\n]*?)&quot;|“([^”\n]*?)”/g, (m, a, b) => `<q>${a ?? b}</q>`);
}
function mediaHtml(md, mi, msgIndex) {
  return md.map((x, k) => x.kind === 'vid'
    ? `<video src="${x.url}" controls loop autoplay muted playsinline data-zoom></video>`
    : x.kind === 'job' ? `<div class="job"><span class="spin"></span><span>${esc(x.label)}</span></div>`
    : `<img src="${x.url}" data-zoom alt=""><div class="mbtns"><button data-anim="${msgIndex}:${k}">🎬 Animate</button></div>`).join('');
}
let renderedCount = 0;
function renderMsgs() {
  const el = $('#msgs');
  const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 80 || renderedCount !== msgs.length;
  el.innerHTML = msgs.map((m, i) => {
    if (m.sys && m.phone) return `<button class="sysline phoneln" data-openthread="${esc(m.phone)}">📱 While you were away, ${esc(charOf({ who: m.phone })?.name || 'she')} texted you ${m.n > 1 ? m.n + ' times' : ''} <b>Open the phone ›</b></button>`;
    if (m.sys) return m.card && typeof storyCardHtml === 'function' ? storyCardHtml(m) : `<div class="sysline">${esc(m.text)}</div>`;
    const isUser = m.role === 'user';
    const mc = charOf(m) || cur;
    const mav = !isUser && mc.avatar;
    const av = isUser ? `<div class="ini av">${esc(S.user[0] || 'U')}</div>` : (mav && !(isGroup() && !m.who) ? `<img class="av" src="${mav}">` : `<div class="ini av">${esc(isGroup() && !m.who ? '✦' : mc.name[0])}</div>`);
    return `<div class="m ${isUser ? 'user' : ''} ${i >= renderedCount ? 'new' : ''}">${av}<div><div class="who">${esc(nameOf(m))}</div>
      ${m.away ? '<div class="awaytag">📱 while you were away</div>' : ''}<div class="bub ${m.streaming ? 'typing' : ''}" data-mi="${i}">${m.wait && !m.text ? `<span class="waiting">${esc(m.wait)}</span>` : (m.role !== 'user' ? speakerHtml(m.text) : fmt(m.text))}${m.media?.length ? `<div class="media">${mediaHtml(m.media, 0, i)}</div>` : ''}</div>
      ${m.rpg?.length ? `<div class="rpgnotes">${m.rpg.map(esc).join(' · ')}</div>` : ''}${!isUser && typeof storyChoicesHtml === 'function' ? storyChoicesHtml(i) : ''}${!isUser && typeof storyFightHtml === 'function' ? storyFightHtml(i) : ''}
      ${m.streaming ? '' : `<div class="macts"><button data-edit="${i}" title="Edit">✏️</button><button data-delm="${i}" title="Delete">🗑</button>${!isUser && m.text && voiceOn() ? `<button class="speakbtn" data-speak="${i}" title="Read aloud">🔊</button>` : ''}${!isUser && i === msgs.length - 1 && i > 0 ? `<button data-cont="${i}" title="Keep writing this reply">➜</button><button data-regen="1" title="Another reply">⟳</button>` : ''}</div>`}</div></div>`;
  }).join('');
  renderedCount = msgs.length;
  bindMediaButtons(el);
  el.querySelectorAll('[data-speak]').forEach(b => b.onclick = () => b.classList.contains('playing') ? stopSpeak() : speak(msgs[+b.dataset.speak].text, voiceFor(cur), b));
  el.querySelectorAll('.bub').forEach(b => b.addEventListener('click', (e) => { if (e.target.closest('img,video,button,textarea')) return; b.closest('.m').classList.toggle('show'); }));
  el.querySelectorAll('[data-regen]').forEach(b => b.onclick = () => $('#btnRegen').click());
  el.querySelectorAll('[data-cont]').forEach(b => b.onclick = () => { if (!busy) streamReply(msgs[+b.dataset.cont]); });
  el.querySelectorAll('[data-delm]').forEach(b => b.onclick = () => {
    if (b.dataset.armed !== '1') { b.dataset.armed = '1'; b.textContent = 'Delete?'; setTimeout(() => { b.dataset.armed = ''; b.textContent = '🗑'; }, 3000); return; }
    msgs.splice(+b.dataset.delm, 1); renderedCount = msgs.length; renderMsgs(); saveChat();
  });
  el.querySelectorAll('[data-edit]').forEach(b => b.onclick = () => {
    const i = +b.dataset.edit, bub = el.querySelector(`.bub[data-mi="${i}"]`);
    const media = msgs[i].media?.length ? bub.querySelector('.media')?.outerHTML || '' : '';
    bub.innerHTML = `<textarea class="edit">${esc(msgs[i].text)}</textarea><div class="row"><button class="ghost sm" data-c>Cancel</button><button class="primary sm" data-s>Save</button></div>${media}`;
    const ta = bub.querySelector('textarea'); ta.style.height = Math.min(400, ta.scrollHeight + 10) + 'px'; ta.focus();
    bub.querySelector('[data-c]').onclick = () => renderMsgs();
    bub.querySelector('[data-s]').onclick = () => { msgs[i].text = ta.value; renderMsgs(); saveChat(); };
  });
  if (atBottom) el.scrollTop = el.scrollHeight;
}
function bindMediaButtons(root) {
  if (root.id === 'msgs') root.querySelectorAll('img,video').forEach(x => x.addEventListener(x.tagName === 'IMG' ? 'load' : 'loadeddata', () => { root.scrollTop = root.scrollHeight; }, { once: true }));
  root.querySelectorAll('[data-zoom]').forEach(x => x.onclick = () => zoom(x.src, x.tagName));
  root.querySelectorAll('[data-anim]').forEach(b => b.onclick = () => askMotion(b));
}
function zoom(src, tag) {
  if (!src) return;
  const lb = $('#lightbox');
  lb.innerHTML = (tag === 'VIDEO' ? `<video src="${src}" controls autoplay loop playsinline></video>` : `<img src="${src}">`)
    + `<div class="lbbar"><a class="ghost" href="${src}" download target="_blank">⬇ Save</a>${typeof lightboxExtras === 'function' ? lightboxExtras(src, tag) : ''}<button class="ghost" id="lbClose">✕ Close</button></div>`;
  lb.hidden = false; if (typeof bindLightboxExtras === 'function') bindLightboxExtras(src);
  const close = () => { lb.hidden = true; lb.innerHTML = ''; };
  lb.onclick = (e) => { if (e.target === lb || e.target.id === 'lbClose') close(); };
}
// tap any picture in the app to see it full size
document.addEventListener('click', (e) => {
  const img = e.target.closest('img');
  if (!img || img.closest('#lightbox,.cand,.char,.dchar,[data-nozoom]') || img.hasAttribute('data-zoom')) return;
  zoom(img.currentSrc || img.src);
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { if (!$('#lightbox').hidden) { $('#lightbox').hidden = true; $('#lightbox').innerHTML = ''; } else if (!$('#sheet').hidden) closeSheet(); } });
function setBusy(b) {
  busy = b; $('#btnSend').disabled = b; $('#btnStop').hidden = !b;
}

// ---------- LLM ----------
function systemPrompt() {
  if (isAdventure()) return rpgSystemPrompt();
  const me = who(), d = me.data, n = me.name;
  return fill([
    `You are ${n}. Continue a private, fictional, uncensored roleplay with ${S.user}. Both characters are adults.`,
    `Write only ${n}'s next reply: vivid and immersive, *actions in asterisks*, "dialogue in quotes", 1-4 paragraphs. Stay in character, show emotion and initiative, and never write ${S.user}'s words or actions.`,
    d.system_prompt ? `\n${d.system_prompt}` : '',
    `\n[${n}'s description]\n${d.description || ''}`,
    typeof lookOf === 'function' && lookOf(me) ? `\n[${n}'s look, keep it consistent]\n${lookTags(lookOf(me)).replace(/^adult woman, /, '')}` : '',
    d.personality ? `\n[Personality]\n${d.personality}` : '',
    d.scenario ? `\n[Scenario]\n${d.scenario}` : '',
    typeof storyMemoryBlock === 'function' ? storyMemoryBlock(me) : '',
    d.mes_example ? `\n[Example dialogue]\n${d.mes_example.replace(/<START>/gi, '').trim()}` : '',
    loreFor(),
    isGroup() ? groupBlock(me) : '',
  ].join('\n')) + storyBlock() + (typeof playBlock === 'function' ? playBlock() : '');
}
function loreFor(extraText = '') {
  const entries = (who()?.data?.character_book?.entries || []).filter(e => e.enabled !== false && e.content);
  if (!entries.length) return '';
  const recent = (msgs.slice(-6).map(m => m.text || '').join('\n') + '\n' + extraText).toLowerCase();
  const hit = entries.filter(e => e.constant || (e.keys || []).some(k => k && recent.includes(String(k).toLowerCase())));
  let out = '', n = 0;
  for (const e of hit) { const t = fill(e.content); if (n + t.length > 3000) break; out += `- ${t}\n`; n += t.length; }
  return out ? `\n[World info]\n${out}` : '';
}
// a group reply must be one girl only: paragraphs where another girl speaks or acts are cut, and she answers in her own turn
function groupSplit(target) {
  const me = charOf(target), others = members().filter(c => c.file !== me?.file); if (!me || !others.length) return null;
  const first = (c) => c.name.split(' ')[0], re = new RegExp(`^[\\s*_"“(]*(${others.map(c => first(c).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})\\b`, 'i'), mine = new RegExp(`^[\\s*_"“(]*(${first(me).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}|she)\\b`, 'i');
  const paras = target.text.split(/\n\s*\n/), keep = []; let cut = null;
  for (const p of paras) { const m = p.match(re); if (m && keep.length) { cut ||= others.find(c => first(c).toLowerCase() === m[1].toLowerCase()); continue; } if (cut && !mine.test(p)) continue; keep.push(p); }   // after another girl takes over, the rest is hers unless it turns back to this one
  if (!cut || !keep.length) return null;
  target.text = keep.join('\n\n').trim();
  return cut;
}
function groupBlock(me) {
  const others = members().filter(c => c.file !== me.file);
  const g = cur.data;
  return `\n[Group scene]\n${S.user} is with ${members().map(c => c.name).join(', ')}.${g.scenario ? ' ' + g.scenario : ''}\nOthers present:\n` +
    others.map(c => `- ${c.name}: ${fill((c.data.personality || c.data.description || '').replace(/\s+/g, ' ')).slice(0, 350)}`).join('\n') +
    `\nWrite ONLY ${me.name}'s next reply: her words and her actions. Lines starting with another name were said by that person. ${me.name} reacts to everyone present and can agree or clash with the others, but NEVER writes what ${others.map(c => c.name.split(' ')[0]).join(' or ')} say or do (they answer in their own turn) and never writes ${S.user}'s words or actions.`;
}
function history(limitChars) {
  const out = []; let n = 0;
  for (let i = msgs.length - 1; i >= 0; i--) {
    const m = msgs[i]; if (m.streaming) continue;
    let t = fill(m.text || '');
    if (m.media?.some(x => x.kind === 'img')) t += ` *(${nameOf(m)} shares a picture: ${m.media.find(x => x.prompt)?.prompt || 'a photo'})*`;
    n += t.length; if (n > limitChars && out.length) break;
    if (isGroup()) { const mine = m.role !== 'user' && m.who && m.who === who().file; out.unshift(mine ? { role: 'assistant', content: t } : { role: 'user', content: `${nameOf(m)}: ${t}` }); }
    else out.unshift({ role: m.role === 'user' ? 'user' : 'assistant', content: t });
  }
  if (out[0]?.role === 'assistant') out.unshift({ role: 'user', content: `*${S.user} arrives.*` });
  return out;
}
async function waitForChat(target) {
  while (true) {
    const st = await fetch('/api/status').then(r => r.json()).catch(() => null);
    const k = st?.services?.kobold?.state;
    if (k !== 'paused' && k !== 'starting') return;
    const job = st.jobs?.[0];
    target.wait = k === 'paused' ? `⏸ ${who().name} will reply as soon as the GPU is free${job ? ' (' + jobLabel(job).replace(/ · [a-z +]+ paused, resumes after/, '') + ')' : ''}` : '⏳ Waking up the chat AI…';
    const b = $('#msgs').lastElementChild?.querySelector('.bub'); if (b) b.innerHTML = `<span class="waiting">${esc(target.wait)}</span>`;
    if (abortCtl.signal.aborted) throw Object.assign(new Error('aborted'), { name: 'AbortError' });
    await sleep(1500);
  }
}
// One streamed pass. Appends tokens to target.text and returns the finish reason ('stop' | 'length' | ...).
async function streamPass(target, messages, extra = {}) {
  const r = await fetch('/kobold/v1/chat/completions', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: abortCtl.signal,
    body: JSON.stringify({ messages, stream: true, max_tokens: window.MAX_OVERRIDE || (chatState?.mode === 'text' ? Math.min(+S.max, 220) : +S.max), temperature: +S.temp, top_p: 1, min_p: 0.05, rep_pen: 1.07, stop: [`\n${S.user}:`], nd_creative: true, ...extra })
  });
  if (!r.ok) { const j = await r.json().catch(() => ({})); throw new Error(j.message || 'Chat AI error (HTTP ' + r.status + ')'); }
  const reader = r.body.getReader(), dec = new TextDecoder(); let buf = '', finish = null, added = '';
  const bub = () => $('#msgs').querySelector(`.bub[data-mi="${msgs.indexOf(target)}"]`);
  while (true) {
    const { value, done } = await reader.read(); if (done) break;
    buf += dec.decode(value, { stream: true });
    const lines = buf.split('\n'); buf = lines.pop();
    for (const line of lines) {
      if (!line.startsWith('data:')) continue;
      const p = line.slice(5).trim(); if (p === '[DONE]') continue;
      try {
        const j = JSON.parse(p), c = j.choices?.[0];
        if (c?.finish_reason) finish = c.finish_reason;
        const d = c?.delta?.content ?? c?.text ?? '';
        if (d) { added += d; target.text += d; const b = bub(); if (b) { b.innerHTML = speakerHtml(target.text); $('#msgs').scrollTop = 1e9; } }
      } catch (e) {}
    }
  }
  return { finish, added };
}
// ---------- who says what: in adventures & group chats, "Name: line" becomes its own row with that character's face ----------
function knownSpeakers() {
  const map = new Map(), add = (name, card) => { if (!name) return; const n = name.trim(); map.set(n.toLowerCase(), { name: n, card }); const first = n.split(/\s+/)[0]; if (first.length > 2 && !map.has(first.toLowerCase())) map.set(first.toLowerCase(), { name: n, card }); };
  if (isAdventure()) {
    const w = typeof curWorld === 'function' ? curWorld() : null;
    (w?.npcs || []).forEach(n => add(n.name, n.file ? chars.find(c => c.file === n.file) : chars.find(c => c.name === n.name)));
    (R().party || []).forEach(p => add(p, chars.find(c => c.name.toLowerCase() === p.toLowerCase())));
  } else if (isGroup()) members().forEach(c => add(c.name, c));
  return map;
}
const SAY_RE = /^\s*\**\s*([A-Z][\w'’.\-]*(?:\s+[A-Z][\w'’.\-]*){0,3})\s*\**\s*:\s*(.+)$/;
function speakerHtml(text) {
  if (!cur || !(isAdventure() || isGroup())) return fmt(text);
  const names = knownSpeakers(); if (!names.size) return fmt(text);
  const out = []; let narr = [], last = null;
  const flush = () => { if (narr.length) { out.push({ narr: narr.join('\n') }); narr = []; } };
  for (const line of String(text || '').split('\n')) {
    const m = line.match(SAY_RE), hit = m && names.get(m[1].toLowerCase());
    if (hit) { flush(); if (last && last.who === hit.name) last.lines.push(m[2]); else { last = { who: hit.name, card: hit.card, lines: [m[2]] }; out.push(last); } }
    else { if (line.trim() || narr.length) narr.push(line); if (line.trim()) last = null; }
  }
  flush();
  if (!out.some(x => x.who)) return fmt(text);
  return out.map(x => x.narr != null ? (x.narr.trim() ? `<div class="narr">${fmt(x.narr.trim())}</div>` : '')
    : `<div class="say">${x.card?.avatar ? `<img src="${x.card.avatar}" data-zoom>` : `<div class="ini">${esc(x.who[0])}</div>`}<div><b>${esc(x.who)}</b><div class="sayb">${fmt(x.lines.join('\n'))}</div></div></div>`).join('');
}
// reasoning models may think out loud first: never show or keep that part
const stripThink = (t) => {
  let s = String(t || '').replace(/<think(?:ing)?>[\s\S]*?<\/think(?:ing)?>\s*/gi, '').replace(/<think(?:ing)?>[\s\S]*$/i, '');
  const m = s.match(/\[\s*mood\s*:\s*([a-z]+)[^\]\n]*\]/i); if (m) window.LAST_MOOD_TAG = { m: m[1].toLowerCase(), at: Date.now() };   // her own mood, read from her answer
  const th = s.match(/\[\s*thought\s*:\s*([^\]\n]{3,300})\]/i); if (th) window.LAST_THOUGHT = { t: th[1].trim(), at: Date.now() };   // what she privately thinks (Read her mind perk)
  return s.replace(/\s*\[(Keep in mind|Author'?s note)[^\]]*\]?/gi, '').replace(/\s*\[\s*(mood|thought)\s*:[^\]\n]*\]/gi, '').replace(/\s*\[\s*(?:m(?:o(?:o(?:d)?)?)?|t(?:h(?:o(?:u(?:g(?:h(?:t)?)?)?)?)?)?)\s*(?::[^\]\n]*)?$/i, '');
};
const looksFinished = (t) => /[.!?…"”*)~♡♥]\s*$/.test(t.trim());
// cont: an existing char message to keep writing (the ➜ button); otherwise a new reply.
async function streamReply(cont = null) {
  if (isGroup()) speaker = cont ? (charOf(cont) || who()) : (speaker || pickSpeaker());
  const target = cont || { role: 'char', text: '', who: isGroup() ? speaker.file : undefined };
  target.streaming = true;
  if (!cont) msgs.push(target);
  renderMsgs(); setBusy(true);
  abortCtl = new AbortController();
  try {
    if (pendingState) { target.wait = 'Thinking…'; renderMsgs(); try { await pendingState; } catch (e) {} }
    await waitForChat(target); target.wait = null;
    const MAX_PASSES = cont || window.MAX_OVERRIDE ? 1 : 3;    // a new reply may auto-continue twice if it got cut off
    for (let pass = 0; pass < MAX_PASSES; pass++) {
      const sys = systemPrompt();
      const budget = Math.min(+S.ctx, Math.max(3000, ((window.MODEL_CTX || 16384) - +S.max - 200) * 3.2 - sys.length));   // fit the model's context
      const base = [{ role: 'system', content: sys }, ...history(budget)];
      if (isAdventure() && base[base.length - 1]?.role === 'user') { const l = base[base.length - 1]; base[base.length - 1] = { ...l, content: l.content + (/^[⚔🎲]/u.test(l.content) ? '\n\n(GM: narrate EXACTLY this dice result: a success works, a FAIL fails with a real consequence (suspicion, a cost, an alarm, a fight, an injury). A hit lands, a miss misses.)' : '\n\n(GM: these are only his attempts and words, not facts; people react on their own terms.)') + '\n\n(GM: if the game changed — quest taken/finished, item or gold gained/spent, foe attacks, risky action, damage — end your reply with the matching [[tags]] on the last line.)' }; }
      const continuing = target.text.trim().length > 0;
      const before = target.text;
      const messages = continuing ? [...base, { role: 'assistant', content: before.trimEnd() }] : base;
      const { finish, added } = await streamPass(target, messages, continuing ? { continue_assistant_turn: true } : {});
      if (continuing && added && /\S$/.test(before) && /^[A-Za-z"*]/.test(added) && /[.!?…"*]$/.test(before)) target.text = before + ' ' + added;
      if (continuing) {   // guard: if the model started a fresh reply instead of continuing, throw that part away
        const head = before.trim().slice(0, 40);
        if (head.length > 20 && added.trim().startsWith(head)) { target.text = before; break; }
        if (!added.trim()) {
          target.text = before;
          if (!cont) break;
          // ➜ on a finished-looking reply: ask for more, as a new paragraph
          target.text = before.trimEnd() + '\n\n';
          const more = await streamPass(target, [...base, { role: 'assistant', content: before.trimEnd() }, { role: 'user', content: `(OOC: keep going. Continue ${who().name}'s reply with what happens next, without repeating anything and without writing ${S.user}'s actions.)` }]);
          if (!more.added.trim()) target.text = before;
          break;
        }
      }
      if (finish !== 'length' || cont) break;
      if (looksFinished(target.text) && pass > 0) break;
    }
  } catch (e) {
    if (e.name !== 'AbortError') target.text += (target.text ? '\n\n' : '') + `⚠️ ${e.message}`;
  } finally {
    target.streaming = false; target.text = stripThink(target.text).trim();
    if (window.MAX_OVERRIDE && !looksFinished(target.text)) { const k = Math.max(target.text.lastIndexOf('. '), target.text.lastIndexOf('." '), target.text.lastIndexOf('!'), target.text.lastIndexOf('.\n')); if (k > 40) target.text = target.text.slice(0, k + 1).trim(); }
    if (target.who) { const c = charOf(target); if (c) { const re = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); target.text = target.text.replace(new RegExp(`^\\**(${re(c.name)}|${re(c.name.split(' ')[0])})\\**\\s*:\\s*`, 'i'), ''); } }
    let nextUp = null; if (isGroup() && target.who && target.text && !cont) nextUp = groupSplit(target);
    if (!target.text) msgs.splice(msgs.indexOf(target), 1);
    setBusy(false); renderMsgs(); saveChat();
    if (!cont && msgs.includes(target)) afterReply(target);
    speaker = null; renderGroupBar();
    if (nextUp && !window.__grpFollow) { window.__grpFollow = true; speaker = nextUp; setTimeout(() => streamReply().finally(() => { window.__grpFollow = false; }), 300); }   // the girl the model wrote for answers in her own turn, with her own prompt
    if (!cont && target.text && !target.text.startsWith('⚠️') && voiceOn() && S.autoSpeak && voiceFor(cur)) speak(target.text, voiceFor(cur), $('#msgs').lastElementChild?.querySelector('.speakbtn'), S.voiceLen === 'short');
  }
}
// GPU-safe: leave the card a short breather between back-to-back AI jobs (world generation runs 5-7 in a row)
let llmLastEnd = 0;
async function llmOnce(system, user, max = 160, temp = 0.5) {
  if (window.GPU_SAFE !== false) { const wait = llmLastEnd + 2500 - Date.now(); if (wait > 0) await new Promise(r => setTimeout(r, wait)); }
  try { return await llmOnce0(system, user, max, temp); } finally { llmLastEnd = Date.now(); }
}
async function llmOnce0(system, user, max, temp) {
  const r = await fetch('/kobold/v1/chat/completions', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ messages: [{ role: 'system', content: system }, { role: 'user', content: user }], max_tokens: max, temperature: temp }) });
  if (r.status === 503) throw Object.assign(new Error('paused'), { paused: true });
  if (!r.ok) throw new Error('The chat AI is not running');
  const j = await r.json();
  return stripThink(j.choices?.[0]?.message?.content || '').trim();
}

// ---------- ComfyUI ----------
async function jobRun(kind, workflow, onUpdate) {
  if (S.askPrompt && workflow?.['6']?.inputs?.text != null && typeof reviewPrompt === 'function') await reviewPrompt(workflow);   // let me edit it first
  const where = { char: (typeof PHONE !== 'undefined' && PHONE.open && PHONE.file) || cur?.file || null, chat: typeof curChat !== 'undefined' ? curChat : null, place: typeof PHONE !== 'undefined' && PHONE.open ? (PHONE.view === 'social' ? 'glimmer' : 'phone') : (cur ? 'chat' : 'make') };
  const r = await fetch('/api/jobs', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind, workflow, where, label: window.JOB_LABEL || null }) });
  let j = await r.json(); if (!r.ok) throw new Error(j.error || 'Could not queue job');
  while (true) {
    onUpdate?.(jobLabel(j));
    if (j.state === 'done') return j.outputs || [];
    if (j.state === 'error') throw new Error(j.error);
    await sleep(1200);
    j = await fetch('/api/jobs/' + j.id).then(r => r.json());
  }
}
function jobLabel(j) {
  const icon = j.kind === 'video' ? '🎬' : '🎨';
  if (j.state === 'queued') return `${icon} Waiting in queue (#${j.position})…`;
  const steps = j.steps ? ` ${j.step}/${j.steps}` : '';
  const t = j.elapsed >= 60 ? `${Math.floor(j.elapsed / 60)}m ${j.elapsed % 60}s` : `${j.elapsed}s`;
  const pz = (j.paused || []).map(n => ({ kobold: 'chat', tts: 'voice' }[n])).filter(Boolean);
  return `${icon} ${j.phase}${steps} · ${t}${pz.length ? ` · ${pz.join(' + ')} paused, resumes after` : ''}`;
}
// ---------- image styles ----------
let STY = [{ id: 'anime', name: 'Anime', model: 'Animagine XL 4.0', file: 'animagine-xl-4.0-opt.safetensors', installed: true, builtin: true, cfg: 5, steps: 28, sampler: 'euler_ancestral', scheduler: 'normal', clipSkip: 1 }];
let styleFree = null;
async function loadStyles() {
  try { const j = await fetch('/api/styles').then(r => r.json()); if (j.styles?.length) { STY = j.styles; styleFree = j.freeGB; } } catch (e) {}
  renderStyles(); return STY;
}
const styleById = (id) => STY.find(x => x.id === id && x.installed) || STY[0];
// the picked model's own prompting guide (from its model page), handed to the AI whenever it writes picture tags
const modelGuide = (id) => { const st = STY.find(x => x.id === (id || S.style)); return st?.guide ? `\nPICTURE MODEL: ${st.model}. ${st.guide}` : ''; };
const stylePos = (id) => id === 'anime' ? S.imgPos : (S.styleP?.[id]?.pos ?? STY.find(x => x.id === id)?.pos ?? S.imgPos);
const styleNeg = (id) => id === 'anime' ? S.imgNeg : (S.styleP?.[id]?.neg ?? STY.find(x => x.id === id)?.neg ?? S.imgNeg);
function setStyleP(id, key, v) { if (id === 'anime') S[key === 'pos' ? 'imgPos' : 'imgNeg'] = v; else { S.styleP = S.styleP || {}; S.styleP[id] = { pos: stylePos(id), neg: styleNeg(id), ...(S.styleP[id] || {}), [key]: v }; } saveSettings(); }
function preferredStyle(ctx) { const id = (ctx === 'chat' && cur && S.charStyle?.[cur.file]) || S.style || 'anime'; return styleById(id).id; }
async function checkpoints() { return STY.filter(x => x.installed).map(x => x.file); }
// the art rules for what is open right now: the story's art bible, else the world's, else none
function currentArt() {
  try {
    const nd = cur?.data?.extensions?.nightdeck || {}, sid = nd.story || nd.rpg?.story, wid = nd.world || nd.rpg?.world;
    if (sid && typeof STORYP !== 'undefined' && STORYP[sid]?.art) return STORYP[sid].art;
    if (wid && typeof WCACHE !== 'undefined' && WCACHE[wid]?.art) return WCACHE[wid].art;
  } catch (e) {}
  return null;
}
// the picture recipe (shot, light, hi-res, add-ons, tune, VAE) lives in picwf.js: the server uses the same file for story art
// quality: 'auto' = hi-res for pictures of people (not backgrounds), 'high' = everything, 'fast' = one pass
let PICQ = 'auto', PICSPEED = false; fetch('/api/picquality').then(r => r.json()).then(j => { PICQ = j.q || 'auto'; PICSPEED = !!j.speed; }).catch(() => {});
function sdxlWF(pos, neg, w, h, styleId, extra = {}) {
  const st = styleById(styleId);
  const art = extra.art === false ? null : (extra.art || currentArt());
  if (art) { const kind = /no humans|scenery/.test(pos) ? 'place' : 'person'; const add = artPos(art, kind); if (add) pos += ', ' + add; if (art.avoid) neg += ', ' + art.avoid; }
  if (st.id === 'anime') {   // Animagine XL 4.0: '1girl, ..., everything else', quality tags at the END (official guide)
    const q = stylePos('anime'); if (q && pos.startsWith(q)) pos = pos.slice(q.length).replace(/^\s*,\s*/, '') + ', ' + q;
    const lead = pos.match(/\b(1girl|1boy|2girls|multiple girls)\b/); if (lead && lead.index > 0) pos = lead[1] + ', ' + pos.replace(new RegExp('\\b' + lead[1] + '\\b,?\\s*'), '');
  }
  if (!/\badult\b/i.test(pos)) pos += ', adult';
  if (!/no humans|scenery/.test(pos) && typeof LOOK_NEG !== 'undefined' && !neg.includes('loli')) neg += ', ' + LOOK_NEG;   // never childlike, fewer broken hands
  const clip = st.clipSkip > 1 ? ['10', 0] : ['4', 1];
  const wf = {
    '4': { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: st.file } },
    '5': { class_type: 'EmptyLatentImage', inputs: { width: w, height: h, batch_size: 1 } },
    '6': { class_type: 'CLIPTextEncode', inputs: { text: pos, clip } },
    '7': { class_type: 'CLIPTextEncode', inputs: { text: `${neg}, ${SAFE_NEG}`, clip } },
    '3': { class_type: 'KSampler', inputs: { seed: Math.floor(Math.random() * 1e15), steps: st.steps || 28, cfg: st.cfg || 5, sampler_name: st.sampler || 'euler_ancestral', scheduler: st.scheduler || 'normal', denoise: 1, model: ['4', 0], positive: ['6', 0], negative: ['7', 0], latent_image: ['5', 0] } },
    '8': { class_type: 'VAEDecode', inputs: { samples: ['3', 0], vae: ['4', 2] } },
    '9': { class_type: 'SaveImage', inputs: { filename_prefix: 'nighthub/img', images: ['8', 0] } },
  };
  if (st.clipSkip > 1) wf['10'] = { class_type: 'CLIPSetLastLayer', inputs: { stop_at_clip_layer: -st.clipSkip, clip: ['4', 1] } };
  if (extra.face) {   // IP-Adapter face reference (her avatar)
    const noobIP = st.id === 'noob' && typeof addonOk === 'function' && addonOk('facenoob');   // NoobAI's own IP-Adapter (bigG vision): locks faces far better on that model
    wf['20'] = { class_type: 'IPAdapterModelLoader', inputs: { ipadapter_file: noobIP ? 'noobIPAMARK1_mark1.safetensors' : 'ip-adapter-plus-face_sdxl_vit-h.safetensors' } };
    wf['21'] = { class_type: 'CLIPVisionLoader', inputs: { clip_name: noobIP ? 'CLIP-ViT-bigG-14-laion2B-39B-b160k.safetensors' : 'CLIP-ViT-H-14-laion2B-s32B-b79K.safetensors' } };
    wf['22'] = { class_type: 'LoadImage', inputs: { image: extra.face } };
    wf['23'] = { class_type: 'IPAdapterAdvanced', inputs: { model: ['4', 0], ipadapter: ['20', 0], image: ['22', 0], clip_vision: ['21', 0], weight: extra.faceWeight ?? 0.6, weight_type: 'linear', combine_embeds: 'concat', start_at: 0, end_at: extra.faceEnd ?? 1, embeds_scaling: 'V only' } };
    wf['3'].inputs.model = ['23', 0];
  }
  if (!extra.noFix && typeof addonOk === 'function' && addonOk('facefix') && !/no humans|scenery/.test(pos)) {   // face detailer pass
    wf['30'] = { class_type: 'NDFaceCrop', inputs: { image: ['8', 0], padding: 1.9, size: 1024 } };
    wf['31'] = { class_type: 'VAEEncode', inputs: { pixels: ['30', 0], vae: ['4', 2] } };
    wf['32'] = { class_type: 'KSampler', inputs: { seed: Math.floor(Math.random() * 1e15), steps: 20, cfg: st.cfg || 5, sampler_name: st.sampler || 'euler_ancestral', scheduler: st.scheduler || 'normal', denoise: 0.38, model: wf['3'].inputs.model, positive: ['6', 0], negative: ['7', 0], latent_image: ['31', 0] } };
    wf['33'] = { class_type: 'VAEDecode', inputs: { samples: ['32', 0], vae: ['4', 2] } };
    wf['34'] = { class_type: 'NDFacePaste', inputs: { image: ['8', 0], face: ['33', 0], box: ['30', 1], feather: 0.14 } };
    wf['9'].inputs.images = ['34', 0];
    // full-body shots: lock her face ONLY in the close-up face pass (a small face + face lock on the whole canvas makes extra heads and odd poses)
    if (extra.faceDetailOnly && wf['23']) { wf['3'].inputs.model = ['4', 0]; wf['32'].inputs.model = ['23', 0]; wf['32'].inputs.denoise = 0.5; wf['23'].inputs.weight = 0.8; wf['23'].inputs.end_at = 1; }
  }
  const ready = (id) => typeof addonOk === 'function' && addonOk(id);
  const fast = applyFx(wf, st, { speed: extra.speed ?? PICSPEED, styleRef: extra.styleRef, styleWeight: extra.styleWeight, pose: extra.pose, poseW: extra.poseW, detail: extra.detail, detailW: extra.detailW, negemb: extra.negemb }, ready);
  const shot = shotOf(pos); if (!fast) tuneShot(wf, shot); portraitLight(wf, shot);
  userTune(wf, extra);
  const q = extra.quality || PICQ;
  if (extra.hires !== false && (q === 'high' || (q === 'auto' && shot !== 'place'))) hiresPass(wf, false);
  applyVae(wf, ready, extra.vaefix ?? st.fx?.vaefix ?? true);
  return wf;
}
function styleOptions(sel) {
  return STY.map(x => `<option value="${x.id}" ${x.id === sel ? 'selected' : ''} ${x.installed ? '' : 'disabled'}>${esc(x.name)}${x.installed ? '' : ' (not installed)'}</option>`).join('');
}
function renderStyles() {
  const box = $('#styleList'); if (box) {
    box.innerHTML = STY.map(x => {
      const d = x.dl;
      const right = x.installed ? `<span class="pill ok">✓ installed</span>`
        : d?.state === 'downloading' ? `<div class="pbar"><i style="width:${(d.progress * 100).toFixed(1)}%"></i></div><small>${d.gotGB} / ${x.gb} GB</small>`
        : `<button class="primary sm" data-sinst="${x.id}">⬇ Install · ${x.gb} GB</button>${d?.state === 'error' ? `<small class="err">${esc(d.error)}</small>` : ''}`;
      const arts = typeof bestFor === 'function' ? bestFor(x.id).map(a => a.name) : [], fxOn = Object.entries(x.fx || {}).filter(([k, v]) => v === true).map(([k]) => ({ detail: 'Detail LoRA', negemb: 'negative embeddings', vaefix: 'fixed VAE' }[k])).filter(Boolean);
      return `<div class="stylerow"><div><b>${esc(x.name)}</b> <small>${esc(x.model)}</small><p class="hint">${esc(x.desc || '')}</p>
        <details class="stylemore"><summary>Recommended</summary>${arts.length ? `<p class="hint"><b>Art styles:</b> ${esc(arts.join(', '))}</p>` : ''}<p class="hint"><b>Prompt starts with:</b> ${esc(x.pos || stylePos(x.id) || '')}</p>
          <p class="hint"><b>Settings:</b> ${esc(x.sampler || 'euler_ancestral')}${x.scheduler && x.scheduler !== 'normal' ? ' ' + esc(x.scheduler) : ''}, ${x.steps || 28} steps, CFG ${x.cfg ?? 5}${x.clipSkip > 1 ? ', clip skip ' + x.clipSkip : ''}</p>
          <p class="hint"><b>Add-ons used automatically:</b> ${fxOn.length ? esc(fxOn.join(', ')) : 'none'}${x.fxNote ? ' (' + esc(x.fxNote) + ')' : ''}</p>${x.guide ? `<p class="hint"><b>How to prompt it:</b> ${esc(x.guide)}</p>` : ''}</details></div><div class="sr">${right}</div></div>`;
    }).join('') + (styleFree != null ? `<p class="hint">Free disk space: ${styleFree} GB</p>` : '');
    box.querySelectorAll('[data-sinst]').forEach(b => b.onclick = async () => {
      b.disabled = true; b.textContent = 'Starting…';
      const j = await fetch('/api/styles/install', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: b.dataset.sinst }) }).then(r => r.json()).catch(e => ({ error: e.message }));
      if (j.error) toast(j.error); loadStyles();
    });
  }
  const def = $('#setStyle'); if (def) { def.innerHTML = styleOptions(styleById(S.style).id); def.onchange = () => { S.style = def.value; saveSettings(); }; }
  const st = null; if (st) { st.innerHTML = styleOptions(styleById(S.style).id); st.onchange = () => { S.style = st.value; saveSettings(); renderStyles(); }; }
  const pe = $('#setPromptStyle'); if (pe) { const v = pe.value || 'anime'; pe.innerHTML = STY.map(x => `<option value="${x.id}">${esc(x.name)}</option>`).join(''); pe.value = v; }
}
setInterval(() => { if (STY.some(x => x.dl?.state === 'downloading')) loadStyles(); }, 3000);
async function uploadToComfy(url, name = `nighthub_${Date.now()}.png`) {
  const blob = await fetch(url).then(r => r.blob());
  const fd = new FormData(); fd.append('image', blob, name); fd.append('overwrite', 'true');
  const up = await fetch('/comfy/upload/image', { method: 'POST', body: fd }).then(r => r.json());
  return { name: up.subfolder ? `${up.subfolder}/${up.name}` : up.name, blob };
}
// Wan 2.2 14B image-to-video (GGUF) with the Lightning 4-step LoRAs: high-noise expert for the first 2 steps, low-noise for the last 2
async function wan14Workflow(imageUrl, o) {
  const { name, blob } = await uploadToComfy(imageUrl);
  const bmp = await createImageBitmap(blob), r16 = (v) => Math.max(16, Math.round(v / 16) * 16);
  const scale = o.res / Math.min(bmp.width, bmp.height), w = r16(bmp.width * scale), h = r16(bmp.height * scale);
  const len = Math.min(81, Math.max(17, Math.round(((o.frames || 73) - 1) / 4) * 4 + 1));   // 16 fps, 4n+1 frames
  const smooth = o.smooth && addonOk('rife');
  const wf = {
    '1': { class_type: 'UnetLoaderGGUF', inputs: { unet_name: 'Wan2.2-I2V-A14B-HighNoise-Q4_K_S.gguf' } },
    '2': { class_type: 'UnetLoaderGGUF', inputs: { unet_name: 'Wan2.2-I2V-A14B-LowNoise-Q4_K_S.gguf' } },
    '3': { class_type: 'LoraLoaderModelOnly', inputs: { model: ['1', 0], lora_name: 'wan22_i2v_lightning_high.safetensors', strength_model: 1 } },
    '4': { class_type: 'LoraLoaderModelOnly', inputs: { model: ['2', 0], lora_name: 'wan22_i2v_lightning_low.safetensors', strength_model: 1 } },
    '5': { class_type: 'ModelSamplingSD3', inputs: { model: ['3', 0], shift: o.shift || 5 } },
    '6': { class_type: 'ModelSamplingSD3', inputs: { model: ['4', 0], shift: o.shift || 5 } },
    '7': { class_type: 'CLIPLoader', inputs: { clip_name: 'umt5_xxl_fp8_e4m3fn_scaled.safetensors', type: 'wan', device: 'default' } },
    '8': { class_type: 'CLIPTextEncode', inputs: { text: o.pos, clip: ['7', 0] } },
    '9': { class_type: 'CLIPTextEncode', inputs: { text: `${o.neg}, ${SAFE_NEG}`, clip: ['7', 0] } },
    '10': { class_type: 'VAELoader', inputs: { vae_name: 'wan_2.1_vae.safetensors' } },
    '13': { class_type: 'LoadImage', inputs: { image: name } },
    '14': { class_type: 'WanImageToVideo', inputs: { positive: ['8', 0], negative: ['9', 0], vae: ['10', 0], width: w, height: h, length: len, batch_size: 1, start_image: ['13', 0] } },
    '15': { class_type: 'KSamplerAdvanced', inputs: { model: ['5', 0], add_noise: 'enable', noise_seed: o.seed != null ? Math.floor(o.seed) : Math.floor(Math.random() * 1e15), steps: 4, cfg: 1, sampler_name: 'euler', scheduler: 'simple', positive: ['14', 0], negative: ['14', 1], latent_image: ['14', 2], start_at_step: 0, end_at_step: 2, return_with_leftover_noise: 'enable' } },
    '16': { class_type: 'KSamplerAdvanced', inputs: { model: ['6', 0], add_noise: 'disable', noise_seed: 0, steps: 4, cfg: 1, sampler_name: 'euler', scheduler: 'simple', positive: ['14', 0], negative: ['14', 1], latent_image: ['15', 0], start_at_step: 2, end_at_step: 10000, return_with_leftover_noise: 'disable' } },
    '17': { class_type: 'VAEDecode', inputs: { samples: ['16', 0], vae: ['10', 0] } },
  };
  let out = ['17', 0], fps = 16;
  if (smooth) { wf['30'] = { class_type: 'FrameInterpolationModelLoader', inputs: { model_name: 'rife_v4.26.safetensors' } }; wf['31'] = { class_type: 'FrameInterpolate', inputs: { interp_model: ['30', 0], images: out, multiplier: 2 } }; out = ['31', 0]; fps = 32; }
  wf['11'] = { class_type: 'CreateVideo', inputs: { images: out, fps } };
  wf['12'] = { class_type: 'SaveVideo', inputs: { video: ['11', 0], filename_prefix: 'nighthub/video', format: 'auto', codec: 'auto' } };
  return wf;
}
// o: {pos, neg, frames, res, clips, turbo, smooth}
async function wanWorkflow(imageUrl, o) {
  if (o.hq && typeof addonOk === 'function' && addonOk('wan14')) return wan14Workflow(imageUrl, o);
  const { name, blob } = await uploadToComfy(imageUrl);
  const bmp = await createImageBitmap(blob);
  const r32 = (v) => Math.max(32, Math.round(v / 32) * 32);
  const scale = o.res / Math.min(bmp.width, bmp.height);
  const w = r32(bmp.width * scale), h = r32(bmp.height * scale);
  const turbo = o.turbo && addonOk('turbo'), smooth = o.smooth && addonOk('rife'), fastDec = o.fastDecode !== false && addonOk('fastvae');
  const wf = {
    '1': { class_type: 'UNETLoader', inputs: { unet_name: 'wan2.2_ti2v_5B_fp16.safetensors', weight_dtype: 'default' } },
    '2': { class_type: 'CLIPLoader', inputs: { clip_name: 'umt5_xxl_fp8_e4m3fn_scaled.safetensors', type: 'wan', device: 'default' } },
    '3': { class_type: 'VAELoader', inputs: { vae_name: 'wan2.2_vae.safetensors' } },
    '4': { class_type: 'ModelSamplingSD3', inputs: { shift: o.shift || 8, model: turbo ? ['13', 0] : ['1', 0] } },
    '5': { class_type: 'CLIPTextEncode', inputs: { text: o.pos, clip: ['2', 0] } },
    '6': { class_type: 'CLIPTextEncode', inputs: { text: `${o.neg}, ${SAFE_NEG}`, clip: ['2', 0] } },
    '7': { class_type: 'LoadImage', inputs: { image: name } },
  };
  if (turbo) wf['13'] = { class_type: 'LoraLoaderModelOnly', inputs: { model: ['1', 0], lora_name: 'Wan22_TI2V_5B_Turbo_lora_rank_64_fp16.safetensors', strength_model: 1 } };
  const samp = turbo ? { steps: 4, cfg: 1, sampler_name: 'euler', scheduler: 'simple' } : { steps: 20, cfg: 5, sampler_name: 'uni_pc', scheduler: 'simple' };
  if (o.steps) samp.steps = Math.max(2, Math.min(40, Math.round(o.steps))); if (o.cfg) samp.cfg = Math.max(1, Math.min(10, o.cfg));
  const seed0 = o.seed != null ? Math.floor(o.seed) : Math.floor(Math.random() * 1e15);
  let prevImages = null, start = ['7', 0], id = 100;
  const clips = Math.max(1, o.clips || 1);
  for (let c = 0; c < clips; c++) {   // longer videos: each clip starts from the last frame of the one before
    const L = `${id++}`, K = `${id++}`, D = `${id++}`;
    wf[L] = { class_type: 'Wan22ImageToVideoLatent', inputs: { vae: ['3', 0], width: w, height: h, length: o.frames, batch_size: 1, start_image: start } };
    wf[K] = { class_type: 'KSampler', inputs: { seed: seed0 + c, ...samp, denoise: 1, model: ['4', 0], positive: ['5', 0], negative: ['6', 0], latent_image: [L, 0] } };
    wf[D] = fastDec ? { class_type: 'NDFastVideoDecode', inputs: { samples: [K, 0], model_name: 'lighttaew2_2_v2.safetensors' } }
      : { class_type: 'VAEDecode', inputs: { samples: [K, 0], vae: ['3', 0] } };
    if (!prevImages) prevImages = [D, 0];
    else {
      const T = `${id++}`, B = `${id++}`;
      wf[T] = { class_type: 'ImageFromBatch', inputs: { image: [D, 0], batch_index: 1, length: o.frames - 1 } };   // drop the repeated first frame
      wf[B] = { class_type: 'ImageBatch', inputs: { image1: prevImages, image2: [T, 0] } };
      prevImages = [B, 0];
    }
    if (c < clips - 1) { const F = `${id++}`; wf[F] = { class_type: 'ImageFromBatch', inputs: { image: [D, 0], batch_index: o.frames - 1, length: 1 } }; start = [F, 0]; }
  }
  let out = prevImages, fps = 24;
  if (smooth) {
    wf['30'] = { class_type: 'FrameInterpolationModelLoader', inputs: { model_name: 'rife_v4.26.safetensors' } };
    wf['31'] = { class_type: 'FrameInterpolate', inputs: { interp_model: ['30', 0], images: prevImages, multiplier: 2 } };
    out = ['31', 0]; fps = 48;
  }
  wf['11'] = { class_type: 'CreateVideo', inputs: { images: out, fps } };
  wf['12'] = { class_type: 'SaveVideo', inputs: { video: ['11', 0], filename_prefix: 'nighthub/video', format: 'auto', codec: 'auto' } };
  return wf;
}
async function addToGallery(items, char = null) {
  const list = items.filter(x => x && (x.kind === 'img' || x.kind === 'vid')).map(x => ({ ...x, char: x.char ?? char, t: Date.now() }));
  if (!list.length) return renderGallery();
  try { const j = await fetch('/api/gallery', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ items: list }) }).then(r => r.json());
    const jobs = gallery.filter(x => x.kind === 'job'); gallery = [...jobs, ...(j.added || []), ...gallery.filter(x => x.kind !== 'job')]; }
  catch (e) { gallery.unshift(...list); }
  renderGallery();
}

// ---------- generation dialog (edit prompts + AI options) ----------
function sceneText() {
  if (!cur) return '';
  return msgs.filter(m => !m.streaming).slice(-4).map(m => `${nameOf(m)}: ${fill(m.text || '').slice(0, 600)}`).join('\n');
}
async function aiOptions(kind, ctx, base) {
  const pc = cur ? who() : null;
  const appearance = pc ? fill(pc.data.description).slice(0, 900) : '';
  const extra = pc ? await charTags(pc) : '';
  const outfitT = pc && typeof currentOutfit === 'function' ? currentOutfit(pc)?.tags : null;
  let ask;
  if (kind === 'video') ask = `Image being animated: ${base}\n${pc ? `Character: ${pc.name}\nRecent scene:\n${sceneText()}` : ''}\n\nSuggest 4 different short video motions (3-5 seconds) for this image that fit the moment. Return JSON: {"options":[{"title":"2-4 words","prompt":"one sentence describing natural motion, expression change and camera movement"}]}`;
  else if (ctx === 'chat') ask = `Character: ${pc.name}\nAppearance: ${appearance}\n${extra ? 'Her usual tags: ' + extra + '\n' : ''}${outfitT ? 'She is currently wearing (use these clothing tags unless the scene says otherwise): ' + outfitT + '\n' : ''}Recent scene:\n${sceneText()}\n\nSuggest 4 different pictures of ${pc.name} in THIS exact moment of the story: e.g. a close-up portrait, a full-body shot, a point-of-view shot, a wide shot with the setting. Return JSON: {"options":[{"title":"2-4 words","prompt":"25-40 Danbooru tags: 1girl, solo, hair, eyes, outfit, expression, pose, setting, lighting, camera angle"}]}`;
  else ask = `${pc && ctx !== 'studio' ? `Character: ${pc.name}\nAppearance: ${appearance}\n` : ''}Base prompt: ${base || '(none: invent)'}\n\nSuggest 4 distinct variations (different poses, framing, mood, lighting or setting) for an anime image model. Return JSON: {"options":[{"title":"2-4 words","prompt":"25-40 Danbooru tags"}]}`;
  const r = await fetch('/kobold/v1/chat/completions', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
    messages: [{ role: 'system', content: 'You are a visual director for an anime image and video generator. All characters are adults. Reply with one valid JSON object only.' + (kind === 'video' ? '\nVIDEO MODEL: Wan 2.2 image-to-video. Describe the motion in plain sentences: what she does (one clear action), how the camera moves (slow push in, pan, static), and small natural details (hair moving in the wind, blinking, breathing). Keep it to one shot of 3-5 seconds; no scene changes.' : modelGuide(preferredStyle(ctx))) }, { role: 'user', content: ask }], max_tokens: 900, temperature: 0.8 }) });
  if (r.status === 503) throw new Error('Chat AI is paused for a GPU job');
  if (!r.ok) throw new Error('Chat AI unavailable');
  const t = (await r.json()).choices?.[0]?.message?.content || '';
  const j = JSON.parse(t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1));
  return (j.options || []).filter(o => o?.prompt).slice(0, 4).map(o => ({ title: String(o.title || 'Option'), prompt: String(o.prompt).replace(/_/g, ' ').trim() }));
}
// ---------- 🧩 the add-on panel: used by every picture dialog (new picture, redo, Glimmer / phone photos) ----------
const SAMPLERS = ['euler', 'euler_ancestral', 'dpmpp_2m', 'dpmpp_2m_sde', 'dpmpp_sde', 'dpmpp_3m_sde', 'dpmpp_2s_ancestral', 'uni_pc', 'ddim', 'lcm'];
const SCHEDULERS = ['normal', 'karras', 'exponential', 'sgm_uniform', 'simple', 'beta'];
function fxPanelHtml(id = 'fxP') {
  return `<details class="gdfx" id="${id}"><summary>🧩 Add-ons for this picture <small class="hint fxsum"></small></summary><div class="fxbox"></div>
    <div class="gdrefs"><div><b>🕺 Pose from</b> <small class="hint">${addonOk('pose') ? 'tap a picture' : '(install "Pose from a picture" in Settings)'}</small><div class="gdpick" data-ref="pose"></div></div>
    <div><b>🎨 Style from</b> <small class="hint">${addonOk('styleref') ? 'tap a picture' : '(install "Style from a picture" in Settings)'}</small><div class="gdpick" data-ref="style"></div></div></div>
    <details class="gdtune"><summary>⚙️ Fine-tune <small class="hint">(blank = recommended for this model)</small></summary><div class="tunegrid">
      <label>Quality <select data-t="quality"><option value="">Your setting (${PICQ})</option><option value="high">High: hi-res pass</option><option value="auto">Auto</option><option value="fast">Fast: one pass</option></select></label>
      <label>Steps <input type="number" data-t="steps" min="1" max="80" step="1"></label>
      <label>CFG <input type="number" data-t="cfg" min="0.5" max="20" step="0.5"></label>
      <label>Sampler <select data-t="sampler"><option value="">Recommended</option>${SAMPLERS.map(x => `<option>${x}</option>`).join('')}</select></label>
      <label>Scheduler <select data-t="scheduler"><option value="">Recommended</option>${SCHEDULERS.map(x => `<option>${x}</option>`).join('')}</select></label>
      <label>Seed <input type="number" data-t="seed" min="0" placeholder="random"></label>
      <label>Detail strength <input type="number" data-t="detailW" min="-3" max="3" step="0.1"></label>
      <label>Face-lock strength <input type="number" data-t="faceWeight" min="0" max="1.2" step="0.05" placeholder="0.6"></label>
      <label>Face redraw <input type="number" data-t="fixDenoise" min="0" max="0.8" step="0.02" placeholder="0.38"></label>
      <label>Pose strength <input type="number" data-t="poseW" min="0" max="2" step="0.05" placeholder="0.85"></label>
      <label>Style strength <input type="number" data-t="styleWeight" min="0" max="2" step="0.05" placeholder="0.8"></label>
      <label class="switch"><input type="checkbox" data-t="faceFix" checked><span></span> Face fix pass</label>
    </div><p class="hint">Same seed + same settings = the same picture, so you can change one thing at a time. Face redraw: higher = a cleaner face that may drift from the body's style.</p></details></details>`;
}
function fxPanel(root, getStyle) {
  const FXL = [['speed', '⚡ Speed LoRA', 'speed'], ['detail', '✨ Detail LoRA', 'detail'], ['negemb', '🧹 Negative embeddings', 'negemb'], ['vaefix', '🧩 Fixed VAE', 'vaefix']];
  const refs = { pose: null, style: null }; if (!root) return { render() {}, fx: () => ({}), refs };
  const q = (k) => root.querySelector(`[data-gfx="${k}"]`);
  const sum = () => { root.querySelector('.fxsum').textContent = FXL.filter(([k, , a]) => addonOk(a) && q(k)?.checked).map(([, l]) => l.split(' ')[0]).join(' ') || 'none'; };
  const render = () => { const st = styleById(getStyle()), rec = { ...(st.fx || {}), speed: PICSPEED && (st.steps || 28) > 12 };
    root.querySelector('.fxbox').innerHTML = FXL.map(([k, label, add]) => `<label class="switch"><input type="checkbox" data-gfx="${k}" ${addonOk(add) ? '' : 'disabled'} ${addonOk(add) && (rec[k] ?? (k !== 'speed')) ? 'checked' : ''}><span></span> ${label}${addonOk(add) ? '' : ' <small>(not installed)</small>'}</label>`).join('') +
      `<p class="hint">Ticked = recommended for ${esc(st.name)}${st.fxNote ? ': ' + esc(st.fxNote) : ''}. Changes apply to this picture only.</p>`;
    const t = (k) => root.querySelector(`[data-t="${k}"]`);   // show this model's own numbers as the blank defaults
    if (t('steps')) { t('steps').placeholder = st.steps || 28; t('cfg').placeholder = st.cfg || 5; t('detailW').placeholder = st.fx?.detailW ?? (st.realism ? 1 : 0.5);
      t('sampler').options[0].text = `Recommended (${st.sampler || 'euler_ancestral'})`; t('scheduler').options[0].text = `Recommended (${st.scheduler || 'normal'})`; }
    root.querySelectorAll('.fxbox input').forEach(i => i.onchange = sum); sum(); };
  let pics = (typeof gallery !== 'undefined' ? gallery : []).filter(x => x.kind === 'img' && x.url).slice(0, 24);
  const fill = () => root.querySelectorAll('.gdpick').forEach(p => { const k = p.dataset.ref, ok = addonOk(k === 'pose' ? 'pose' : 'styleref');
    p.innerHTML = ok ? (pics.length ? pics.map((x, i) => `<img src="${x.url}" data-pi="${i}" data-nozoom>`).join('') : '<small class="hint">No pictures in your gallery yet.</small>') : '';
    p.querySelectorAll('img').forEach(im => im.onclick = () => { const on = refs[k] === pics[+im.dataset.pi].url; refs[k] = on ? null : pics[+im.dataset.pi].url; p.querySelectorAll('img').forEach(x => x.classList.toggle('on', !on && x === im)); }); });
  fill(); if (!pics.length) fetch('/api/allpics').then(r => r.json()).then(j => { pics = (j.pics || j.items || j || []).filter(x => x.kind === 'img' && x.url).slice(0, 24); if (pics.length && root.isConnected) fill(); }).catch(() => {});
  render();
  const tune = () => { const o = {}; root.querySelectorAll('[data-t]').forEach(el => { const k = el.dataset.t;
    if (el.type === 'checkbox') { if (!el.checked) o[k] = false; } else if (el.value !== '') o[k] = el.type === 'number' ? +el.value : el.value; }); return o; };
  return { render, refs, fx: () => ({ ...Object.fromEntries(FXL.map(([k]) => [k, !!q(k)?.checked])), ...tune() }) };
}
// her face close-up: the one portrait prompt (world characters, imported cards); story portraits build theirs on the server the same way
function portraitBody(tags, girl = true) {
  return `solo, ${girl ? '1girl, ' : ''}${typeof portraitClean === 'function' ? portraitClean(tags) : tags}, (close-up, portrait, head and shoulders, face focus:1.2), looking at viewer, detailed eyes, simple background`;
}
function portraitPrompt(styleId, tags, girl = true) { return `${stylePos(styleId)}, ${portraitBody(tags, girl)}`; }
// paint her portrait: ask = open the picture window first (a button you pressed), else straight away (a batch you ticked)
async function paintPortrait({ name, tags, girl = true, neg = '', ask = false, char = null }) {
  const styleId = styleById(S.style).id;
  let o = { pos: portraitPrompt(styleId, tags, girl), neg: styleNeg(styleId) + (neg ? ', ' + neg : ''), w: 832, h: 1216, count: 1, style: styleId };
  if (ask) { o = await genDialog({ kind: 'image', ctx: 'portrait', title: `🎨 ${name ? name + "'s portrait" : 'Portrait'}`, base: portraitBody(tags, girl), neg, size: '832x1216', hide: ['count', 'face'], ideas: false, go: '🎨 Paint her portrait' }); if (!o) return null; o.count = 1; }
  const res = await runImages(o, () => {}); return res[0]?.url || null;
}
// ----- the video window's camera and motion presets: each adds one phrase to the motion prompt (the chosen one replaces the other choices) -----
const VID_CAMERA = [['still', 'Still camera', 'static camera, fixed shot'], ['push', 'Slow push in', 'camera slowly pushes in'], ['pull', 'Pull back', 'camera slowly pulls back'], ['pan', 'Slow pan', 'camera slowly pans'], ['orbit', 'Orbit', 'camera orbits around her'], ['hand', 'Handheld', 'handheld camera, slight shake']];
const VID_MOTION = [['subtle', 'Subtle', 'subtle motion, breathing, blinking, hair swaying'], ['natural', 'Natural', 'natural movement'], ['lively', 'Lively', 'lively energetic movement, expressive gestures']];
const VCHOSEN = { camera: null, motion: null };
function vidControls() {
  const V = S.vid || {}; VCHOSEN.camera = V.camera || null; VCHOSEN.motion = V.motion || null;
  const swap = (list, from, to) => { const all = list.map(x => x[2]); let t = splitTags($('#gdPos').value).filter(x => !all.includes(x)); const add = list.find(x => x[0] === to)?.[2]; if (add) t.unshift(add); $('#gdPos').value = t.join(', '); };
  if (VCHOSEN.camera) swap(VID_CAMERA, null, VCHOSEN.camera); if (VCHOSEN.motion) swap(VID_MOTION, null, VCHOSEN.motion);
  document.querySelectorAll('#sheet [data-vcam]').forEach(b => b.onclick = () => { VCHOSEN.camera = VCHOSEN.camera === b.dataset.vcam ? null : b.dataset.vcam; swap(VID_CAMERA, null, VCHOSEN.camera); document.querySelectorAll('#sheet [data-vcam]').forEach(x => x.classList.toggle('on', x.dataset.vcam === VCHOSEN.camera)); });
  document.querySelectorAll('#sheet [data-vmot]').forEach(b => b.onclick = () => { VCHOSEN.motion = VCHOSEN.motion === b.dataset.vmot ? null : b.dataset.vmot; swap(VID_MOTION, null, VCHOSEN.motion); document.querySelectorAll('#sheet [data-vmot]').forEach(x => x.classList.toggle('on', x.dataset.vmot === VCHOSEN.motion)); });
  const fit = () => { const big = $('#gdVModel').value === '14b';   // 14B: up to 5 s, its own few-step speed
    [...$('#gdLen').options].forEach(o => { if (+o.value.split(':')[1] > 1) o.disabled = big; }); if (big && +$('#gdLen').value.split(':')[1] > 1) $('#gdLen').value = '121:1';
    $('#gdTurbo').disabled = big; $('#gdTurbo').title = big ? '14B always uses its fast 4+4 step setup' : ''; };
  $('#gdVModel').onchange = fit; fit();
}
// one way to make a video from a picture, used everywhere (chat, gallery, the picture viewer, Make, the phone): the video window, then the clip
async function askVideo(src, { ctx = 'studio', base = '', title = '🎬 Make a video', char = null } = {}) {
  return genDialog({ kind: 'video', ctx, base, title, src, char, go: '🎬 Make the video' });
}
// the ONE picture window: every place that makes or remakes a picture opens this (redos too).
// final: base/neg are the exact prompts (a redo's last prompt), not a description to put the style words in front of
// hide: ['size','count','face'] for callers that decide those; notes: hint lines; extra: html with [data-gx] inputs, read back into o.extra
function genDialog({ kind = 'image', ctx = 'studio', title, base = '', size = '832x1216', count = 1, char = null, go = null, neg = '', ideas = true, style = null, final = false, hide = [], notes = [], extra = '', art = null, src = null }) {
  return new Promise((resolve) => {
    const isVid = kind === 'video';
    let styleId = isVid ? null : style && STY.find(x => x.id === style && x.installed) ? style : (char && S.charStyle?.[char.file] && STY.find(x => x.id === S.charStyle[char.file] && x.installed) ? S.charStyle[char.file] : preferredStyle(ctx));
    const fullPos = (p) => isVid ? `${p}${p && !/[.,]\s*$/.test(p) ? ', ' : ''}${S.vidPos}` : `${stylePos(styleId)}, ${p}`;
    sheet(`<h3>${esc(title || (isVid ? '🎬 Make a video' : '🎨 Make a picture'))}</h3>${(notes || []).filter(Boolean).map(n => `<p class="hint">• ${esc(n)}</p>`).join('')}
      <div class="optshead"><span class="hint">✨ AI ideas for this ${ctx === 'chat' ? 'scene' : 'prompt'}</span><button class="ghost sm" id="gdMore">↻ More ideas</button></div>
      <div id="gdOpts" class="opts"></div>
      <label class="glabel">Prompt <small>(what you want: edit freely)</small><textarea id="gdPos" rows="6"></textarea></label>
      <label class="glabel">Negative prompt <small>(what to avoid)</small><textarea id="gdNeg" rows="3"></textarea></label>
      <div class="row wrap">
        ${isVid ? (() => { const V = { model: '5b', len: '73:1', res: '480', speed: addonOk('turbo') ? '1' : '0', dec: addonOk('fastvae') ? 'fast' : 'best', smooth: addonOk('rife'), ...(S.vid || {}) }, sel = (v, x) => String(v) === String(x) ? 'selected' : '';
          return `${src ? `<div class="vdstart"><img src="${esc(src)}" data-nozoom alt=""><div><b>Start frame</b><small>The video begins on this picture and moves from there.</small></div></div>` : ''}
          <div class="vdgrid">
          <label>Model <select id="gdVModel"><option value="5b" ${sel(V.model, '5b')}>Wan 2.2 5B · fast</option><option value="14b" ${addonOk('wan14') ? sel(V.model, '14b') : 'disabled'}>Wan 2.2 14B · best motion${addonOk('wan14') ? '' : ' (install in Settings)'}</option></select></label>
          <label>Length <select id="gdLen"><option value="49:1" ${sel(V.len, '49:1')}>2 s</option><option value="73:1" ${sel(V.len, '73:1')}>3 s</option><option value="121:1" ${sel(V.len, '121:1')}>5 s</option><option value="121:2" ${sel(V.len, '121:2')}>10 s</option><option value="121:3" ${sel(V.len, '121:3')}>15 s</option></select></label>
          <label>Resolution <select id="gdRes"><option value="480" ${sel(V.res, 480)}>480p · fast</option><option value="576" ${sel(V.res, 576)}>576p</option><option value="704" ${sel(V.res, 704)}>704p · slow</option></select></label>
          <label>Speed <select id="gdTurbo"><option value="1" ${addonOk('turbo') ? sel(V.speed, '1') : 'disabled'}>⚡ Turbo (4 steps)${addonOk('turbo') ? '' : ' (install in Settings)'}</option><option value="0" ${sel(V.speed, '0')}>Quality (20 steps, slow)</option></select></label>
          <label>Decode <select id="gdDec"><option value="fast" ${addonOk('fastvae') ? sel(V.dec, 'fast') : 'disabled'}>⚡ Fast (seconds)${addonOk('fastvae') ? '' : ' (install in Settings)'}</option><option value="best" ${sel(V.dec, 'best')}>Best quality (~3 min)</option></select></label>
          <label class="switch"><input type="checkbox" id="gdSmooth" ${addonOk('rife') ? (V.smooth ? 'checked' : '') : 'disabled'}><span></span> Smooth 48 fps</label></div>
          <div class="vdchips"><small>🎥 Camera</small>${VID_CAMERA.map(([k, l]) => `<button type="button" class="chip ${V.camera === k ? 'on' : ''}" data-vcam="${k}">${l}</button>`).join('')}</div>
          <div class="vdchips"><small>💃 Motion</small>${VID_MOTION.map(([k, l]) => `<button type="button" class="chip ${V.motion === k ? 'on' : ''}" data-vmot="${k}">${l}</button>`).join('')}</div>
          <details class="vdadv"><summary>⚙ Advanced</summary><div class="vdgrid">
            <label>Steps <input id="gdSteps" type="number" min="2" max="40" placeholder="auto" value="${V.steps || ''}"></label>
            <label>Guidance (CFG) <input id="gdCfg" type="number" min="1" max="10" step="0.5" placeholder="auto" value="${V.cfg || ''}"></label>
            <label>Shift <input id="gdShift" type="number" min="1" max="12" step="0.5" placeholder="auto" value="${V.shift || ''}"></label>
            <label>Seed <input id="gdSeed" type="number" min="0" placeholder="random" value=""></label></div>
            <p class="hint">Empty = the model's own setting. Turbo and 14B are tuned for few steps and guidance 1. The same seed with the same settings gives the same motion.</p></details>`; })()
        : `<label>Style <select id="gdStyle">${styleOptions(styleId)}</select></label>
          <label ${hide.includes('size') ? 'hidden' : ''}>Shape <select id="gdSize"><option value="832x1216">Portrait</option><option value="1216x832">Landscape</option><option value="1024x1024">Square</option></select></label>
          <label ${hide.includes('count') ? 'hidden' : ''}>How many <select id="gdCount"><option>1</option><option>2</option><option>3</option><option>4</option></select></label>
          ${!hide.includes('face') && (char || (ctx === 'chat' && who()))?.avatar ? `<label class="switch" title="Uses her avatar as a face reference"><input type="checkbox" id="gdFace" ${addonOk('face') ? 'checked' : 'disabled'}><span></span> Keep her face${addonOk('face') ? '' : ' (install in Settings)'}</label>` : ''}`}
        <button class="ghost sm" id="gdReset" title="Use your default prompts">Reset to defaults</button>
      </div>
      ${isVid ? '' : fxPanelHtml('gdFxD')}
      ${extra ? `<div class="gdextra">${extra}</div>` : ''}
      <div class="row end"><button class="ghost" id="gdCancel">Cancel</button><button class="primary" id="gdGo">${go || (isVid ? '🎬 Animate' : '🎨 Generate')}</button></div>`, 'gen');
    $('#gdPos').value = final && base ? base : fullPos(base); $('#gdNeg').value = final && neg ? neg : isVid ? S.vidNeg : styleNeg(styleId) + (neg ? ', ' + neg : '');
    if (isVid) vidControls();
    let posEdited = false, negEdited = false; $('#gdPos').addEventListener('input', () => posEdited = true); $('#gdNeg').addEventListener('input', () => negEdited = true);
    const FXP = isVid ? null : fxPanel($('#gdFxD'), () => styleId);
    if (!isVid) {
      FXP.render();
      $('#gdSize').value = size; $('#gdCount').value = String(count);
      $('#gdStyle').onchange = () => {   // swap the quality prefix / negative for the new style, keep the user's own tags
        const oldPos = stylePos(styleId), oldNeg = styleNeg(styleId); styleId = $('#gdStyle').value;
        const p = $('#gdPos').value; $('#gdPos').value = p.startsWith(oldPos) ? stylePos(styleId) + p.slice(oldPos.length) : `${stylePos(styleId)}, ${p}`;
        if ($('#gdNeg').value.trim() === oldNeg.trim()) $('#gdNeg').value = styleNeg(styleId);
        FXP.render();
      };
    }
    let done = false; const finish = (v) => { if (done) return; done = true; closeSheet(); resolve(v); };
    $('#gdCancel').onclick = () => finish(null);
    $('#sheet').onclick = (e) => { if (e.target.id === 'sheet') finish(null); };
    $('#gdReset').onclick = () => { $('#gdNeg').value = isVid ? S.vidNeg : styleNeg(styleId); const p = $('#gdPos').value; if (!isVid && !p.startsWith(stylePos(styleId))) $('#gdPos').value = fullPos(p); };
    $('#gdGo').onclick = () => {
      const o = { pos: $('#gdPos').value.trim(), neg: $('#gdNeg').value.trim(), posEdited, negEdited, extra: {} };
      document.querySelectorAll('#sheet [data-gx]').forEach(el => o.extra[el.dataset.gx] = el.type === 'checkbox' ? el.checked : el.value);
      if (isVid) { const [f, c] = $('#gdLen').value.split(':').map(Number), num = (id) => { const v = $(id).value.trim(); return v === '' ? null : +v; };
        o.frames = f; o.clips = c; o.res = +$('#gdRes').value; o.hq = $('#gdVModel').value === '14b'; o.turbo = !o.hq && $('#gdTurbo').value === '1'; o.smooth = $('#gdSmooth').checked; o.fastDecode = $('#gdDec').value === 'fast';
        o.steps = num('#gdSteps'); o.cfg = num('#gdCfg'); o.shift = num('#gdShift'); o.seed = num('#gdSeed');
        S.vid = { model: $('#gdVModel').value, len: $('#gdLen').value, res: $('#gdRes').value, speed: $('#gdTurbo').value, dec: $('#gdDec').value, smooth: o.smooth, camera: VCHOSEN.camera, motion: VCHOSEN.motion, steps: o.steps, cfg: o.cfg, shift: o.shift }; saveSettings(); }
      else {
        [o.w, o.h] = $('#gdSize').value.split('x').map(Number); o.count = +$('#gdCount').value; o.style = styleId; o.fx = FXP.fx(); o.poseUrl = FXP.refs.pose; o.styleUrl = FXP.refs.style;
        if ($('#gdFace')?.checked) o.face = char || who();
        if (ctx === 'story') {}   // a story picture's redo: the story keeps its own style, your defaults stay
        else if (ctx === 'chat' && cur) { S.charStyle = { ...(S.charStyle || {}), [cur.file]: styleId }; } else if (char) { S.charStyle = { ...(S.charStyle || {}), [char.file]: styleId }; } else if (ctx === 'studio') S.style = styleId;
        saveSettings(); renderStyles();
      }
      finish(o);
    };
    const load = async () => {
      const box = $('#gdOpts'); if (!box) return;
      box.innerHTML = '<div class="opt load"><span class="spin"></span> Thinking of options…</div>';
      try {
        const opts = await aiOptions(kind, ctx, base);
        if (done) return;
        box.innerHTML = opts.map((o, i) => `<button class="opt" data-o="${i}"><b>${esc(o.title)}</b><span>${esc(o.prompt)}</span></button>`).join('') || '<p class="hint">No ideas this time.</p>';
        box.querySelectorAll('[data-o]').forEach(b => b.onclick = () => { box.querySelectorAll('.opt').forEach(x => x.classList.remove('sel')); b.classList.add('sel'); $('#gdPos').value = fullPos(opts[+b.dataset.o].prompt); posEdited = true; });
        if (!base && opts[0]) box.querySelector('[data-o="0"]').click();
      } catch (e) { if (!done) box.innerHTML = `<p class="hint">AI ideas unavailable (${esc(e.message)}). Write your own prompt below.</p>`; }
    };
    $('#gdMore').onclick = load;
    if (!ideas) $('#gdOpts').innerHTML = '<p class="hint">Tap ↻ for AI ideas, or edit the prompt below.</p>';
    else if (ctx !== 'studio' || base) load(); else $('#gdOpts').innerHTML = '<p class="hint">Write a prompt below, or tap ↻ for ideas.</p>';
  });
}
async function runImages(o, onSlot) {   // queue o.count images, report each slot
  const styleId = styleById(o.style || S.style).id;
  if (o.face && !o.faceRef) { try { o.faceRef = await faceRefFor(o.face); } catch (e) { o.faceRef = null; } }
  try { if (o.poseUrl && !o.poseRef) o.poseRef = (await uploadToComfy(o.poseUrl)).name; if (o.styleUrl && !o.styleRefName) o.styleRefName = (await uploadToComfy(o.styleUrl)).name; } catch (e) {}
  return Promise.all(Array.from({ length: o.count || 1 }, (_, i) =>
    jobRun(o.faceRef ? 'imageface' : 'image', sdxlWF(o.pos, o.neg, o.w, o.h, styleId, { face: o.faceRef, faceWeight: o.faceWeight, faceEnd: o.faceEnd, faceDetailOnly: o.faceDetailOnly, pose: o.poseRef, styleRef: o.styleRefName, ...(o.fx || {}) }), l => onSlot(i, { kind: 'job', label: l }))
      .then(out => { const x = { ...out[0], prompt: o.pos, style: styleId }; onSlot(i, x); return x; })
      .catch(e => { onSlot(i, null, e); return null; })));
}

// picture in chat
async function chatPicture() {
  if (!cur) return;
  const o = await genDialog({ kind: 'image', ctx: 'chat', title: `📸 Picture of ${who().name}` });
  if (!o) return;
  const pcw = who(); const msg = { role: 'char', who: isGroup() ? pcw.file : undefined, text: `*${pcw.name} sends you ${o.count > 1 ? o.count + ' pictures' : 'a picture'}.*`, media: Array.from({ length: o.count }, () => ({ kind: 'job', label: 'Queued…' })) };
  msgs.push(msg); renderMsgs();
  let err = null;
  const res = await runImages(o, (i, x, e) => { if (e) err = e; msg.media[i] = x || { kind: 'job', label: '⚠️ failed' }; renderMsgs(); });
  msg.media = res.filter(Boolean);
  if (!msg.media.length) msg.text += `\n\n⚠️ ${err?.message || 'Generation failed'}`;
  addToGallery(msg.media, cur.file); renderMsgs(); saveChat();
}

// animate
async function askMotion(btn) {
  const [mi, k] = btn.dataset.anim.split(':');
  const src = mi === 'g' ? gallery[+k] : msgs[+mi].media[+k];
  const o = await askVideo(src.url, { ctx: mi === 'g' ? 'studio' : 'chat', title: '🎬 Animate this picture' });
  if (o) animate(src, o, mi === 'g' ? null : +mi);
}
async function animate(src, o, msgIndex) {
  if (typeof o === 'string') o = { pos: `${o}, ${S.vidPos}`, neg: S.vidNeg, frames: 73, res: 480, turbo: true, smooth: true, fastDecode: true };
  let holder;
  if (msgIndex !== null && cur) { holder = { role: 'char', who: isGroup() ? who().file : undefined, text: `*${who().name} sends you a video.*`, media: [{ kind: 'job', label: 'Preparing video…' }] }; msgs.push(holder); renderMsgs(); }
  else { gallery.unshift({ kind: 'job', label: 'Preparing video…', t: Date.now() }); renderGallery(); }
  const tick = (label) => { if (holder) { holder.media = [{ kind: 'job', label }]; renderMsgs(); } else { gallery[0] = { kind: 'job', label }; renderGallery(); } };
  try {
    const wf = await wanWorkflow(src.url, o);
    const out = await jobRun('video', wf, l => tick(l));
    if (holder) { holder.media = out; saveChat(); renderMsgs(); } else { gallery.shift(); }
    addToGallery(out, holder ? cur.file : (src.char ?? null));
  } catch (e) {
    if (holder) { holder.media = []; holder.text += `\n\n⚠️ ${e.message}`; renderMsgs(); saveChat(); } else { gallery.shift(); renderGallery(); alertBar(e.message); }
  }
}
function alertBar(t) { const g = $('#gallery'); g.insertAdjacentHTML('afterbegin', `<div class="gi"><div class="job">⚠️ ${esc(t)}</div></div>`); }

// ---------- studio ----------
function galName(f) { if (!f) return 'Studio'; const c = chars.find(x => x.file === f); return c ? c.name : f.replace(/\.(png|json)$/i, ''); }
function galView() {
  const v = gallery.map((x, i) => ({ x, i })).filter(({ x }) => x.kind === 'job' ? galFilter === 'all' || galFilter === '__studio' : (galFilter === 'all' || (galFilter === '__studio' ? !x.char : x.char === galFilter)) && (galKind === 'all' || x.kind === galKind));
  const jobs = v.filter(({ x }) => x.kind === 'job'), rest = v.filter(({ x }) => x.kind !== 'job');
  rest.sort((a, b) => galSort === 'old' ? (a.x.t || 0) - (b.x.t || 0) : galSort === 'girl' ? (galName(a.x.char || '~').localeCompare(galName(b.x.char || '~')) || (b.x.t || 0) - (a.x.t || 0)) : (b.x.t || 0) - (a.x.t || 0));
  return [...jobs, ...rest];
}
function renderGallery() {
  const items = gallery.filter(x => x.kind !== 'job');
  const counts = {}; for (const x of items) { const k = x.char || '__studio'; counts[k] = (counts[k] || 0) + 1; }
  if (galFilter !== 'all' && !counts[galFilter]) galFilter = 'all';
  const keys = Object.keys(counts).sort((a, b) => a === '__studio' ? 1 : b === '__studio' ? -1 : galName(a).localeCompare(galName(b)));
  const tabs = $('#galTabs');
  if (tabs) {
    tabs.innerHTML = `<div class="gtabs">${[['all', `All`, items.length], ...keys.map(k => [k, k === '__studio' ? '🎨 Studio' : galName(k), counts[k]])].map(([k, n, c]) => {
      const av = k !== 'all' && k !== '__studio' ? chars.find(x => x.file === k)?.avatar : null;
      return `<button class="gtab ${galFilter === k ? 'on' : ''}" data-gf="${esc(k)}">${av ? `<img src="${av}">` : ''}${esc(n)} <small>${c}</small></button>`; }).join('')}</div>
      <div class="gtools">${galSelect ? `<span class="hint">${galSelect.size} selected</span><button class="ghost sm" id="galAll">Select all</button><button class="ghost sm danger-b" id="galDel" ${galSelect.size ? '' : 'disabled'}>🗑 Delete</button><button class="ghost sm" id="galCancel">Cancel</button>`
        : `<select id="galSort" title="Sort"><option value="new" ${galSort === 'new' ? 'selected' : ''}>Newest first</option><option value="old" ${galSort === 'old' ? 'selected' : ''}>Oldest first</option><option value="girl" ${galSort === 'girl' ? 'selected' : ''}>By girl</option></select><select id="galKind" title="Show"><option value="all" ${galKind === 'all' ? 'selected' : ''}>Pictures & videos</option><option value="img" ${galKind === 'img' ? 'selected' : ''}>Pictures</option><option value="vid" ${galKind === 'vid' ? 'selected' : ''}>Videos</option></select><button class="ghost sm" id="galSel" ${items.length ? '' : 'disabled'}>☑ Select</button>`}</div>`;
    tabs.querySelectorAll('[data-gf]').forEach(b => b.onclick = () => { galFilter = b.dataset.gf; if (galSelect) galSelect = new Set(); renderGallery(); });
    const q = (id) => tabs.querySelector('#' + id);
    if (q('galSel')) q('galSel').onclick = () => { galSelect = new Set(); renderGallery(); };
    if (q('galSort')) q('galSort').onchange = (e) => { galSort = e.target.value; renderGallery(); };
    if (q('galKind')) q('galKind').onchange = (e) => { galKind = e.target.value; renderGallery(); };
    if (q('galCancel')) q('galCancel').onclick = () => { galSelect = null; renderGallery(); };
    if (q('galAll')) q('galAll').onclick = () => { const v = galView().filter(({ x }) => x.id).map(({ x }) => x.id); galSelect = galSelect.size === v.length ? new Set() : new Set(v); renderGallery(); };
    if (q('galDel')) q('galDel').onclick = (e) => { const b = e.currentTarget; if (b.dataset.armed !== '1') { b.dataset.armed = '1'; b.textContent = `Delete ${galSelect.size}?`; return; } galleryDelete([...galSelect]); };
  }
  const view = galView();
  $('#gallery').classList.toggle('selecting', !!galSelect);
  $('#gallery').innerHTML = view.map(({ x, i }) => `<div class="gi ${galSelect?.has(x.id) ? 'sel' : ''}" data-gid="${esc(x.id || '')}">${x.kind === 'job' ? `<div class="job"><span class="spin"></span>${esc(x.label)}</div>`
    : (x.kind === 'vid' ? `<video src="${x.url}" muted loop autoplay playsinline data-zoom></video>` : `<img src="${x.url}" data-zoom loading="lazy">`)
      + (galSelect ? `<span class="gcheck">${galSelect.has(x.id) ? '✓' : ''}</span>`
        : `${galFilter === 'all' && x.char ? `<span class="gchar">${esc(galName(x.char))}</span>` : ''}<button class="gdel" data-gdel="${esc(x.id)}" title="Delete">🗑</button>${x.kind === 'img' ? `<div class="mbtns"><button data-anim="g:${i}">🎬 Animate</button></div>` : ''}`)}</div>`).join('')
    || `<p class="hint">${galFilter === 'all' ? 'Your pictures and videos show up here.' : 'Nothing here.'}</p>`;
  if (galSelect) {
    $('#gallery').querySelectorAll('.gi[data-gid]').forEach(t => { if (!t.dataset.gid) return; t.querySelectorAll('[data-zoom]').forEach(m => m.removeAttribute('data-zoom'));
      t.onclick = (e) => { e.preventDefault(); e.stopPropagation(); const id = t.dataset.gid; galSelect.has(id) ? galSelect.delete(id) : galSelect.add(id); renderGallery(); }; });
  } else {
    bindMediaButtons($('#gallery'));
    $('#gallery').querySelectorAll('[data-gdel]').forEach(b => b.onclick = (e) => { e.stopPropagation();
      if (b.dataset.armed !== '1') { b.dataset.armed = '1'; b.textContent = 'Delete?'; b.classList.add('armed'); setTimeout(() => { if (b.isConnected) { b.dataset.armed = ''; b.textContent = '🗑'; b.classList.remove('armed'); } }, 3000); return; }
      galleryDelete([b.dataset.gdel]); });
  }
}
async function galleryDelete(ids) {
  const j = await fetch('/api/gallery/delete', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ids }) }).then(r => r.json()).catch(e => ({ error: e.message }));
  if (j.error) return toast(j.error);
  const kill = new Set(ids); gallery = gallery.filter(x => !kill.has(x.id)); galSelect = null; renderGallery();
  toast(`Deleted ${j.removed}${j.kept ? ` · ${j.kept} still kept inside chats` : ''}`);
}
// ---------- Make: a picture (of her, if you pick her) and a video from any picture — both open the same windows as everywhere else ----------
const MK = { vid: null };
function mkFill() {
  const w = $('#mkWho'); if (!w) return; const v = w.value;
  w.innerHTML = '<option value="">No one in particular</option>' + chars.filter(c => cardKind?.(c) === 'character' && !isGroup(c)).sort((a, b) => a.name.localeCompare(b.name)).map(c => `<option value="${esc(c.file)}">${esc(c.name)}</option>`).join('');
  w.value = v;
  const box = $('#mkVidStart'); if (box) box.innerHTML = MK.vid ? `<img src="${esc(MK.vid.url)}" alt=""><button class="ghost sm" id="mkVidX" title="Pick another">✕</button>` : '<span class="hint">Pick the picture it starts from</span>';
  if ($('#mkVidX')) $('#mkVidX').onclick = () => { MK.vid = null; mkFill(); };
  if ($('#mkVidGo')) $('#mkVidGo').disabled = !MK.vid;
}
async function mkPicture(after) {   // after(url): used by "Make one first"
  const base = $('#imgPrompt').value.trim(), c = chars.find(x => x.file === $('#mkWho')?.value) || null;
  const look = c && typeof charTags === 'function' ? await charTags(c).catch(() => '') : '';
  const o = await genDialog({ kind: 'image', ctx: 'studio', char: c, base: [c ? `solo, 1girl, ${look}` : '', base].filter(Boolean).join(', '), title: c ? `🎨 A picture of ${c.name}` : '🎨 Make a picture' });
  if (!o) return;
  const slots = Array.from({ length: o.count }, () => ({ kind: 'job', label: 'Queued…', t: Date.now() }));
  gallery.unshift(...slots); renderGallery();
  await runImages(o, (i, x, e) => { const at = gallery.indexOf(slots[i]); if (at < 0) return; if (x && x.kind !== 'job') { gallery.splice(at, 1); addToGallery([x], c?.file || null); if (after && i === 0) after(x); } else if (e) { gallery.splice(at, 1); renderGallery(); alertBar(e.message); } else { slots[i].label = x.label; renderGallery(); } });
}
$('#btnImg').onclick = () => mkPicture();
if ($('#mkVidGal')) $('#mkVidGal').onclick = async () => { const u = await pickFromGallery({ title: '🎬 The picture the video starts from' }); if (u) { MK.vid = { url: u, char: gallery.find(x => x.url === u)?.char || null }; } mkFill(); };
if ($('#mkVidDev')) $('#mkVidDev').onclick = () => { const f = document.createElement('input'); f.type = 'file'; f.accept = 'image/*';
  f.onchange = async () => { if (!f.files[0]) return; try { const b = f.files[0], up = await fetch('/api/upload?ext=' + (b.type.includes('png') ? 'png' : 'jpg'), { method: 'POST', body: b }).then(r => r.json()); if (!up.url) throw new Error(up.error || 'upload failed'); MK.vid = { url: up.url, char: null }; mkFill(); } catch (e) { toast('⚠️ ' + e.message); } }; f.click(); };
if ($('#mkVidNew')) $('#mkVidNew').onclick = () => mkPicture((x) => { MK.vid = { url: x.url, char: $('#mkWho').value || null }; mkFill(); toast('🎬 Picture ready: open the video window'); });
if ($('#mkVidGo')) $('#mkVidGo').onclick = async () => { if (!MK.vid) return; const c = chars.find(x => x.file === MK.vid.char) || null;
  const o = await askVideo(MK.vid.url, { ctx: 'studio', char: c, title: '🎬 Make a video' }); if (o) animate({ url: MK.vid.url, char: MK.vid.char }, o, null); };
setTimeout(mkFill, 1500); if ($('#mkWho')) $('#mkWho').addEventListener('pointerdown', () => { if ($('#mkWho').options.length < 2) mkFill(); });

// ---------- system ----------
function bindSettings() {
  const map = { setUser: 'user', setTemp: 'temp', setMax: 'max', setCtx: 'ctx', setSpeak: 'speak', setVoiceLen: 'voiceLen', setVidPos: 'vidPos', setVidNeg: 'vidNeg' };
  const rp = $('#btnPromptReset'); if (rp) rp.onclick = () => { Object.assign(S, PROMPT_DEFAULTS); S.styleP = {}; saveSettings(); bindSettings(); toast('Default prompts restored'); };
  const pe = $('#setPromptStyle');
  if (pe) {
    const fillP = () => { const id = pe.value || 'anime'; $('#setImgPos').value = stylePos(id); $('#setImgNeg').value = styleNeg(id); };
    pe.onchange = fillP;
    $('#setImgPos').onchange = () => setStyleP(pe.value || 'anime', 'pos', $('#setImgPos').value);
    $('#setImgNeg').onchange = () => setStyleP(pe.value || 'anime', 'neg', $('#setImgNeg').value);
    setTimeout(fillP);
  }
  for (const [id, key] of Object.entries(map)) { const el = $('#' + id); el.value = S[key]; el.onchange = () => { S[key] = el.type === 'number' ? +el.value : el.value; saveSettings(); if (cur) renderMsgs(); renderHero(); }; }
}
$('#ytgo').onclick = () => {
  const m = $('#yt').value.match(/(?:v=|youtu\.be\/|shorts\/|embed\/)([\w-]{11})/);
  window.open(m ? `https://www.youtube.com/watch?v=${m[1]}` : 'https://www.youtube.com', 'ytdock', 'width=640,height=380,left=40,top=40');
};
$('#ythome').onclick = () => window.open('https://www.youtube.com', 'ytdock', 'width=640,height=380,left=40,top=40');
$('#yt').addEventListener('keydown', e => { if (e.key === 'Enter') $('#ytgo').click(); });
$('#btnCleanup').onclick = async () => { const b = $('#btnCleanup'); b.disabled = true; b.textContent = 'Cleaning up…'; const j = await fetch('/api/cleanup', { method: 'POST' }).then(r => r.json()).catch(e => ({ result: [e.message] })); $('#cleanupOut').textContent = (j.result || []).join('\n') || 'Nothing to clean.'; b.textContent = 'Done'; };
$('#btnRestart').onclick = async () => { await fetch('/api/restart', { method: 'POST' }).catch(() => {}); document.body.insertAdjacentHTML('beforeend', '<div id="modal"><div class="mbox"><h3>Restarting…</h3><p class="hint">NIGHTDECK will open again in a few seconds.</p></div></div>'); for (let i = 0; i < 60; i++) { await sleep(2000); try { if ((await fetch('/api/status')).ok) return location.reload(); } catch (e) {} } };
$('#btnShutdown').onclick = async () => { await fetch('/api/shutdown', { method: 'POST' }).catch(() => {}); document.body.innerHTML = '<div style="display:grid;place-items:center;height:100vh;color:#8d8a9c;font-family:Segoe UI">NIGHTDECK is shut down. Start it again with NIGHTDECK.bat</div>'; };
$('#btnFree').onclick = () => fetch('/comfy/free', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ unload_models: true, free_memory: true }) });
const STATE_TXT = { running: 'ready', external: 'ready (external)', starting: 'starting…', paused: 'paused for GPU job', stopped: 'off', crashed: 'crashed' };
let pollN = 0;
async function pollStatus() {
  const st = await fetch('/api/status').then(r => r.json()).catch(() => null);
  if (!st) return;
  const cls = (s) => 'dot ' + ({ running: 'on', external: 'on', starting: 'wait', paused: 'wait' }[s] || 'off');
  const k = st.services.kobold.state, c = st.services.comfy.state;
  $('#st-kobold').className = $('#t-kobold').className = cls(k);
  $('#st-comfy').className = $('#t-comfy').className = cls(c);
  const v = st.services.tts?.state || 'stopped';
  $('#st-tts').className = cls(v);
  $('#st-kobold-txt').textContent = STATE_TXT[k] || k; $('#st-comfy-txt').textContent = STATE_TXT[c] || c; $('#st-tts-txt').textContent = STATE_TXT[v] || v;
  if (++pollN % 2 === 0 || voiceInfo?.setup?.state === 'running') loadVoices();
  $('#vram').textContent = st.gpu ? `${st.gpu.name} · ${st.gpu.free.toFixed(1)}/${st.gpu.total.toFixed(0)} GB free` : '';
  const act = $('#activity');
  act.innerHTML = st.jobs.map(j => `<div class="act-item"><span class="spin"></span>${esc(jobLabel(j))}</div>`).join('');
  act.hidden = !st.jobs.length;
  const ap = $('#autopilot');
  if (ap) ap.innerHTML = `
    <div class="svc"><i class="${cls(k)}"></i><b>Chat AI</b><span>${STATE_TXT[k] || k}</span>
      <button data-svc="kobold/${k === 'running' || k === 'external' ? 'stop' : 'start'}">${k === 'running' || k === 'external' ? 'Stop' : 'Start'}</button><button data-svc="kobold/restart">Restart</button></div>
    <div class="svc"><i class="${cls(v)}"></i><b>Voice</b><span>${STATE_TXT[v] || v}</span>
      <button data-svc="tts/${v === 'running' || v === 'external' ? 'stop' : 'start'}">${v === 'running' || v === 'external' ? 'Stop' : 'Start'}</button><button data-svc="tts/restart">Restart</button></div>
    <div class="svc"><i class="${cls(c)}"></i><b>ComfyUI</b><span>${STATE_TXT[c] || c}</span>
      <button data-svc="comfy/${c === 'running' || c === 'external' ? 'stop' : 'start'}">${c === 'running' || c === 'external' ? 'Stop' : 'Start'}</button><button data-svc="comfy/restart">Restart</button></div>
    <p class="hint">GPU budget with current apps: <b>${st.budget.toFixed(1)} GB</b> · System RAM free: <b>${st.ram.free.toFixed(1)} / ${st.ram.total.toFixed(0)} GB</b></p>
    <div class="evlog">${st.events.slice(-6).reverse().map(e => `<div>${esc(e)}</div>`).join('')}</div>`;
  document.querySelectorAll('[data-svc]').forEach(b => b.onclick = async () => { b.disabled = true; await fetch('/api/service/' + b.dataset.svc, { method: 'POST' }); pollStatus(); });
}
// ---------- voice ----------
let voiceInfo = null, voices = [];
const voiceOn = () => !!voiceInfo?.on;
const toastEl = Object.assign(document.createElement('div'), { id: 'toast' }); document.body.appendChild(toastEl);
let toastT; function toast(t) { toastEl.textContent = t; toastEl.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => toastEl.classList.remove('on'), 3500); }
function vmap() {
  if (!S.voiceMap) { S.voiceMap = { qwen: { ...(S.voices || {}) }, kokoro: {} }; saveSettings(); }
  return S.voiceMap[voiceInfo?.engine === 'kokoro' ? 'kokoro' : 'qwen'];
}
function voiceFor(c) {
  if (!c) return '';
  const ready = voices.filter(v => v.ready), m = vmap();
  if (c.file in m) return ready.some(v => v.id === m[c.file]) ? m[c.file] : '';
  const cardVoice = c.data?.extensions?.nightdeck?.voice; if (cardVoice && ready.some(v => v.id === cardVoice)) return cardVoice;
  return (ready.find(v => v.id === (voiceInfo?.engine === 'kokoro' ? 'af_heart' : 'rei')) || ready[0])?.id || '';
}
function setVoiceFor(c, id) { vmap()[c.file] = id; saveSettings(); voiceSig = ''; renderVoiceUI(); }
const apiVoice = (id) => voices.find(v => v.id === id)?.api || id;
const SOUND_TAGS = [[/laugh|giggl/, '[laugh]'], [/chuckl/, '[chuckle]'], [/sigh/, '[sigh]'], [/gasp/, '[gasp]'], [/cough/, '[cough]'], [/groan|moan/, '[groan]'], [/sniff/, '[sniff]'], [/clears? (her |his )?throat/, '[clear throat]']];
const soundTag = (a) => (SOUND_TAGS.find(([re]) => re.test(a.toLowerCase())) || [])[1] || '';
function speechText(t) {
  t = normQuotes(fill(t));
  if (voiceInfo?.engine === 'chatterbox') {   // Chatterbox can laugh, sigh and gasp: keep those actions as sound tags, in order
    const parts = []; const re = /"([^"]+)"|“([^”]+)”|\*([^*]{1,80})\*/g; let m;
    while ((m = re.exec(t))) { if (m[3] != null) { const g = soundTag(m[3]); if (g && parts[parts.length - 1] !== g) parts.push(g); } else parts.push((m[1] ?? m[2]).trim()); }
    if (S.speak === 'dialogue' && parts.some(x => !x.startsWith('['))) return parts.join(' ');
    if (S.speak !== 'dialogue') return t.replace(/\*([^*]{1,80})\*/g, (x, a) => ' ' + soundTag(a) + ' ').replace(/[_~#>`]/g, '').replace(/\s+/g, ' ').trim();
  }
  if (S.speak === 'dialogue') {
    const parts = []; const re = /"([^"]+)"|“([^”]+)”/g; let m;
    while ((m = re.exec(t))) parts.push((m[1] ?? m[2]).trim());
    if (parts.length) return parts.join(' ... ');
  }
  return t.replace(/\*[^*]*\*/g, ' ').replace(/[*_~#>`]/g, '').replace(/\s+/g, ' ').trim();
}
function chunksOf(t, max = 220) {
  const sents = t.match(/[^.!?…]+[.!?…]+["')\]]*\s*|[^.!?…]+$/g) || [t];
  const out = []; let cur = '';
  for (const s of sents) { if ((cur + s).length > max && cur) { out.push(cur.trim()); cur = ''; } cur += s; }
  if (cur.trim()) out.push(cur.trim());
  return out.filter(x => /[a-z0-9]/i.test(x));
}
let playToken = 0, curAudio = null;
function stopSpeak() { playToken++; if (curAudio) { curAudio.pause(); curAudio = null; } document.querySelectorAll('.speakbtn.playing').forEach(b => b.classList.remove('playing', 'loading')); }
async function synth(text, voice, tok) {
  let warned = false;
  while (tok === playToken) {
    const r = await fetch('/tts/api/extra/tts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ input: text, voice: apiVoice(voice), language: 'en' }) }).catch(() => null);
    if (r && r.ok) return r.blob();
    if (r && r.status === 503) { if (!warned) { toast('🔇 Voice paused while the GPU is busy. It will speak when free.'); warned = true; } await sleep(2000); continue; }
    const j = r ? await r.json().catch(() => ({})) : {};
    throw new Error(j.message || 'Voice engine unavailable');
  }
  return null;
}
// Buffered playback: measures the engine's speed and starts as soon as the rest can be generated without gaps.
let ttsSpeed = 1;   // seconds of audio per second of generation (learned)
const wavSecs = (buf) => { const dv = new DataView(buf); const sr = dv.getUint32(24, true) || 24000; return (buf.byteLength - 44) / (sr * 2); };
async function speak(text, voice, btn, short = false) {
  stopSpeak(); const tok = playToken;
  if (!voice) return toast('Pick a voice for this character first (top right of the chat).');
  let st = speechText(text);
  if (short && st.length > 230) { const cut = st.slice(0, 230).search(/[.!?…][^.!?…]*$/); st = cut > 40 ? st.slice(0, cut + 1) : st.slice(0, 230); }
  const parts = chunksOf(st, String(voiceInfo?.engine || '').startsWith('qwengpu') ? 110 : 220).slice(0, 12); if (!parts.length) return;
  if (voiceInfo?.bench?.speed && ttsSpeed === 1) ttsSpeed = voiceInfo.bench.speed;
  btn?.classList.add('playing', 'loading');
  const ready = []; let genDone = false, err = null, charsPerSec = 14;
  const batch = String(voiceInfo?.engine || '').startsWith('qwengpu');
  (async () => {
    try {
      if (batch) {   // GPU engine: generate all sentences at once (much faster in total), then play in order
        while (tok === playToken) {
          const r = await fetch('/tts/api/extra/tts_batch', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ inputs: parts, voice: apiVoice(voice), language: 'en' }) }).catch(() => null);
          if (r && r.status === 503) { await sleep(2000); continue; }
          const j = r ? await r.json().catch(() => ({})) : {};
          if (!r || !r.ok || !j.wavs) throw new Error(j.error || j.message || 'Voice engine unavailable');
          for (const b of j.wavs) { const bytes = Uint8Array.from(atob(b), c => c.charCodeAt(0)); ready.push({ blob: new Blob([bytes], { type: 'audio/wav' }), secs: wavSecs(bytes.buffer) }); }
          break;
        }
        return;
      }
      for (const p of parts) {
        const t0 = performance.now(); const blob = await synth(p, voice, tok); if (!blob || tok !== playToken) return;
        const buf = await blob.arrayBuffer(); const secs = wavSecs(buf), gen = (performance.now() - t0) / 1000;
        if (secs > 0.3) { ttsSpeed = ttsSpeed * 0.5 + (secs / gen) * 0.5; charsPerSec = charsPerSec * 0.5 + (p.length / secs) * 0.5; }
        ready.push({ blob: new Blob([buf], { type: 'audio/wav' }), secs });
      }
    } catch (e) { err = e; } finally { genDone = true; }
  })();
  try {
    let played = 0;
    while (played < parts.length) {
      if (tok !== playToken) return;
      if (err && played >= ready.length) throw err;
      const buffered = ready.slice(played).reduce((a, x) => a + x.secs, 0);
      const remainingGen = parts.slice(ready.length).reduce((a, p) => a + p.length / charsPerSec, 0) / Math.max(ttsSpeed, 0.05);
      const canStart = ready.length > played && (genDone || (!batch && (buffered >= remainingGen || played > 0 && buffered > 0)));
      if (!canStart) { await sleep(150); continue; }
      btn?.classList.remove('loading');
      const { blob } = ready[played++];
      await new Promise(res => { const a = new Audio(URL.createObjectURL(blob)); curAudio = a; a.onended = res; a.onerror = res; a.play().catch(res); });
    }
  } catch (e) { if (tok === playToken) toast('🔇 ' + e.message); }
  finally { if (tok === playToken) btn?.classList.remove('playing', 'loading'); }
}
async function loadVoices() {
  try { voiceInfo = await fetch('/api/voices').then(r => r.json()); voices = voiceInfo.voices || []; renderVoiceUI(); } catch (e) {}
}
let voiceSig = '';
function renderVoiceUI() {
  const sig = JSON.stringify([voiceInfo?.on, voices, voiceInfo?.setup?.phase, voiceInfo?.setup?.state, voiceInfo?.installed, voiceInfo?.engine, voiceInfo?.gpu, voiceInfo?.bench, cur?.file, S.voiceMap, S.autoSpeak]);
  if (sig === voiceSig) return; voiceSig = sig;
  const ready = voices.filter(v => v.ready);
  const sel = $('#chVoice'), want = voiceFor(cur);
  const groups = [...new Set(ready.map(v => v.group))];
  sel.innerHTML = `<option value="">🔇 No voice</option>` + groups.map(g => `<optgroup label="${esc(g)}">${ready.filter(v => v.group === g).map(v => `<option value="${v.id}">${esc(v.name)}</option>`).join('')}</optgroup>`).join('');
  sel.value = want;
  $('#btnAuto').classList.toggle('on', !!S.autoSpeak);
  $('#vOn').checked = voiceOn(); $('#voiceBody').hidden = !voiceOn();
  $('#chVoice').hidden = $('#btnAuto').hidden = !voiceOn();
  const su = voiceInfo?.setup || {};
  const box = $('#voiceSetup');
  if (su.state === 'running') box.innerHTML = `<p class="hint"><span class="spin" style="display:inline-block;vertical-align:middle;margin-right:8px"></span>${esc(su.phase)}</p><div class="bar2"><i style="width:${Math.round((su.progress || 0) * 100)}%"></i></div>`;
  else if (!voiceInfo?.installed) box.innerHTML = `<p class="hint">The selected voice engine isn't downloaded yet.</p><button class="primary" id="vInstall">Download &amp; start</button>`;
  else if (voiceInfo?.engine !== 'kokoro' && voices.some(v => !v.ready)) box.innerHTML = `<p class="hint">${su.state === 'error' ? '⚠️ ' + esc(su.error) + '<br>' : ''}${voices.filter(v => !v.ready).length} voice(s) still need designing.</p><button class="primary" id="vInstall">Design missing voices</button>`;
  else box.innerHTML = `<p class="hint">✓ ${ready.length} voices ready. Pick one per character in the chat header, or below.</p>`;
  const ib = $('#vInstall'); if (ib) ib.onclick = async () => { ib.disabled = true; await fetch('/api/voices/install', { method: 'POST' }); loadVoices(); };
  $('#voiceGrid').innerHTML = voices.map(v => `<div class="vcard ${v.ready ? '' : 'off'}"><small>${esc(v.group)}</small><b>${esc(v.name)}${cur && voiceFor(cur) === v.id ? ' · ' + esc(cur.name) : ''}</b><p title="${esc(v.desc)}">${esc(v.desc)}</p>
    <div class="mbtns">${v.ready ? `${v.sample ? `<button data-vsample="${v.sample}">▶ Sample</button>` : ''}<button data-vtest="${v.id}">💬 Test</button>${cur ? `<button data-vuse="${v.id}">Use for ${esc(cur.name)}</button>` : ''}` : '<span class="hint">not designed yet</span>'}</div></div>`).join('');
  document.querySelectorAll('[data-vsample]').forEach(b => b.onclick = () => { stopSpeak(); curAudio = new Audio(b.dataset.vsample + '?' + Date.now()); curAudio.play(); });
  document.querySelectorAll('[data-vtest]').forEach(b => b.onclick = () => speak(`"Hey you... I've been waiting. Did you miss me as much as I missed you?"`, b.dataset.vtest, b));
  document.querySelectorAll('[data-vuse]').forEach(b => b.onclick = () => { setVoiceFor(cur, b.dataset.vuse); toast(`${cur.name} now uses ${voices.find(v => v.id === b.dataset.vuse)?.name}`); });
  const es = $('#vEngine'); if (voiceInfo?.engines && document.activeElement !== es) { es.innerHTML = Object.entries(voiceInfo.engines).map(([k, e]) => `<option value="${k}">${esc(e.label)}${e.installed ? '' : ' (download)'}</option>`).join(''); es.value = voiceInfo.engine; $('#vGpu').checked = !!voiceInfo.gpu; }
  document.querySelector('.designer').hidden = voiceInfo?.engine === 'kokoro';
  const bn = voiceInfo?.bench; if (bn) $('#vBenchOut').textContent = `Last speed test: ${bn.audio}s of speech generated in ${bn.gen}s on ${bn.gpu ? 'GPU' : 'CPU'} (${bn.speed}× real-time${bn.speed >= 1 ? ', smooth' : ', will have pauses on long replies'}).`;
}
$('#chVoice').onchange = (e) => { if (cur) setVoiceFor(cur, e.target.value); };
$('#vOn').onchange = async (e) => {
  const on = e.target.checked;
  await fetch('/api/voices/power', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ on }) });
  if (!on) { stopSpeak(); S.autoSpeak = false; saveSettings(); }
  toast(on ? '🔊 Voice on: tap 🔊 under a reply, or turn on Auto in the chat header' : '🔇 Voice off'); voiceSig = ''; await loadVoices(); if (cur) renderMsgs();
};
$('#vApply').onclick = async () => { await fetch('/api/voices/engine', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ engine: $('#vEngine').value, gpu: $('#vGpu').checked }) }); toast('Switching voice engine…'); voiceSig = ''; loadVoices(); };
$('#vBench').onclick = async () => { const b = $('#vBench'); b.disabled = true; b.textContent = 'Testing…'; const r = await fetch('/api/voices/bench', { method: 'POST' }).then(r => r.json()).catch(e => ({ error: e.message })); b.disabled = false; b.textContent = '⚡ Speed test'; if (r.error) toast(r.error); voiceSig = ''; loadVoices(); };
$('#btnAuto').onclick = () => { S.autoSpeak = !S.autoSpeak; saveSettings(); if (!S.autoSpeak) stopSpeak(); renderVoiceUI(); toast(S.autoSpeak ? '🔊 Replies will be read aloud' : '🔇 Auto voice off'); };
$('#vdGo').onclick = async () => {
  const name = $('#vdName').value.trim(), desc = $('#vdDesc').value.trim();
  if (!name || !desc) return toast('Give the voice a name and a description.');
  const r = await fetch('/api/voices', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, desc }) }).then(r => r.json());
  if (r.error) return toast(r.error);
  $('#vdName').value = ''; $('#vdDesc').value = ''; toast(`Designing ${name}… this takes a minute or two.`); loadVoices();
};
// power
$('#btnPower').onclick = () => { $('#modal').hidden = false; };
$('#mNo').onclick = () => { $('#modal').hidden = true; };
$('#modal').onclick = (e) => { if (e.target.id === 'modal') $('#modal').hidden = true; };
$('#mApp').onclick = () => { stopSpeak(); $('#btnShutdown').click(); };
const power = (action, extra = {}) => fetch('/api/power', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, ...extra }) }).then(r => r.json()).catch(() => ({}));
function powerOverlay(html) { document.querySelector('#pwrOv')?.remove(); document.body.insertAdjacentHTML('beforeend', `<div id="pwrOv" class="pwrov"><div class="mbox">${html}</div></div>`); }
async function shutdownCountdown(at) {
  powerOverlay(`<h3>⏻ PC shutting down</h3><p class="bigcount" id="pwrCount"></p><p class="hint">Save anything open on the PC.</p><div class="row end"><button class="primary" id="pwrCancel">Cancel shutdown</button></div>`);
  $('#pwrCancel').onclick = async () => { await power('cancel'); document.querySelector('#pwrOv')?.remove(); toast('Shutdown cancelled'); };
  const tick = () => { const s = Math.max(0, Math.round((at - Date.now()) / 1000)); const el = $('#pwrCount'); if (!el) return; el.textContent = s ? `${s} s` : 'Bye 👋'; if (s) setTimeout(tick, 500); };
  tick();
}
$('#mOff').onclick = async () => { const b = $('#mOff'); if (b.dataset.armed !== '1') { b.dataset.armed = '1'; b.querySelector('small').textContent = 'Tap again to confirm'; return; }
  $('#modal').hidden = true; stopSpeak(); const r = await power('shutdown', { delay: 60 }); if (r.at) shutdownCountdown(r.at); else toast('⚠️ Could not shut down'); };
$('#mSleep').onclick = async () => { $('#modal').hidden = true; stopSpeak(); await power('sleep'); powerOverlay('<h3>💤 PC is going to sleep</h3><p class="hint">Wake it with the power button or keyboard. NIGHTDECK will be right where you left it.</p>'); };
power('status').then(r => { if (r.at) shutdownCountdown(r.at); });   // a shutdown started from another device shows here too

// ---------- deck ----------
function renderHero() {
  const h = $('#hero'); $('#helloName').textContent = S.user;
  if (!cur) { h.innerHTML = `<div class="in"><small>GET STARTED</small><h2>Import a character</h2><p>Click ＋ next to Characters to add a card from chub.ai.</p></div>`; h.style.backgroundImage = 'none'; h.onclick = null; return; }
  const last = [...msgs].reverse().find(m => m.text && !m.streaming);
  const cover = cur.data?.extensions?.nightdeck?.cover;
  h.style.backgroundImage = cover ? `url("${cover}")` : cur.avatar ? `url("${cur.avatar}")` : 'none';
  h.classList.toggle('hascover', !!cover);
  h.innerHTML = `<div class="in"><small>CONTINUE</small><h2>${esc(cur.name)}</h2><p>${esc(fill(last?.text || '').replace(/\*/g, ''))}</p><span class="primary">Open chat →</span></div>`;
  h.onclick = () => show('chat');
}
async function renderLanPanel() {   // (renamed: phone.js has its own renderPhone)
  const box = $('#phoneInfo'); if (!box) return;
  try {
    const j = await fetch('/api/lan').then(r => r.json());
    if (!j.local) { $('#phonePanel').hidden = true; return; }
    if (!j.enabled) { box.textContent = 'Phone access is off (lan: false in nightdeck.config.json).'; return; }
    box.innerHTML = j.urls.length ? `On your phone (same Wi-Fi), open:<div class="bigurl">${j.urls.map(esc).join('<br>')}</div>PIN: <b class="pin">${esc(j.pin)}</b><br><span>iPhone: Safari → Share → <b>Add to Home Screen</b> for the full-screen app. If it doesn't load, allow <i>Node.js</i> in the Windows Firewall pop-up (Private networks).</span>`
      : 'No Wi-Fi/LAN address found on this PC.';
  } catch (e) { box.textContent = ''; }
}
function tick() {
  const d = new Date();
  $('#clock').textContent = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  $('#date').textContent = d.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'short' });
}
document.querySelectorAll('[data-go]').forEach(t => t.onclick = () => show(t.dataset.go));

// ---------- wiring ----------
function show(v) {
  document.querySelectorAll('.view').forEach(x => x.classList.toggle('on', x.id === 'view-' + v));
  document.querySelectorAll('nav button').forEach(b => b.classList.toggle('act', b.dataset.view === v));
  document.body.dataset.view = v;
  if (v === 'chat' && !cur && chars[0]) openChar(chars[0]);
}
document.querySelectorAll('nav button').forEach(b => b.onclick = () => show(b.dataset.view));
const input = $('#input');
input.addEventListener('input', () => { input.style.height = 'auto'; input.style.height = Math.min(input.scrollHeight, 200) + 'px'; });
input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } });
async function send() {
  if (!cur || busy) return;
  stopSpeak();
  const t = input.value.trim();
  if (t) { msgs.push({ role: 'user', text: t }); input.value = ''; input.style.height = 'auto'; }
  else if (msgs[msgs.length - 1]?.role !== 'user') return;
  if (isGroup()) speaker = pickSpeaker(t);
  if (t && isAdventure()) autoCheck(t);
  await streamReply();
}
$('#btnSend').onclick = send;
$('#btnStop').onclick = () => { abortCtl?.abort(); fetch('/kobold/api/extra/abort', { method: 'POST' }).catch(() => {}); };
function revertRel(m) { if (!m?.rel || !chatState) return; const r = relState(m.who || cur.file); r.affection = clamp(r.affection - m.rel.a); r.trust = clamp(r.trust - m.rel.t); r.lastChange = null; renderRel(); }
$('#btnRegen').onclick = async () => { if (busy || !cur) return; await pendingState; if (msgs[msgs.length - 1]?.role === 'char' && msgs.length > 1) { const old = msgs.pop(); revertRel(old); if (isGroup()) speaker = charOf(old); } renderMsgs(); streamReply(); };
$('#btnUndo').onclick = async () => { if (busy || msgs.length <= 1) return; await pendingState; revertRel(msgs.pop()); renderMsgs(); saveChat(); };
$('#btnPic').onclick = chatPicture;
$('#btnEditChar').onclick = () => { if (!cur) return; if (isGroup()) return openGroupSheet(cur); if (window.editCharacter) window.editCharacter(cur); };
$('#btnReset').onclick = () => openChatsSheet();
$('#sheet').addEventListener('click', (e) => { if (e.target.id === 'sheet' && !$('#sheet').classList.contains('gen')) closeSheet(); });
$('#importCard').onchange = async (e) => {
  const f = e.target.files[0]; if (!f) return;
  const buf = await f.arrayBuffer();
  try { f.name.toLowerCase().endsWith('.png') ? parsePngCard(buf) : JSON.parse(new TextDecoder().decode(buf)); }
  catch (err) { alertBar('That file is not a character card: ' + err.message); show('studio'); return; }
  await fetch('/api/characters?file=' + encodeURIComponent(f.name), { method: 'POST', body: buf });
  await loadChars(); const c = chars.find(x => x.file === f.name.replace(/[^\w.\- ]/g, '_')); if (c) openChar(c);
};

(async () => {
  bindSettings();
  await loadStyles();
  await loadVoices();
  await loadChars();
  loadGallery();
  let last = null; try { last = localStorage.getItem('nh_last'); } catch (e) {}
  const c = chars.find(x => x.file === last) || chars[0];
  if (c) await openChar(c, false); else renderHero();
  tick(); setInterval(tick, 10000); renderLanPanel();
  pollStatus(); setInterval(pollStatus, 2500);
})();

// ➕ menu in the composer
$('#btnMore').onclick = (e) => { e.stopPropagation(); $('#moreMenu').hidden = !$('#moreMenu').hidden; };
$('#moreMenu').addEventListener('click', () => { setTimeout(() => { $('#moreMenu').hidden = true; }, 50); });
document.addEventListener('click', (e) => { if (!e.target.closest('.morewrap')) $('#moreMenu').hidden = true; });
setInterval(() => { const d = document.querySelector('#btnMore .mdot'); if (d) d.hidden = !(chatState?.director?.text || chatState?.mode === 'text'); }, 1500);

document.querySelectorAll('[data-pwr]').forEach(b => b.onclick = () => { $('#modal').hidden = false; const t = $('#' + b.dataset.pwr); if (b.dataset.pwr === 'mOff') { t.dataset.armed = ''; t.querySelector('small').textContent = 'Tap to confirm: shuts down in 60 seconds, you can still cancel'; } t.focus(); t.classList.add('pulse'); setTimeout(() => t.classList.remove('pulse'), 900); });

document.addEventListener('click', (e) => { const b = e.target.closest?.('[data-openthread]'); if (!b) return; show('phone'); if (typeof openThread === 'function') openThread(b.dataset.openthread); });

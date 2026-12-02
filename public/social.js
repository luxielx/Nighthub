// ---------- ✨ Glimmer: a small social network inside the phone (only girls from worlds with phones) ----------
// Cheap by design: posts are text first, photos stay locked until you tap them, new posts come in small batches only while the PC is idle.
const SOC = { doc: null, view: 'feed', busy: false, saving: null };
async function socLoad() { if (!SOC.doc) { SOC.doc = await fetch('/api/kv/social').then(r => r.json()).catch(() => ({})); SOC.doc.posts ||= []; SOC.doc.profiles ||= {}; SOC.doc.me ||= { handle: '@' + String(S.user || 'you').toLowerCase().replace(/\W+/g, ''), bio: '' }; } return SOC.doc; }
function socSave() { clearTimeout(SOC.saving); SOC.saving = setTimeout(() => fetch('/api/kv/social', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ doc: { ...SOC.doc, posts: SOC.doc.posts.slice(0, 300) } }) }), 600); }
const socGirls = () => contacts().filter(c => phoneWorld(c));
const byFile = (f) => chars.find(c => c.file === f);
const ago = (t) => { const m = (Date.now() - t) / 6e4; return m < 1 ? 'now' : m < 60 ? Math.round(m) + 'm' : m < 1440 ? Math.round(m / 60) + 'h' : Math.round(m / 1440) + 'd'; };
const socIdle = () => !(typeof WORK !== 'undefined' && (WORK.qp || (WORK.lq || []).some(t => /glimmer/i.test(t.label))));   // queues behind the story; one Glimmer item waiting at a time
// what she knows about you on Glimmer (used by her texts)
function socialNote(c) {
  const d = SOC.doc; if (!d) return '';
  const recent = d.posts.filter(p => Date.now() - p.t < 4 * 864e5);
  const lines = [];
  for (const p of recent) {
    if (p.by === c.file && p.likes?.includes('me')) lines.push(`${S.user} liked your Glimmer post "${p.text.slice(0, 60)}"`);
    for (const cm of p.comments || []) if (cm.by === 'me' && p.by === c.file) lines.push(`${S.user} commented on your post: "${cm.text.slice(0, 80)}"`);
    if (p.by === 'me') lines.push(`${S.user} posted on Glimmer: "${p.text.slice(0, 80)}"${p.likes?.includes(c.file) ? ' (you liked it)' : ''}`);
  }
  return lines.length ? `\n[On Glimmer, the social app, recently]\n- ${lines.slice(0, 4).join('\n- ')}` : '';
}
async function ensureProfiles() {
  const d = await socLoad(), need = socGirls().filter(c => !d.profiles[c.file]).slice(0, 6); if (!need.length) return;
  try {
    const j = await strictJSON('You write social media profiles for characters in an anime romance game. One JSON object only. Never use double quotes inside strings.',
      need.map(c => `${c.name}: ${String(c.data?.description || '').slice(0, 300)}`).join('\n') + `\n\nReturn {"profiles":[{"name":"","handle":"@something fitting her","bio":"short bio in her voice, may use emoji","followers":1234}]}`, 700, 0.9, j => Array.isArray(j.profiles));
    for (const c of need) { const p = j.profiles.find(x => x.name === c.name) || {}; d.profiles[c.file] = { handle: p.handle || '@' + c.name.toLowerCase().replace(/\W+/g, ''), bio: p.bio || '', followers: +p.followers || 100 + Math.floor(Math.random() * 5000) }; }
    socSave();
  } catch (e) { for (const c of need) d.profiles[c.file] ||= { handle: '@' + c.name.toLowerCase().replace(/\W+/g, ''), bio: '', followers: 300 }; socSave(); }
}
// one new post from a girl (text + maybe a locked photo + maybe comments from other girls)
async function genPost(c) {
  const d = await socLoad(), mates = socMates(c), others = mates.map(x => `${x.name} (${socWho(x)})`);
  const act = typeof nowActivity === 'function' ? nowActivity(c) : null, last = d.posts.filter(p => p.by === c.file).slice(0, 3).map(p => p.text);
  const j = await strictJSON(`You are ${c.name} posting on Glimmer, a social app. One JSON object only. Never use double quotes inside strings.`,
    `${c.name}: ${String(c.data?.description || '').slice(0, 600)}\nPersonality: ${String(c.data?.personality || '').slice(0, 300)}\nNow: ${typeof nowText === 'function' ? nowText() : ''}${typeof moodLine === 'function' ? `, she feels ${moodLine(c)}` : ''}${act ? `, she is usually ${act.doing} at ${act.place}` : ''}.\nHer last posts: ${last.join(' | ') || 'none'}\n` +
    `People from her world who follow her: ${others.join('; ') || 'nobody'}.\n\nWrite one new post in her voice (casual, emoji welcome). Return {"text":"the post, 1-3 sentences","photo":"what her attached photo shows, or empty","comments":[{"who":"name","text":"short comment in her voice","re":0}]}. Comments only from people who would really react to THIS post, given who they are to her (often nobody). "re" is the number of the earlier comment it answers (1 = first comment), or 0 for a new comment. ${c.name} herself may answer a comment, and the others may answer each other. 0-4 comments.`,
    420, 0.95, j => j.text);
  const post = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 5), by: c.file, text: j.text, t: Date.now(), likes: [], comments: [],
    photo: j.photo ? { desc: j.photo, state: 'locked' } : null };
  socThread(post, j.comments, [c, ...mates], Math.random() < 0.65 ? 4 : 0);   // situational: some posts get no chatter at all
  socGirls().forEach(o => { if (o.file !== c.file && Math.random() < 0.4) post.likes.push(o.file); });
  d.posts.unshift(post); socSave(); return post;
}
// ---- comments: threads, replies ----
const cmId = (cm) => cm.id || ('c' + cm.t + (cm.by || '').slice(0, 6));
const cmClean = (t) => String(t || '').replace(/\*[^*]*\*/g, '').replace(/\([^)]*\)/g, m => /\p{Extended_Pictographic}/u.test(m) ? m.slice(1, -1) : '').replace(/\s+/g, ' ').trim().replace(/^["“]+|["”]+$/g, '').trim();   // a comment is typed text: no *actions*
const newCmId = () => 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
const cardWorld = (c) => { const nd = c?.data?.extensions?.nightdeck || {}; return nd.world || nd.rpg?.world || null; };
const socMates = (c) => { const w = cardWorld(c); return socGirls().filter(x => x.file !== c.file && cardWorld(x) === w); };   // only girls from the same world know each other (girls with no world share the everyday one)
const socWho = (c) => String(c.data?.description || '').replace(/\s+/g, ' ').slice(0, 90);
// who a comment answers (old saved replies had no link: hers on her own post answered your last comment)
function cmParent(p, cm) {
  const cs = p.comments || [];
  if (cm.replyTo) return cs.find(x => cmId(x) === cm.replyTo) || null;
  if (cm.by !== 'me' && cm.by === p.by) { const k = cs.indexOf(cm); for (let i = k - 1; i >= 0; i--) if (cs[i].by === 'me') return cs[i]; }
  return null;
}
const cmName = (by) => by === 'me' ? S.user : byFile(by)?.name || '?';
const cmHandle = (by) => by === 'me' ? (SOC.doc?.me?.handle || '@you') : (SOC.doc?.profiles?.[by]?.handle || '@' + cmName(by).split(' ')[0].toLowerCase());
// add AI-written comments; "re" = 1-based number of an earlier comment in this batch
function socThread(p, list, people, max = 4) {
  const added = [];
  for (const x of (list || []).slice(0, max)) {
    const o = people.find(c => c.name === x.who || c.name.split(' ')[0] === String(x.who || '').split(' ')[0]); if (!o || !x.text) continue;
    const par = +x.re > 0 ? added[+x.re - 1] : null;
    const cm = { id: newCmId(), by: o.file, text: cmClean(x.text), t: Date.now() + (added.length + 1) * 45e3 };
    if (par && par.by !== o.file) cm.replyTo = cmId(par);
    (p.comments ||= []).push(cm); added.push(cm);
  }
  return added.length;
}
// the thread a comment sits in, as text for the prompt
function cmThread(p, cm) { const chain = []; for (let x = cm; x && chain.length < 5; x = cmParent(p, x)) chain.unshift(x); return chain.map(x => `${cmName(x.by)}: ${x.text}`).join('\n'); }
// who should answer one of your comments: the girl you replied to, or the girl whose post it is
function answerer(p, cm) { const par = cmParent(p, cm); if (par && par.by !== 'me') return par.by; return p.by !== 'me' ? p.by : null; }
const answered = (p, cm, who) => cm.ans || (p.comments || []).some(x => x.by === who && x.t > cm.t && (x.replyTo ? x.replyTo === cmId(cm) : true));
async function answerMe(p, cm) {
  const who = answerer(p, cm), c = who && byFile(who); cm.ans = true; if (!c) return 0;
  const post = `${p.by === 'me' ? S.user : cmName(p.by)} posted: ${p.text}`;
  const r = await llmOnce(`You are ${c.name} replying to ${S.user} in the comments on Glimmer, a social app. One short typed reply in your voice, emoji welcome, no quotes, no name prefix, no *actions*.${typeof moodLine === 'function' ? ` You feel ${moodLine(c)}.` : ''}`,
    `${post}\nComments:\n${cmThread(p, cm)}\n${c.name}'s reply to ${S.user}:`, 70, 0.9);
  const text = cmClean(r).replace(new RegExp('^' + c.name.split(' ')[0] + '\\s*:\\s*', 'i'), ''); if (!text) return 0;
  p.comments.push({ id: newCmId(), by: c.file, text, t: Date.now(), replyTo: cmId(cm) });
  // sometimes another girl from her world chimes in under it
  const mates = socMates(c).filter(x => (p.comments || []).some(y => y.by === x.file) || x.file === p.by);
  if (mates.length && Math.random() < 0.25) try {
    const o = mates[Math.floor(Math.random() * mates.length)], last = p.comments[p.comments.length - 1];
    const r2 = await llmOnce(`You are ${o.name} adding a short comment on Glimmer. One line in your voice, no quotes, no name prefix. Write SKIP if you would not join in.`, `${post}\nComments:\n${threadText(p, last)}\n${o.name}:`, 60, 0.9);
    if (r2 && !/^\s*skip/i.test(r2)) p.comments.push({ id: newCmId(), by: o.file, text: cmClean(r2), t: Date.now() + 30e3, replyTo: cmId(last) });
  } catch (e) {}
  return 1;
}
// girls answer your comments; girls react to your posts. o.now = you are waiting for it (runs now, not queued); o.post = only that post
async function socReplies(o = {}) {
  const d = await socLoad(); let did = 0;
  for (const p of d.posts.slice(0, 30)) {
    if (o.post && p.id !== o.post) continue;
    if (did >= (o.now ? 4 : 2)) break;
    if (p.by === 'me' && p.pending) {
      const girls = socGirls().slice(0, 10);
      const j = await strictJSON('You write reactions from several characters to a post on a social app. One JSON object only. Never use double quotes inside strings.',
        `${S.user} posted: ${p.text}\nPeople who saw it: ${girls.map(c => `${c.name} (${socWho(c)}; feels about him: ${typeof stageOf === 'function' ? stageOf(herAff(c))[1] : 'friendly'})`).join('; ')}\nGirls from the same world know each other: ${[...new Set(girls.map(cardWorld))].map(w => girls.filter(c => cardWorld(c) === w).map(c => c.name).join(' & ')).filter(x => x.includes('&')).join('; ') || 'none'}.\n` +
        `Return {"comments":[{"who":"name","text":"short comment in her voice","re":0}]} with 1-4 comments from the people most likely to comment. "re" is the number of an earlier comment it answers (1 = first), or 0. Only girls who know each other answer each other.`, 450, 0.9, j => Array.isArray(j.comments));
      const thr = (j.comments || []).filter(x => { if (!(+x.re > 0)) return true; const a = girls.find(c => c.name === x.who), b = girls.find(c => c.name === j.comments[+x.re - 1]?.who); return a && b && cardWorld(a) === cardWorld(b); });
      socThread(p, thr, girls, 4); p.pending = false; did++; continue;
    }
    for (const cm of (p.comments || []).filter(x => x.by === 'me' && !x.ans)) {
      const who = answerer(p, cm); if (!who || answered(p, cm, who)) { cm.ans = true; continue; }
      did += await answerMe(p, cm); if (did >= (o.now ? 4 : 2)) break;
    }
  }
  if (did) socSave(); return did;
}
async function socRefresh(n = 2, now = false) {
  if (SOC.busy) return; SOC.busy = true; renderSocialIf();
  try {
    await ensureProfiles(); const g = socGirls(); if (!g.length) return;
    const d = await socLoad(), recent = new Set(d.posts.slice(0, 4).map(p => p.by));
    const pick = g.filter(c => !recent.has(c.file)).concat(g).slice(0, Math.max(1, n));
    for (const c of pick.sort(() => Math.random() - 0.5).slice(0, n)) await genPost(c, { now });
    await socReplies(); d.lastAuto = Date.now(); socSave();
  } catch (e) { toast('⚠️ Glimmer: ' + e.message); }
  SOC.busy = false; renderSocialIf();
}
async function socPhoto(p) {
  if (!p.photo || p.photo.state !== 'locked') return;
  const c = byFile(p.by), tags = c ? await charTags(c) : '';
  // the same picture dialog as everywhere: model, art style, prompt, add-ons, pose / style from a picture
  const o = await genDialog({ kind: 'image', ctx: 'glimmer', title: `📷 ${c ? c.name + "'s" : 'Glimmer'} photo`, base: `${c ? 'solo, 1girl, ' + tags + ', ' : ''}${p.photo.desc}, social media photo, candid`, char: c, go: '📷 Load the photo' });
  if (!o) return;
  p.photo.state = 'loading'; renderSocialIf();
  try { o.count = 1; o.faceWeight = 0.45; const r = await runImages(o, () => {}); if (!r[0]) throw new Error('The picture failed'); p.photo = { ...p.photo, state: 'ready', url: r[0].url }; addToGallery?.([{ ...r[0], kind: 'img', place: 'glimmer' }], c?.file || null); }
  catch (e) { p.photo.state = 'locked'; toast('⚠️ ' + e.message); }
  socSave(); renderSocialIf();
}
// ----- UI (inside the phone) -----
function openSocial(view = 'feed') { PHONE.view = 'social'; SOC.view = view; socLoad().then(() => { renderPhone(); if (!SOC.doc.posts.length && socIdle()) socRefresh(2); else ensureProfiles().then(renderSocialIf); }); }
function renderSocialIf() { if (PHONE.open && PHONE.view === 'social') renderPhone(); }
function commentsHtml(p) {
  const cs = p.comments || []; if (!cs.length) return '';
  const root = (cm) => { let x = cm, n = 0; while (n++ < 20) { const up = cmParent(p, x); if (!up) return x; x = up; } return x; };
  const kids = new Map(); for (const cm of cs) { const r = root(cm); if (r !== cm) { if (!kids.has(r)) kids.set(r, []); kids.get(r).push(cm); } }
  const one = (cm, sub) => { const c = cm.by === 'me' ? null : byFile(cm.by), par = sub ? cmParent(p, cm) : null;
    const av = cm.by === 'me' ? `<div class="ini">${esc((S.user || '?')[0])}</div>` : c ? avatarHtml(c) : '';
    return `<div class="gcm ${sub ? 'sub' : ''} ${cm.by === 'me' ? 'mine' : ''}"><span class="gcav">${av}</span><div class="gcb"><div class="gcbub"><b>${esc(cmName(cm.by))}</b>${par && sub ? `<span class="gcto">↳ ${esc(cmHandle(par.by))}</span>` : ''} ${esc(cmClean(cm.text) || cm.text)}</div>
      <div class="gcmeta">${ago(cm.t)}${cm.by !== 'me' ? ` · <button data-rp="${p.id}|${esc(cmId(cm))}">Reply</button>` : ''}</div></div></div>`; };
  return `<div class="gcms">${cs.filter(cm => root(cm) === cm).map(r => one(r, false) + (kids.get(r) || []).sort((a, b) => a.t - b.t).map(k => one(k, true)).join('')).join('')}</div>`;
}
function postHtml(p) {
  const d = SOC.doc, c = p.by === 'me' ? null : byFile(p.by), prof = p.by === 'me' ? d.me : d.profiles[p.by] || {};
  const name = p.by === 'me' ? S.user : c?.name || '?', av = p.by === 'me' ? `<div class="ini">${esc((S.user || '?')[0])}</div>` : c ? avatarHtml(c) : '';
  const photo = !p.photo ? '' : p.photo.state === 'ready' ? `<img class="gpimg" src="${p.photo.url}">` : p.photo.state === 'loading' ? '<div class="gplock busy"><span class="spin"></span> Loading photo…</div>' : `<button class="gplock" data-photo="${p.id}">📷 Photo · tap to load<small>${esc(p.photo.desc.slice(0, 70))}</small></button>`;
  const liked = p.likes?.includes('me');
  return `<div class="gpost"><div class="gph" ${p.by !== 'me' ? `data-prof="${esc(p.by)}"` : 'data-me="1"'}>${av}<div><b>${esc(name)}</b><small>${esc(prof.handle || '')} · ${ago(p.t)}</small></div></div>
    <p>${esc(p.text)}</p>${photo}
    <div class="gpa"><button class="${liked ? 'on' : ''}" data-like="${p.id}">${liked ? '❤️' : '🤍'} ${p.likes?.length || 0}</button><span>💬 ${p.comments?.length || 0}</span></div>
    ${commentsHtml(p)}
    ${SOC.rt?.post === p.id ? `<div class="grto">↳ Replying to <b>${esc(cmName(SOC.rt.by))}</b><button data-rtx="1">✕</button></div>` : ''}<div class="gcin"><input placeholder="${SOC.rt?.post === p.id ? 'Reply to ' + esc(cmName(SOC.rt.by).split(' ')[0]) + '…' : 'Comment…'}" data-cin="${p.id}"><button data-cgo="${p.id}">➤</button></div></div>`;
}
function renderSocial(scr) {
  const d = SOC.doc; if (!d) { scr.innerHTML = '<p class="hint">Loading…</p>'; return; }
  const v = SOC.view, unread = typeof unreadTotal === 'function' ? unreadTotal() : 0;
  const top = `<div class="phead gtop"><button class="pback" id="gBack">‹</button><h3 class="glogo">Glimmer</h3>${v === 'me' ? '<button class="pback gset-btn" data-gv="settings" title="Settings">⚙</button>' : ''}</div>`;
  const tabs = `<div class="gnav"><button class="${v === 'feed' ? 'on' : ''}" data-gv="feed">🏠<span>Feed</span></button><button class="${v === 'dms' ? 'on' : ''}" data-gv="dms">💬<span>Chats</span>${unread ? `<em>${unread}</em>` : ''}</button><button class="${v === 'me' || v === 'settings' ? 'on' : ''}" data-gv="me">👤<span>Profile</span></button></div>`;
  let body = '';
  if (v === 'feed') body = `<div class="gbar"><button class="ghost sm" id="gRefresh" ${SOC.busy ? 'disabled' : ''}>${SOC.busy ? 'Loading new posts…' : '↻ New posts'}</button>${!socIdle() ? '<small class="hint">The PC is busy; new posts wait</small>' : ''}</div>` +
    (d.posts.length ? d.posts.slice(0, 60).map(postHtml).join('') : `<p class="hint gempty">${socGirls().length ? 'Nothing yet. Tap New posts.' : 'Nobody you know is on Glimmer yet: only girls from worlds with phones use it.'}</p>`);
  else if (v === 'dms') {
    const ppl = contacts().map(c => ({ c, t: PHONE.threads[c.file] })).sort((a, b) => (b.t?.last?.t || 0) - (a.t?.last?.t || 0));
    const posted = new Set(d.posts.filter(p => p.by !== 'me' && Date.now() - p.t < 864e5).map(p => p.by));
    const ring = socGirls().sort((a, b) => posted.has(b.file) - posted.has(a.file));
    body = (ring.length ? `<div class="gstories">${ring.map(c => `<button class="gstory ${posted.has(c.file) ? 'new' : ''}" data-prof="${esc(c.file)}"><span>${avatarHtml(c)}</span><small>${esc(c.name.split(' ')[0])}</small></button>`).join('')}</div>` : '') +
      `<div class="plist">${ppl.map(({ c, t }) => { const dev = PHONE.dev[c.file]; return `<button class="pcontact" data-pc="${esc(c.file)}">${avatarHtml(c)}<div><b>${esc(c.name)}</b><small>${t?.last ? esc((t.last.from === 'me' ? 'You: ' : '') + (t.last.media ? (t.last.media.kind === 'video' ? '🎬 Video' : '📷 Photo') : t.last.img ? '📷 Photo' : t.last.text)).slice(0, 60) : phoneWorld(c) ? 'Say hi' : 'Write to her'}${!phoneWorld(c) ? ` · via ${esc(dev?.name || 'her world\'s way')}` : ''}</small></div><span>${t?.last ? timeLbl(t.last.t) : ''}${t?.unread ? `<em>${t.unread}</em>` : ''}</span></button>`; }).join('') || '<p class="hint gempty">No one to message yet. Meet someone first.</p>'}</div>`;
  }
  else if (v === 'me') body = `<div class="gprof"><div class="ini big">${esc((S.user || '?')[0])}</div><b>${esc(S.user)}</b><small>${esc(d.me.handle)}</small><p>${esc(d.me.bio || 'No bio yet.')}</p></div>
    <div class="gcompose"><textarea id="gText" rows="3" placeholder="What's on your mind?"></textarea><div class="row end"><button class="primary sm" id="gPost">Post</button></div></div>` + d.posts.filter(p => p.by === 'me').map(postHtml).join('');
  else if (v === 'settings') body = `<div class="gset"><label class="glabel">Your handle<input id="gHandle" value="${esc(d.me.handle)}"></label><label class="glabel">Your bio<input id="gBio" value="${esc(d.me.bio || '')}"></label>
    <label class="row" style="gap:8px;margin:10px 0"><input type="checkbox" id="gAuto" ${S.socialAuto !== false ? 'checked' : ''}> New posts in the background (only while the PC is idle)</label><p class="hint">Off = nothing is generated until you tap New posts. Photos are always drawn only when you tap them.</p>
    <div class="row end"><button class="primary sm" id="gSaveSet">Save</button></div></div>`;
  else if (v.startsWith('prof:')) { const f = v.slice(5), c = byFile(f), p = d.profiles[f] || {};
    body = `<div class="gprof">${c ? avatarHtml(c) : ''}<b>${esc(c?.name || '')}</b><small>${esc(p.handle || '')} · ${(p.followers || 0).toLocaleString()} followers</small><p>${esc(p.bio || '')}</p><div class="row" style="gap:6px;justify-content:center"><button class="ghost sm" id="gDm">Message</button>${c && phoneWorld(c) ? `<button class="ghost sm" id="gNowPost" title="She posts right now">⚡ Post now</button>` : ''}</div></div>` + d.posts.filter(x => x.by === f).map(postHtml).join(''); }
  scr.innerHTML = top + `<div class="gfeed ${v === 'dms' ? 'gdms' : ''}">${body}</div>` + tabs;
  scr.querySelectorAll('[data-pc]').forEach(b => b.onclick = () => openThread(b.dataset.pc));
  scr.querySelector('#gBack').onclick = () => { PHONE.view = 'home'; renderPhone(); };
  scr.querySelectorAll('[data-gv]').forEach(b => b.onclick = () => { SOC.view = b.dataset.gv; renderPhone(); });
  scr.querySelectorAll('[data-prof]').forEach(b => b.onclick = () => { SOC.view = 'prof:' + b.dataset.prof; renderPhone(); });
  scr.querySelectorAll('[data-photo]').forEach(b => b.onclick = () => socPhoto(d.posts.find(p => p.id === b.dataset.photo)));
  scr.querySelectorAll('[data-like]').forEach(b => b.onclick = () => { const p = d.posts.find(x => x.id === b.dataset.like); p.likes ||= []; const i = p.likes.indexOf('me'); i >= 0 ? p.likes.splice(i, 1) : p.likes.push('me'); socSave(); renderPhone(); });
  scr.querySelectorAll('[data-rp]').forEach(b => b.onclick = () => { const [pid, cid] = b.dataset.rp.split('|'), p = d.posts.find(x => x.id === pid), cm = p?.comments?.find(x => cmId(x) === cid); if (!cm) return; SOC.rt = { post: pid, cid, by: cm.by }; renderPhone(); setTimeout(() => document.querySelector(`[data-cin="${pid}"]`)?.focus(), 30); });
  scr.querySelectorAll('[data-rtx]').forEach(b => b.onclick = () => { SOC.rt = null; renderPhone(); });
  scr.querySelectorAll('[data-cin]').forEach(i => i.onkeydown = (e) => { if (e.key === 'Enter') scr.querySelector(`[data-cgo="${i.dataset.cin}"]`)?.click(); });
  scr.querySelectorAll('[data-cgo]').forEach(b => b.onclick = async () => {
    const id = b.dataset.cgo, inp = scr.querySelector(`[data-cin="${id}"]`), t = inp.value.trim(); if (!t) return; const p = d.posts.find(x => x.id === id);
    const cm = { id: newCmId(), by: 'me', text: t, t: Date.now() }; if (SOC.rt?.post === id) cm.replyTo = SOC.rt.cid; SOC.rt = null;
    (p.comments ||= []).push(cm); socSave(); renderPhone();
    const who = answerer(p, cm); if (!who) return;
    toast(`💬 ${cmName(who).split(' ')[0]} is replying…`);
    try { await socReplies({ now: true, post: id }); } catch (e) { toast('⚠️ ' + e.message); } renderSocialIf();   // you are waiting for it: runs now, not queued
  });
  const on = (id, fn) => { const e = scr.querySelector('#' + id); if (e) e.onclick = fn; };
  on('gRefresh', () => socRefresh(2, true));   // you asked: right now, not queued
  on('gNowPost', async () => { const f = SOC.view.slice(5), c = byFile(f); if (!c || SOC.busy) return; SOC.busy = true; toast(`⚡ ${c.name} is posting…`); try { await genPost(c, { now: true }); } catch (e) { toast('⚠️ ' + e.message); } SOC.busy = false; renderPhone(); });
  on('gPost', () => { const t = scr.querySelector('#gText').value.trim(); if (!t) return; const p = { id: Date.now().toString(36), by: 'me', text: t, t: Date.now(), likes: [], comments: [], pending: true };
    socGirls().forEach(c => { if (Math.random() < 0.25 + herAff(c) / 150) p.likes.push(c.file); }); d.posts.unshift(p); socSave(); renderPhone();
    socReplies({ now: true, post: p.id }).then(() => renderSocialIf()).catch(e => toast('⚠️ ' + e.message)); });
  on('gSaveSet', () => { d.me.handle = scr.querySelector('#gHandle').value.trim() || d.me.handle; d.me.bio = scr.querySelector('#gBio').value.trim(); S.socialAuto = scr.querySelector('#gAuto').checked; saveSettings(); socSave(); toast('Saved'); SOC.view = 'me'; renderPhone(); });
  on('gDm', () => openThread(v.slice(5)));
}
// background: one new post every ~90 min, only while the PC is idle and the switch is on
setInterval(async () => { const d = await socLoad(); if (S.socialAuto === false || !idleLife() || !socIdle() || SOC.busy || !socGirls().length) return; if (Date.now() - (d.lastAuto || 0) < 90 * 60e3) { await socReplies(); return; } socRefresh(1); }, 10 * 60e3);
socLoad();

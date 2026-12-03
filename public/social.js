// ---------- ✨ Glimmer: a small social network inside the phone (only girls from worlds with phones) ----------
// Cheap by design: posts are text first, photos stay locked until you tap them, new posts come in small batches only while the PC is idle.
const SOC = { doc: null, view: 'dms', busy: false, saving: null };
async function socLoad() { if (!SOC.doc) { SOC.doc = await fetch('/api/kv/social').then(r => r.json()).catch(() => ({})); SOC.doc.posts ||= []; SOC.doc.profiles ||= {}; SOC.doc.me ||= { handle: '@' + String(S.user || 'you').toLowerCase().replace(/\W+/g, ''), bio: '' }; SOC.doc.me.worlds ||= {}; SOC.doc.follows ||= {}; SOC.doc.hints ||= {}; } return SOC.doc; }
function socSave() { clearTimeout(SOC.saving); SOC.saving = setTimeout(() => fetch('/api/kv/social', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ doc: { ...SOC.doc, posts: SOC.doc.posts.slice(0, 300) } }) }), 600); }
const socGirls = () => chars.filter(c => cardKind(c) === 'character' && !isGroup(c) && phoneWorld(c) && (SOC.doc?.follows?.[c.file]?.me || (typeof plHas === 'function' && PL.doc?.grandfathered ? plHas(c.file) === true : contacts().includes(c))));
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
    if (p.by === 'me') lines.push(`${S.user} posted on Glimmer: "${p.text.slice(0, 80)}"${p.photo?.caption ? ` with a photo (${p.photo.caption.slice(0, 120)})` : ''}${p.likes?.includes(c.file) ? ' (you liked it)' : ''}`);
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
  const d = await socLoad(), mates = socMates(c), others = mates.map(x => `${x.name} (${socWho(x)})`), hint = d.hints[c.file], story = !hint && Math.random() < 0.35;
  const act = typeof nowActivity === 'function' ? nowActivity(c) : null, last = d.posts.filter(p => p.by === c.file).slice(0, 3).map(p => p.text);
  const j = await strictJSON(`You are ${c.name} posting on Glimmer, a social app. One JSON object only. Never use double quotes inside strings.`,
    `${c.name}: ${String(c.data?.description || '').slice(0, 600)}\nPersonality: ${String(c.data?.personality || '').slice(0, 300)}\nNow: ${typeof nowText === 'function' ? nowText() : ''}${typeof moodLine === 'function' ? `, she feels ${moodLine(c)}` : ''}${act ? `, she is usually ${act.doing} at ${act.place}` : ''}.\nHer last posts: ${last.join(' | ') || 'none'}\n` +
    `People from her world who follow her: ${others.join('; ') || 'nobody'}.${hint ? `\nWhat just happened to her: ${hint.text} Post about it vaguely (no names; friends may tease her in the comments).` : ''}${story ? '\nThis is a 24-hour STORY: a quick moment of her day, very short, with a photo.' : ''}${SOC.doc?.follows?.[c.file]?.her && herAff(c) >= 48 && Math.random() < 0.3 ? `\nShe may tag ${S.user} as ${d.me.handle} if it fits.` : ''}\n\nWrite one new post in her voice (casual, emoji welcome). Return {"text":"the post, 1-3 sentences","photo":"what her attached photo shows, or empty","comments":[{"who":"name","text":"short comment in her voice","re":0}]}. Comments only from people who would really react to THIS post, given who they are to her (often nobody). "re" is the number of the earlier comment it answers (1 = first comment), or 0 for a new comment. ${c.name} herself may answer a comment, and the others may answer each other. 0-4 comments.`,
    420, 0.95, j => j.text);
  const post = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 5), by: c.file, text: j.text, t: Date.now(), likes: [], comments: [],
    photo: j.photo ? { desc: j.photo, state: 'locked' } : story ? { desc: j.text, state: 'locked' } : null, story: story || undefined };
  if (hint) { delete d.hints[c.file]; post.aboutDate = true; }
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
// she answered it = a comment of hers placed after yours that replies to it (or replies to nothing). By position, not time: comments that "arrive over time" carry future times
const answered = (p, cm, who) => { const cs = p.comments || [], k = cs.indexOf(cm); return !!cm.ans || cs.slice(k + 1).some(x => x.by === who && (x.replyTo ? x.replyTo === cmId(cm) : !cm.replyTo)); };
// a girl's name in front of her own comment ("Juni: …", "# Juni …") is not part of it
const stripWho = (t, c) => String(t || '').replace(new RegExp('^[#*\\s]*' + c.name.split(' ')[0].replace(/\W/g, '') + '\\b\\s*[:\\-—]?\\s*', 'i'), '').trim();
async function answerMe(p, cm) {
  const who = answerer(p, cm), c = who && byFile(who); cm.ans = true; if (!c) return 0;
  const post = `${p.by === 'me' ? S.user : cmName(p.by)} posted: ${p.text}${p.photo?.caption ? ` [photo: ${p.photo.caption}]` : p.photo?.desc ? ` [photo: ${p.photo.desc}]` : ''}`;
  const r = await llmOnce(`You are ${c.name} replying to ${S.user} in the comments on Glimmer, a social app. One short typed reply in your voice, emoji welcome, no quotes, no name prefix, no *actions*.${typeof moodLine === 'function' ? ` You feel ${moodLine(c)}.` : ''}`,
    `${post}\nComments:\n${cmThread(p, cm)}\n${c.name}'s reply to ${S.user}:`, 70, 0.9);
  const text = stripWho(cmClean(r), c); if (!text) return 0;
  p.comments.push({ id: newCmId(), by: c.file, text, t: Math.max(Date.now(), cm.t + 1000), replyTo: cmId(cm) });
  // sometimes another girl from her world chimes in under it
  const waiting = new Set((p.comments || []).filter(x => x.by === 'me' && !x.ans && x !== cm).map(x => answerer(p, x)));
  const mates = socMates(c).filter(x => ((p.comments || []).some(y => y.by === x.file) || x.file === p.by) && !waiting.has(x.file));
  if (mates.length && Math.random() < 0.25) try {
    const o = mates[Math.floor(Math.random() * mates.length)], last = p.comments[p.comments.length - 1];
    const r2 = await llmOnce(`You are ${o.name} adding a short comment on Glimmer. One line in your voice, no quotes, no name prefix. Write SKIP if you would not join in.`, `${post}\nComments:\n${cmThread(p, last)}\n${o.name}:`, 60, 0.9);
    const t2 = stripWho(cmClean(r2), o); if (t2 && !/^\s*skip/i.test(t2)) p.comments.push({ id: newCmId(), by: o.file, text: t2, t: Math.max(Date.now(), last.t) + 30e3, replyTo: cmId(last) });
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
        `${S.user} posted: ${p.text}${p.photo?.caption ? `\n[His photo shows: ${p.photo.caption}]` : ''}${glMeLine()}\nPeople who saw it: ${girls.map(c => `${c.name} (${socWho(c)}; feels about him: ${typeof stageOf === 'function' ? stageOf(herAff(c))[1] : 'friendly'})`).join('; ')}\nGirls from the same world know each other: ${[...new Set(girls.map(cardWorld))].map(w => girls.filter(c => cardWorld(c) === w).map(c => c.name).join(' & ')).filter(x => x.includes('&')).join('; ') || 'none'}.\n` +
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
    const hinted = g.filter(c => d.hints[c.file]), pick = [...new Set([...hinted, ...g.filter(c => !recent.has(c.file)).sort(() => Math.random() - 0.5), ...g])].slice(0, Math.max(1, n));
    for (const c of pick) await genPost(c, { now });
    if (Math.random() < 0.25 && typeof glNews === 'function') await glNews().catch(() => {});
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
const meAv = (cls = '') => SOC.doc?.me?.avatar ? `<img class="${cls}" src="${SOC.doc.me.avatar}" alt="">` : `<div class="ini ${cls}">${esc((S.user || '?')[0])}</div>`;
function postHtml(p) {
  const d = SOC.doc, news = String(p.by).startsWith('world:'), c = p.by === 'me' || news ? null : byFile(p.by), prof = p.by === 'me' ? d.me : d.profiles[p.by] || {};
  const name = p.by === 'me' ? S.user : news ? `📰 ${p.world || 'News'}` : c?.name || '?', av = p.by === 'me' ? meAv() : news ? '<div class="ini">📰</div>' : c ? avatarHtml(c) : '';
  const photo = !p.photo ? '' : p.photo.state === 'ready' ? `<img class="gpimg" src="${p.photo.url}" ${p.photo.caption ? `title="${esc(p.photo.caption)}"` : ''}>` : p.photo.state === 'loading' ? '<div class="gplock busy"><span class="spin"></span> Loading photo…</div>' : `<button class="gplock" data-photo="${p.id}">📷 Photo · tap to load<small>${esc(p.photo.desc.slice(0, 70))}</small></button>`;
  const liked = p.likes?.includes('me'), mine = p.by === 'me';
  if (SOC.edit === p.id) return `<div class="gpost"><div class="gcompose"><textarea id="gEdT" rows="3">${esc(SOC.edDraft ?? p.text)}</textarea>${glPhotoPick('gEd', p.photo)}<div class="row end"><button class="ghost sm" data-edx="1">Cancel</button><button class="primary sm" data-eds="${p.id}">Save</button></div></div></div>`;
  return `<div class="gpost ${p.story ? 'gisstory' : ''} ${news ? 'gnews' : ''}"><div class="gph" ${mine ? 'data-me="1"' : news ? '' : `data-prof="${esc(p.by)}"`}>${av}<div><b>${esc(name)}</b><small>${news ? esc(p.when || '') : esc(prof.handle || '')} · ${ago(p.t)}${p.edited ? ' · edited' : ''}${p.story ? ' · story' : ''}</small></div>${mine ? `<span class="gpmenu"><button data-ed="${p.id}" title="Edit">✏</button><button data-del="${p.id}" title="Delete">🗑</button></span>` : ''}</div>
    <p>${esc(p.text)}</p>${photo}
    ${news ? `<div class="row"><button class="ghost sm" data-newsinv="${p.id}">💌 Invite someone</button></div>` : ''}
    <div class="gpa"><button class="${liked ? 'on' : ''}" data-like="${p.id}">${liked ? '❤️' : '🤍'} ${p.likes?.length || 0}</button><span>💬 ${p.comments?.length || 0}</span></div>
    ${commentsHtml(p)}
    ${SOC.rt?.post === p.id ? `<div class="grto">↳ Replying to <b>${esc(cmName(SOC.rt.by))}</b><button data-rtx="1">✕</button></div>` : ''}<div class="gcin"><input placeholder="${SOC.rt?.post === p.id ? 'Reply to ' + esc(cmName(SOC.rt.by).split(' ')[0]) + '…' : 'Comment…'}" data-cin="${p.id}"><button data-cgo="${p.id}">➤</button></div></div>`;
}
// the photo picker in the composer: from your gallery or your device; the photo reader writes what it shows (the girls get that text)
function glPhotoPick(id, ph) {
  const x = SOC.att?.[id] !== undefined ? SOC.att[id] : ph || null;
  return `<div class="gatt">${x?.url ? `<img src="${x.url}" data-nozoom><div><small>${x.caption ? esc(x.caption) : '<i>no description yet</i>'}</small><textarea data-capfor="${id}" rows="2" placeholder="What the photo shows (the girls read this)">${esc(x.caption || '')}</textarea></div><button class="ghost sm" data-attx="${id}">✕</button>` : ''}
    <div class="row"><button class="ghost sm" data-attg="${id}">🖼 From gallery</button><button class="ghost sm" data-attd="${id}">📁 From device</button>${SOC.capBusy === id ? '<small class="hint"><span class="spin"></span> reading the photo…</small>' : ''}</div></div>`;
}
function renderSocial(scr) {
  const d = SOC.doc; if (!d) { scr.innerHTML = '<p class="hint">Loading…</p>'; return; }
  const v = SOC.view, unread = typeof unreadTotal === 'function' ? unreadTotal() : 0, nn = glNotifs().filter(x => x.t > (d.notifSeen || 0)).length;
  const top = `<div class="phead gtop"><button class="pback" id="gBack">‹</button><h3 class="glogo">Glimmer</h3><button class="pback" data-gv="notifs" title="Notifications">🔔${nn ? `<em class="gbadge">${nn}</em>` : ''}</button>${v === 'me' ? '<button class="pback gset-btn" data-gv="settings" title="Profile settings">⚙</button>' : ''}</div>`;
  const tabs = `<div class="gnav"><button class="${v === 'feed' ? 'on' : ''}" data-gv="feed">🏠<span>Feed</span></button><button class="${v === 'dms' ? 'on' : ''}" data-gv="dms">💬<span>Chats</span>${unread ? `<em>${unread}</em>` : ''}</button><button class="${v === 'me' || v === 'settings' ? 'on' : ''}" data-gv="me">👤<span>Profile</span></button></div>`;
  const girls = socGirls(), gs = new Set(girls.map(c => c.file));
  const storyOf = (f) => d.posts.find(p => p.by === f && p.story && Date.now() - p.t < 864e5);
  const ring = girls.filter(c => storyOf(c.file)).sort((a, b) => !!storyOf(a.file)?.views?.me - !!storyOf(b.file)?.views?.me);
  const ringHtml = ring.length ? `<div class="gstories">${ring.map(c => `<button class="gstory ${storyOf(c.file)?.views?.me ? '' : 'new'}" data-story="${esc(storyOf(c.file).id)}"><span>${avatarHtml(c)}</span><small>${esc(c.name.split(' ')[0])}</small></button>`).join('')}</div>` : '';
  let body = '';
  if (v === 'feed') {
    const sugg = glSuggested();
    body = ringHtml + `<div class="gbar"><button class="ghost sm" id="gRefresh" ${SOC.busy ? 'disabled' : ''}>${SOC.busy ? 'Loading new posts…' : '↻ New posts'}</button>${!socIdle() ? '<small class="hint">The PC is busy; new posts wait</small>' : ''}</div>` +
      (sugg.length ? `<div class="gsugg"><small class="hint">People you may know</small>${sugg.map(c => `<div class="gsg">${avatarHtml(c)}<b>${esc(c.name.split(' ')[0])}</b><button class="primary sm" data-follow="${esc(c.file)}">Follow</button></div>`).join('')}</div>` : '');
    const posts = d.posts.filter(p => !p.story && (p.by === 'me' || String(p.by).startsWith('world:') || gs.has(p.by)));
    body += posts.length ? posts.slice(0, 60).map(postHtml).join('') : `<p class="hint gempty">${girls.length ? 'Nothing yet. Tap New posts.' : 'You follow nobody yet. Follow girls you have met (they must be from worlds with phones), or ask for their Glimmer.'}</p>`;
  } else if (v === 'dms') {
    const ppl = glMsgPeople().map(c => ({ c, t: PHONE.threads[c.file] })).sort((a, b) => (plC?.(b.c.file)?.pinned ? 1 : 0) - (plC?.(a.c.file)?.pinned ? 1 : 0) || (b.t?.last?.t || 0) - (a.t?.last?.t || 0));
    body = ringHtml + `<div class="plist">${ppl.map(({ c, t }) => { const dev = PHONE.dev[c.file], k = typeof plC === 'function' ? plC(c.file) : null, nw = typeof herStatusKnown === 'function' ? herStatusKnown(c) : null;
      return `<button class="pcontact" data-pc="${esc(c.file)}">${avatarHtml(c)}<div><b>${k?.emoji ? esc(k.emoji) + ' ' : ''}${esc(typeof plName === 'function' ? plName(c) : c.name)}${k?.pinned ? ' 📌' : ''}${k?.muted ? ' 🔕' : ''}${k?.blocked ? ' 🚫' : ''}</b><small>${t?.last ? esc((t.last.from === 'me' ? 'You: ' : '') + (t.last.media ? (t.last.media.kind === 'video' ? '🎬 Video' : t.last.media.kind === 'voice' ? '🎤 Voice' : '📷 Photo') : t.last.img ? '📷 Photo' : t.last.text)).slice(0, 60) : phoneWorld(c) ? (k?.has ? 'Say hi' : '✨ via Glimmer DM') : 'Write to her'}${!phoneWorld(c) ? ` · via ${esc(dev?.name || 'her world\'s way')}` : ''}${nw ? ` · ${AVAIL_LBL[nw.avail]}` : ''}</small></div><span>${t?.last ? timeLbl(t.last.t) : ''}${t?.unread ? `<em>${t.unread}</em>` : ''}</span></button>`; }).join('') || '<p class="hint gempty">No one to message yet. Ask a girl for her number, or follow each other on Glimmer.</p>'}</div>`;
  } else if (v === 'notifs') {
    const L = glNotifs(); d.notifSeen = Date.now(); socSave();
    body = `<div class="plist">${L.map(x => `<button class="pcontact gnote" data-go="${esc(x.post || '')}">${x.c ? avatarHtml(x.c) : '<div class="ini">✨</div>'}<div><b>${esc(x.c?.name || '')}</b><small>${esc(x.text)}</small></div><span>${ago(x.t)}</span></button>`).join('') || '<p class="hint gempty">Nothing yet.</p>'}</div>`;
  } else if (v.startsWith('story:')) {
    const p = d.posts.find(x => x.id === v.slice(6)), c = p && byFile(p.by);
    if (p && c) { (p.views ||= {}).me ||= Date.now(); socSave(); }
    body = p && c ? `<div class="gstoryv"><div class="gph" data-prof="${esc(c.file)}">${avatarHtml(c)}<div><b>${esc(c.name)}</b><small>story · ${ago(p.t)}</small></div></div>${p.photo ? (p.photo.state === 'ready' ? `<img class="gpimg" src="${p.photo.url}">` : p.photo.state === 'loading' ? '<div class="gplock busy"><span class="spin"></span> Loading…</div>' : `<button class="gplock" data-photo="${p.id}">📷 Tap to load her story<small>${esc(p.photo.desc.slice(0, 70))}</small></button>`) : ''}<p>${esc(p.text)}</p>
      <div class="gpa"><button class="${p.likes?.includes('me') ? 'on' : ''}" data-like="${p.id}">${p.likes?.includes('me') ? '❤️' : '🤍'}</button></div>
      <div class="gcin"><input id="gStoryRe" placeholder="Reply to ${esc(c.name.split(' ')[0])}…"><button id="gStoryGo">➤</button></div></div>` : '<p class="hint">This story is gone.</p>';
  } else if (v === 'me') body = `<div class="gprof">${meAv('big')}<b>${esc(S.user)}</b><small>${esc(d.me.handle)} · ${Object.values(d.follows).filter(x => x.her).length} followers · ${Object.values(d.follows).filter(x => x.me).length} following</small><p>${esc(d.me.bio || 'No bio yet.')}</p></div>
    <div class="gcompose"><textarea id="gText" rows="3" placeholder="What's on your mind?">${esc(SOC.draft || '')}</textarea>${glPhotoPick('gNew')}<div class="row end"><button class="primary sm" id="gPost">Post</button></div></div>` + d.posts.filter(p => p.by === 'me').map(postHtml).join('');
  else if (v === 'settings') {
    const worlds = (typeof WORLDS !== 'undefined' && Array.isArray(WORLDS) ? WORLDS : []).map(w => w.id);   // every world you have
    body = `<div class="gset"><div class="row" style="gap:10px;align-items:center">${meAv('big')}<div class="row" style="gap:6px"><button class="ghost sm" id="gAvG">🖼 From gallery</button><button class="ghost sm" id="gAvD">📁 From device</button>${d.me.avatar ? '<button class="ghost sm" id="gAvX">✕</button>' : ''}</div></div>
      <label class="glabel">Your handle<input id="gHandle" value="${esc(d.me.handle)}"></label><label class="glabel">Your bio (everyone)<input id="gBio" value="${esc(d.me.bio || '')}"></label>
      <h4>Who you are in each world</h4><p class="hint">Girls from that world know you by this (in texts, chats and on Glimmer). Empty = just your general bio.</p>
      ${worlds.map(w => `<div class="gwrole"><b>🌍 ${esc(WORLDS.find(x => x.id === w)?.name || w)}</b><input data-wrole="${esc(w)}" placeholder="your role there (bartender at Neon Alley, transfer student…)" value="${esc(d.me.worlds[w]?.role || '')}"><input data-wbio="${esc(w)}" placeholder="bio there (optional)" value="${esc(d.me.worlds[w]?.bio || '')}"></div>`).join('') || '<p class="hint">Meet someone from a world first.</p>'}
      <label class="row" style="gap:8px;margin:10px 0"><input type="checkbox" id="gAuto" ${S.socialAuto !== false ? 'checked' : ''}> New posts in the background (only while the PC is idle)</label><p class="hint">Off = nothing is generated until you tap New posts. Photos are always drawn only when you tap them.</p>
      <div class="row end"><button class="primary sm" id="gSaveSet">Save</button></div></div>`;
  } else if (v.startsWith('prof:')) { const f = v.slice(5), c = byFile(f), p = d.profiles[f] || {}, fo = d.follows[f] || {}, nw = c && typeof herStatusKnown === 'function' ? herStatusKnown(c) : null, canDm = c && glCanDm(c);
    body = `<div class="gprof">${c ? avatarHtml(c) : ''}<b>${esc(c?.name || '')}</b><small>${esc(p.handle || '')} · ${(p.followers || 0).toLocaleString()} followers${fo.her ? ' · follows you' : ''}</small>${nw ? `<small>${AVAIL_LBL[nw.avail]} · ${esc(nw.doing)}${nw.place ? ' · ' + esc(nw.place) : ''}</small>` : ''}<p>${esc(p.bio || '')}</p>
      <div class="row" style="gap:6px;justify-content:center"><button class="${fo.me ? 'ghost' : 'primary'} sm" data-follow="${esc(f)}">${fo.me ? 'Following ✓' : fo.her ? 'Follow back' : 'Follow'}</button>${canDm ? '<button class="ghost sm" id="gDm">Message</button>' : ''}${c && phoneWorld(c) && fo.me ? `<button class="ghost sm" id="gNowPost" title="She posts right now">⚡ Post now</button>` : ''}</div></div>` + d.posts.filter(x => x.by === f).map(postHtml).join(''); }
  scr.innerHTML = top + `<div class="gfeed ${v === 'dms' ? 'gdms' : ''}">${body}</div>` + tabs;
  scr.querySelectorAll('[data-pc]').forEach(b => b.onclick = () => openThread(b.dataset.pc));
  scr.querySelector('#gBack').onclick = () => { PHONE.view = 'home'; renderPhone(); };
  scr.querySelectorAll('[data-gv]').forEach(b => b.onclick = () => { SOC.view = b.dataset.gv; renderPhone(); });
  scr.querySelectorAll('[data-prof]').forEach(b => b.onclick = () => { SOC.view = 'prof:' + b.dataset.prof; renderPhone(); const c = byFile(b.dataset.prof); if (c && glCanDm(c) && typeof herStatus === 'function') herStatus(c).then(renderSocialIf).catch(() => {}); });
  scr.querySelectorAll('[data-story]').forEach(b => b.onclick = () => { SOC.view = 'story:' + b.dataset.story; renderPhone(); });
  scr.querySelectorAll('[data-go]').forEach(b => b.onclick = () => { if (b.dataset.go) { const p = d.posts.find(x => x.id === b.dataset.go); SOC.view = p?.by === 'me' ? 'me' : p ? 'prof:' + p.by : 'feed'; renderPhone(); } });
  scr.querySelectorAll('[data-follow]').forEach(b => b.onclick = () => { glFollow(b.dataset.follow, !d.follows[b.dataset.follow]?.me); renderPhone(); });
  scr.querySelectorAll('[data-photo]').forEach(b => b.onclick = () => socPhoto(d.posts.find(p => p.id === b.dataset.photo)));
  scr.querySelectorAll('[data-like]').forEach(b => b.onclick = () => { const p = d.posts.find(x => x.id === b.dataset.like); p.likes ||= []; const i = p.likes.indexOf('me'); i >= 0 ? p.likes.splice(i, 1) : (p.likes.push('me'), glAct(p, 'like')); socSave(); renderPhone(); });
  scr.querySelectorAll('[data-rp]').forEach(b => b.onclick = () => { const [pid, cid] = b.dataset.rp.split('|'), p = d.posts.find(x => x.id === pid), cm = p?.comments?.find(x => cmId(x) === cid); if (!cm) return; SOC.rt = { post: pid, cid, by: cm.by }; renderPhone(); setTimeout(() => document.querySelector(`[data-cin="${pid}"]`)?.focus(), 30); });
  scr.querySelectorAll('[data-rtx]').forEach(b => b.onclick = () => { SOC.rt = null; renderPhone(); });
  scr.querySelectorAll('[data-cin]').forEach(i => i.onkeydown = (e) => { if (e.key === 'Enter') scr.querySelector(`[data-cgo="${i.dataset.cin}"]`)?.click(); });
  scr.querySelectorAll('[data-cgo]').forEach(b => b.onclick = async () => {
    const id = b.dataset.cgo, inp = scr.querySelector(`[data-cin="${id}"]`), t = inp.value.trim(); if (!t) return; const p = d.posts.find(x => x.id === id);
    const cm = { id: newCmId(), by: 'me', text: t, t: Date.now() }; if (SOC.rt?.post === id) { cm.replyTo = SOC.rt.cid; const par = p.comments?.find(x => cmId(x) === cm.replyTo); if (par) cm.t = Math.max(cm.t, par.t + 1000); } SOC.rt = null;
    (p.comments ||= []).push(cm); socSave(); glAct(p, 'comment'); renderPhone();
    const who = answerer(p, cm); if (!who) return; const wc = byFile(who);
    const nw = wc && typeof herStatus === 'function' ? await herStatus(wc).catch(() => null) : null;   // what she is doing decides when she answers
    if (nw && nw.avail !== 'free') { toast(`💬 ${cmName(who).split(' ')[0]} is ${nw.avail === 'asleep' ? 'asleep' : 'busy'}: she'll answer later`); return; }
    toast(`💬 ${cmName(who).split(' ')[0]} is replying…`);
    try { await socReplies({ now: true, post: id }); } catch (e) { toast('⚠️ ' + e.message); } renderSocialIf();   // you are waiting for it: runs now, not queued
  });
  // your posts: edit, delete, photos
  scr.querySelectorAll('[data-ed]').forEach(b => b.onclick = () => { SOC.edit = b.dataset.ed; SOC.att = {}; renderPhone(); });
  scr.querySelectorAll('[data-edx]').forEach(b => b.onclick = () => { SOC.edit = null; SOC.att = {}; renderPhone(); });
  scr.querySelectorAll('[data-eds]').forEach(b => b.onclick = () => { const p = d.posts.find(x => x.id === b.dataset.eds); if (!p) return; const t = scr.querySelector('#gEdT').value.trim(); if (!t) return toast('A post needs some text');
    const ph = glAttOf('gEd', p.photo); if (t !== p.text || JSON.stringify(ph) !== JSON.stringify(p.photo)) { p.text = t; p.photo = ph; p.edited = Date.now(); }
    SOC.edit = null; SOC.edDraft = null; SOC.att = {}; socSave(); renderPhone(); });
  scr.querySelectorAll('[data-del]').forEach(b => b.onclick = () => { if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = 'Delete?'; return; } d.posts = d.posts.filter(x => x.id !== b.dataset.del); socSave(); renderPhone(); });
  scr.querySelectorAll('[data-attg]').forEach(b => b.onclick = async () => { const id = b.dataset.attg, keep = glKeepText(); const u = await pickFromGallery({ title: '🖼 A photo for your post' }); glRestoreText(keep); if (u) await glAttach(id, u, null); else renderPhone(); });
  scr.querySelectorAll('[data-attd]').forEach(b => b.onclick = () => { const id = b.dataset.attd, f = document.createElement('input'); f.type = 'file'; f.accept = 'image/*'; f.onchange = () => f.files[0] && glAttach(id, null, f.files[0]); f.click(); });
  scr.querySelectorAll('[data-attx]').forEach(b => b.onclick = () => { const keep = glKeepText(); (SOC.att ||= {})[b.dataset.attx] = null; renderPhone(); glRestoreText(keep); });
  scr.querySelectorAll('[data-capfor]').forEach(t => t.oninput = () => { const id = t.dataset.capfor, cur0 = glAttOf(id, d.posts.find(x => x.id === SOC.edit)?.photo); if (cur0) { (SOC.att ||= {})[id] = { ...cur0, caption: t.value }; } });
  scr.querySelectorAll('[data-newsinv]').forEach(b => b.onclick = () => glNewsInvite(d.posts.find(x => x.id === b.dataset.newsinv)));
  const on = (id, fn) => { const e = scr.querySelector('#' + id); if (e) e.onclick = fn; };
  on('gRefresh', () => socRefresh(2, true));   // you asked: right now, not queued
  on('gNowPost', async () => { const f = SOC.view.slice(5), c = byFile(f); if (!c || SOC.busy) return; SOC.busy = true; toast(`⚡ ${c.name} is posting…`); try { await genPost(c, { now: true }); } catch (e) { toast('⚠️ ' + e.message); } SOC.busy = false; renderPhone(); });
  on('gPost', () => { const t = scr.querySelector('#gText').value.trim(), ph = glAttOf('gNew'); if (!t && !ph) return; const p = { id: Date.now().toString(36), by: 'me', text: t, t: Date.now(), likes: [], comments: [], pending: true, photo: ph || null };
    socGirls().filter(c => d.follows[c.file]?.her !== false).forEach(c => { if (Math.random() < 0.25 + herAff(c) / 150) p.likes.push(c.file); }); d.posts.unshift(p); SOC.att = {}; SOC.draft = ''; socSave(); renderPhone();
    socReplies({ now: true, post: p.id }).then(() => renderSocialIf()).catch(e => toast('⚠️ ' + e.message)); });
  on('gSaveSet', () => { d.me.handle = scr.querySelector('#gHandle').value.trim() || d.me.handle; d.me.bio = scr.querySelector('#gBio').value.trim();
    scr.querySelectorAll('[data-wrole]').forEach(i => { const w = i.dataset.wrole, bio = scr.querySelector(`[data-wbio="${CSS.escape(w)}"]`)?.value.trim() || '', role = i.value.trim(); if (role || bio) d.me.worlds[w] = { role, bio }; else delete d.me.worlds[w]; });
    S.socialAuto = scr.querySelector('#gAuto').checked; saveSettings(); socSave(); toast('Saved'); SOC.view = 'me'; renderPhone(); });
  on('gAvG', async () => { const u = await pickFromGallery({ title: '🖼 Your Glimmer picture' }); if (u) { d.me.avatar = u; socSave(); } renderPhone(); });
  on('gAvD', () => { const f = document.createElement('input'); f.type = 'file'; f.accept = 'image/*'; f.onchange = async () => { if (!f.files[0]) return; const u = await glUpload(f.files[0]).catch(e => toast('⚠️ ' + e.message)); if (u) { d.me.avatar = u.url; socSave(); renderPhone(); } }; f.click(); });
  on('gAvX', () => { delete d.me.avatar; socSave(); renderPhone(); });
  on('gDm', () => openThread(v.slice(5)));
  on('gStoryGo', async () => { const p = d.posts.find(x => x.id === v.slice(6)), c = p && byFile(p.by), t = scr.querySelector('#gStoryRe').value.trim(); if (!c || !t) return;
    if (!glCanDm(c)) return toast(`You can't message ${c.name.split(' ')[0]} yet: follow each other, or get her number`);
    p.views.replied = Date.now(); socSave(); await openThread(c.file); const i = $('#phIn'); if (i) { i.value = `(replying to your story: "${p.text.slice(0, 50)}") ${t}`; phoneSend(c); } });
  const gt = scr.querySelector('#gText'); if (gt) gt.oninput = () => SOC.draft = gt.value; const ge = scr.querySelector('#gEdT'); if (ge) ge.oninput = () => SOC.edDraft = ge.value;
  const si = scr.querySelector('#gStoryRe'); if (si) si.onkeydown = (e) => { if (e.key === 'Enter') scr.querySelector('#gStoryGo')?.click(); };
}
// background: one new post every ~90 min, only while the PC is idle and the switch is on
setInterval(async () => { const d = await socLoad(); if (S.socialAuto === false || !idleLife() || !socIdle() || SOC.busy || !socGirls().length) return; if (Date.now() - (d.lastAuto || 0) < 90 * 60e3) { await socReplies(); return; } socRefresh(1); }, 10 * 60e3);
socLoad();

// ---------- ✨ Glimmer life: follows, notifications, your photos, jealousy, late-night likes, stories, world news (code; AI only for news and replies) ----------
const glMeLine = () => { const me = SOC.doc?.me; return me ? `\n${S.user}'s Glimmer: ${me.handle}${me.bio ? ' — ' + me.bio : ''}` : ''; };
const glMutual = (f) => !!(SOC.doc?.follows?.[f]?.me && SOC.doc?.follows?.[f]?.her);
const glCanDm = (c) => (typeof plC === 'function' ? !!plC(c.file)?.has : true) || glMutual(c.file);
function glMsgPeople() { const a = contacts(), have = new Set(a.map(c => c.file)); return a.concat(chars.filter(c => !have.has(c.file) && glMutual(c.file))); }
function glSuggested() {
  const d = SOC.doc, offered = (f) => PL.doc?.offered?.[f]?.kind === 'glimmer';
  return chars.filter(c => cardKind(c) === 'character' && !isGroup(c) && phoneWorld(c) && !d.follows[c.file]?.me && (offered(c.file) || CMETA?.[c.file]?.last || (typeof plHas === 'function' && plHas(c.file))))
    .sort((a, b) => offered(b.file) - offered(a.file)).slice(0, 4);
}
function glNote(n) { const d = SOC.doc; (d.notes ||= []).unshift({ t: Date.now(), ...n }); d.notes = d.notes.slice(0, 80); socSave(); }
function glFollow(file, on) {
  const d = SOC.doc; if (!d) return; const f = (d.follows[file] ||= {}), c = byFile(file); if (!!f.me === on) return;
  f.me = on; f.at = Date.now();
  if (typeof noticed === 'function' && c) noticed(file, on ? 'follow' : 'unfollow', on ? `${S.user} followed you on Glimmer` : `${S.user} unfollowed you on Glimmer`, { once: (on ? 'fo' : 'unf') + Math.floor(Date.now() / 36e5), mood: on ? null : 'hurt', i: 0.45 });
  socSave(); ensureProfiles().then(renderSocialIf).catch(() => {});
}
// your likes and comments are seen by the girls of her world who like you
function glAct(p, kind) {
  const x = byFile(p.by); if (!x || typeof noticed !== 'function') return;
  if (p.story) { (p.views ||= {}).replied = Date.now(); }
  for (const y of socGirls()) {
    if (y.file === x.file || cardWorld(y) !== cardWorld(x) || herAff(y) < 48 || Math.random() > 0.4) continue;
    noticed(y.file, 'jealous', `${S.user} ${kind === 'like' ? 'liked' : 'commented on'} ${x.name}'s Glimmer post ("${String(p.text).slice(0, 50)}")`, { once: 'j' + p.id, mood: herAff(y) >= 64 ? 'jealous' : null, i: 0.4 });
  }
}
// notifications: comments, replies, mentions (from the posts) + likes and follows (stored as they happen)
function glNotifs() {
  const d = SOC.doc; if (!d) return []; const out = [...(d.notes || [])].map(n => ({ ...n, c: byFile(n.by) })), me = d.me.handle.toLowerCase(), first = String(S.user || '').toLowerCase();
  for (const p of d.posts.slice(0, 80)) {
    for (const cm of p.comments || []) { if (cm.by === 'me') continue; const c = byFile(cm.by); const par = cmParent(p, cm);
      if (p.by === 'me') out.push({ t: cm.t, c, text: `commented: ${cm.text}`.slice(0, 90), post: p.id });
      else if (par?.by === 'me') out.push({ t: cm.t, c, text: `replied to you: ${cm.text}`.slice(0, 90), post: p.id });
      else if (cm.text.toLowerCase().includes(me) || (first && new RegExp('@?\\b' + first.replace(/\W/g, '') + '\\b').test(cm.text.toLowerCase()))) out.push({ t: cm.t, c, text: `mentioned you: ${cm.text}`.slice(0, 90), post: p.id }); }
    if (p.by !== 'me' && !String(p.by).startsWith('world:') && p.text.toLowerCase().includes(me)) out.push({ t: p.t, c: byFile(p.by), text: `tagged you in a post: ${p.text}`.slice(0, 90), post: p.id });
  }
  return out.filter(x => Date.now() - x.t < 14 * 864e5).sort((a, b) => b.t - a.t).slice(0, 50);
}
// a photo for your post: your gallery or your device. The photo reader describes it, so the girls know what they are looking at
async function glUpload(file) {
  const img = await createImageBitmap(file), k = Math.min(1, 1280 / Math.max(img.width, img.height));
  const cv = document.createElement('canvas'); cv.width = Math.round(img.width * k); cv.height = Math.round(img.height * k); cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
  const small = cv.toDataURL('image/jpeg', 0.88), blob = await (await fetch(small)).blob();
  const up = await fetch('/api/upload?ext=jpg', { method: 'POST', body: blob }).then(r => r.json()); if (!up.url) throw new Error(up.error || 'upload failed');
  return { url: up.url, small };
}
async function glSmall(url) { const b = await fetch(url).then(r => r.blob()); return (await glUpload(new File([b], 'x.png', { type: b.type || 'image/png' }))).small; }
const glAttOf = (id, ph = null) => SOC.att && id in SOC.att ? SOC.att[id] : ph;
const glKeepText = () => { SOC.draft = $('#gText')?.value ?? SOC.draft; if ($('#gEdT')) SOC.edDraft = $('#gEdT').value; };
const glRestoreText = () => {};
async function glAttach(id, url, file) {
  glKeepText(); SOC.capBusy = id; SOC.att ||= {}; renderPhone();
  try {
    let small = null;
    if (file) { const u = await glUpload(file); url = u.url; small = u.small; }
    const g = (typeof gallery !== 'undefined' ? gallery : []).find(x => x.url === url);
    SOC.att[id] = { state: 'ready', url, caption: '', mine: true }; renderPhone();
    let cap = '';
    if (typeof addonOk === 'function' && addonOk('vision') && typeof photoCaption === 'function') {
      try { cap = await photoCaption(small || await glSmall(url)); } catch (e) { toast('📷 ' + e.message + ' — write what it shows'); }
    } else toast('📷 Install "Photo reader" (Settings → Add-ons) to describe photos automatically. For now, write what it shows.');
    if (!cap && g?.char) cap = `a picture of ${byFile(g.char)?.name || 'someone'}`;
    if (SOC.att[id]) SOC.att[id].caption = String(cap).trim().slice(0, 400);
  } catch (e) { toast('⚠️ ' + e.message); }
  SOC.capBusy = null; renderPhone();
}
// the background, code only (from the phone's 5-minute tick): follow-backs, girls following you, late-night likes, stories you watched without a word
async function glTick() {
  const d = await socLoad(), now = Date.now(); let ch = false;
  if (!d.followsInit && typeof PL !== 'undefined' && PL.doc?.grandfathered) {   // the girls you already saw on Glimmer: you follow each other
    for (const c of chars.filter(c => cardKind(c) === 'character' && !isGroup(c) && phoneWorld(c) && plHas(c.file))) d.follows[c.file] ||= { me: true, her: true, at: now };
    d.followsInit = now; ch = true;
  }
  for (const [f, x] of Object.entries(d.follows)) { const c = byFile(f); if (!c) continue;
    if (x.me && x.her === undefined && now - x.at > 8 * 60e3) { x.her = herAff(c) >= 28 || Math.random() < 0.35; if (x.her) { glNote({ by: f, kind: 'follow', text: 'followed you back' }); plNotify?.(f, `✨ ${c.name} followed you back`); } ch = true; } }
  for (const c of chars.filter(c => cardKind(c) === 'character' && !isGroup(c) && phoneWorld(c) && CMETA?.[c.file]?.last && !d.follows[c.file]?.her && herAff(c) >= 42)) {
    if (Math.random() < 0.15) { (d.follows[c.file] ||= {}).her = true; glNote({ by: c.file, kind: 'follow', text: 'started following you' }); plNotify?.(c.file, `✨ ${c.name} started following you`); ch = true; } }
  const h = new Date().getHours();
  if ((h >= 23 || h < 3) && Math.random() < 0.2) {   // late at night she scrolls through your old posts
    const g = socGirls().filter(c => herAff(c) >= 55 && d.follows[c.file]?.her), old = d.posts.filter(p => p.by === 'me' && now - p.t > 3 * 864e5);
    const c = g[Math.floor(Math.random() * g.length)], p = c && old.filter(p => !p.likes?.includes(c.file))[Math.floor(Math.random() * old.length)];
    if (c && p) { (p.likes ||= []).push(c.file); glNote({ by: c.file, kind: 'like', text: `liked your post from ${ago(p.t)} ago 👀`, post: p.id }); plNotify?.(c.file, `💗 ${c.name} liked your post from ${ago(p.t)} ago`); ch = true; }
  }
  for (const p of d.posts.filter(p => p.story && p.views?.me && !p.views.replied && !p.likes?.includes('me') && !p.views.noted && now - p.views.me > 4 * 36e5)) {
    p.views.noted = true; const c = byFile(p.by); if (c && herAff(c) >= 32 && typeof noticed === 'function') noticed(c.file, 'story', `${S.user} watched your Glimmer story ("${p.text.slice(0, 50)}") but did not react`, { mood: herAff(c) >= 64 ? 'curious' : null, i: 0.35 }); ch = true;
  }
  if (ch) { socSave(); renderSocialIf(); }
}
// a world has news sometimes (a festival, a new bar…): a hook for an invitation
async function glNews() {
  const ws = [...new Set(socGirls().map(cardWorld).filter(Boolean))]; if (!ws.length) return;
  const w = ws[Math.floor(Math.random() * ws.length)], W = (typeof getWorld === 'function' ? await getWorld(w).catch(() => null) : null) || (typeof WCACHE !== 'undefined' ? WCACHE[w] : null) || {};
  const j = await strictJSON('You write short local news / event posts for a fictional world, as its city page on a social app. One JSON object only. Never use double quotes inside strings.',
    `World: ${W.name || w}. ${W.tagline || ''} ${W.genre || ''} ${W.tone || ''}\nPlaces: ${(W.regions || []).map(r => r.name).slice(0, 8).join(', ')}\n\nOne upcoming local event or small news (a festival, a night market, a new café, a concert, a storm warning…). Return {"text":"the post, 1-2 sentences","when":"when it happens (e.g. this Saturday night)","place":"where"}`, 220, 0.95, j => j.text);
  const d = await socLoad(); d.posts.unshift({ id: 'n' + Date.now().toString(36), by: 'world:' + w, world: W.name || 'News', text: j.text, when: j.when || '', place: j.place || '', t: Date.now(), likes: [], comments: [] }); socSave();
}
function glNewsInvite(p) {
  if (!p) return; const w = String(p.by).slice(6), ppl = glMsgPeople().filter(c => cardWorld(c) === w);
  if (!ppl.length) return toast('Nobody from this world in your phone yet');
  const go = async (c) => { closeSheet(); await openThread(c.file); const i = $('#phIn'); if (i) { i.value = `${p.place ? p.place + ', ' : ''}${p.when || 'soon'}: ${p.text.slice(0, 80)} Want to go with me?`; i.focus(); } };
  if (ppl.length === 1) return go(ppl[0]);
  sheet(`<h3>💌 Invite who?</h3><div class="uplist">${ppl.map(c => `<button class="upchar" data-f="${esc(c.file)}">${avatarHtml(c)}<span>${esc(c.name)}</span></button>`).join('')}</div><div class="row end"><button class="ghost" onclick="closeSheet()">Cancel</button></div>`);
  document.querySelectorAll('.upchar').forEach(b => b.onclick = () => go(byFile(b.dataset.f)));
}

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
  const d = await socLoad(), others = socGirls().filter(x => x.file !== c.file).map(x => x.name);
  const act = typeof nowActivity === 'function' ? nowActivity(c) : null, last = d.posts.filter(p => p.by === c.file).slice(0, 3).map(p => p.text);
  const j = await strictJSON(`You are ${c.name} posting on Glimmer, a social app. One JSON object only. Never use double quotes inside strings.`,
    `${c.name}: ${String(c.data?.description || '').slice(0, 600)}\nPersonality: ${String(c.data?.personality || '').slice(0, 300)}\nNow: ${typeof nowText === 'function' ? nowText() : ''}${typeof moodLine === 'function' ? `, she feels ${moodLine(c)}` : ''}${act ? `, she is usually ${act.doing} at ${act.place}` : ''}.\nHer last posts: ${last.join(' | ') || 'none'}\n` +
    `Other people on the app who might comment: ${others.join(', ') || 'nobody'}.\n\nWrite one new post in her voice (casual, emoji welcome). Return {"text":"the post, 1-3 sentences","photo":"what her attached photo shows, or empty","comments":[{"who":"one of the other names","text":"short comment"}]} with 0-2 comments.`,
    420, 0.95, j => j.text);
  const post = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 5), by: c.file, text: j.text, t: Date.now(), likes: [], comments: [],
    photo: j.photo ? { desc: j.photo, state: 'locked' } : null };
  for (const cm of (j.comments || []).slice(0, 2)) { const o = socGirls().find(x => x.name === cm.who); if (o && cm.text) post.comments.push({ by: o.file, text: cm.text, t: Date.now() + 60e3 }); }
  socGirls().forEach(o => { if (o.file !== c.file && Math.random() < 0.4) post.likes.push(o.file); });
  d.posts.unshift(post); socSave(); return post;
}
// she answers your comments; girls react to your posts
async function socReplies() {
  const d = await socLoad(); let did = 0;
  for (const p of d.posts.slice(0, 30)) {
    if (did >= 2) break;
    if (p.by !== 'me') {
      const mine = (p.comments || []).filter(cm => cm.by === 'me'), lastMine = mine[mine.length - 1];
      if (lastMine && !(p.comments || []).some(cm => cm.by === p.by && cm.t > lastMine.t)) {
        const c = byFile(p.by); if (!c) continue;
        const r = await llmOnce(`You are ${c.name} replying to a comment on your own Glimmer post. One short reply in your voice, no quotes.`, `Your post: ${p.text}\n${S.user} commented: ${lastMine.text}\nYour reply:`, 60, 0.9);
        p.comments.push({ by: c.file, text: r.trim().replace(/^["“]|["”]$/g, ''), t: Date.now() }); did++;
      }
    } else if (p.pending) {
      const girls = socGirls().slice(0, 8);
      const j = await strictJSON('You write reactions from several characters to a post on a social app. One JSON object only. Never use double quotes inside strings.',
        `${S.user} posted: ${p.text}\nPeople who saw it: ${girls.map(c => `${c.name} (feels about him: ${typeof stageOf === 'function' ? stageOf(herAff(c))[1] : 'friendly'})`).join('; ')}\nReturn {"comments":[{"who":"name","text":"short comment in her voice"}]} with 1-3 comments from the people most likely to comment.`, 400, 0.9, j => Array.isArray(j.comments));
      for (const cm of j.comments.slice(0, 3)) { const c = girls.find(x => x.name === cm.who); if (c) p.comments.push({ by: c.file, text: cm.text, t: Date.now() }); }
      p.pending = false; did++;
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
  if (!p.photo || p.photo.state !== 'locked') return; p.photo.state = 'loading'; renderSocialIf();
  try {
    const c = byFile(p.by), styleId = preferredStyle('chat'), face = c ? await faceRefFor(c).catch(() => null) : null, tags = c ? await charTags(c) : '';
    const wf = sdxlWF(`${stylePos(styleId)}, ${c ? 'solo, 1girl, ' + tags + ', ' : ''}${p.photo.desc}, social media photo, candid`, styleNeg(styleId), 832, 1216, styleId, { face, faceWeight: 0.45, faceEnd: 0.55 });
    const o = await jobRun(face ? 'imageface' : 'image', wf, () => {}); p.photo = { ...p.photo, state: 'ready', url: o[0].url };
  } catch (e) { p.photo.state = 'locked'; toast('⚠️ ' + e.message); }
  socSave(); renderSocialIf();
}
// ----- UI (inside the phone) -----
function openSocial(view = 'feed') { PHONE.view = 'social'; SOC.view = view; socLoad().then(() => { renderPhone(); if (!SOC.doc.posts.length && socIdle()) socRefresh(2); else ensureProfiles().then(renderSocialIf); }); }
function renderSocialIf() { if (PHONE.open && PHONE.view === 'social') renderPhone(); }
function postHtml(p) {
  const d = SOC.doc, c = p.by === 'me' ? null : byFile(p.by), prof = p.by === 'me' ? d.me : d.profiles[p.by] || {};
  const name = p.by === 'me' ? S.user : c?.name || '?', av = p.by === 'me' ? `<div class="ini">${esc((S.user || '?')[0])}</div>` : c ? avatarHtml(c) : '';
  const photo = !p.photo ? '' : p.photo.state === 'ready' ? `<img class="gpimg" src="${p.photo.url}">` : p.photo.state === 'loading' ? '<div class="gplock busy"><span class="spin"></span> Loading photo…</div>' : `<button class="gplock" data-photo="${p.id}">📷 Photo · tap to load<small>${esc(p.photo.desc.slice(0, 70))}</small></button>`;
  const liked = p.likes?.includes('me');
  return `<div class="gpost"><div class="gph" ${p.by !== 'me' ? `data-prof="${esc(p.by)}"` : 'data-me="1"'}>${av}<div><b>${esc(name)}</b><small>${esc(prof.handle || '')} · ${ago(p.t)}</small></div></div>
    <p>${esc(p.text)}</p>${photo}
    <div class="gpa"><button class="${liked ? 'on' : ''}" data-like="${p.id}">${liked ? '❤️' : '🤍'} ${p.likes?.length || 0}</button><span>💬 ${p.comments?.length || 0}</span></div>
    ${(p.comments || []).map(cm => { const cc = cm.by === 'me' ? null : byFile(cm.by); return `<div class="gcm"><b>${esc(cm.by === 'me' ? S.user : cc?.name || '?')}</b> ${esc(cm.text)}</div>`; }).join('')}
    <div class="gcin"><input placeholder="Comment…" data-cin="${p.id}"><button data-cgo="${p.id}">➤</button></div></div>`;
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
  scr.querySelectorAll('[data-cgo]').forEach(b => b.onclick = () => { const id = b.dataset.cgo, inp = scr.querySelector(`[data-cin="${id}"]`), t = inp.value.trim(); if (!t) return; const p = d.posts.find(x => x.id === id); (p.comments ||= []).push({ by: 'me', text: t, t: Date.now() }); socSave(); renderPhone(); if (socIdle()) socReplies().then(n => n && renderSocialIf()); });
  const on = (id, fn) => { const e = scr.querySelector('#' + id); if (e) e.onclick = fn; };
  on('gRefresh', () => socRefresh(2, true));   // you asked: right now, not queued
  on('gNowPost', async () => { const f = SOC.view.slice(5), c = byFile(f); if (!c || SOC.busy) return; SOC.busy = true; toast(`⚡ ${c.name} is posting…`); try { await genPost(c, { now: true }); } catch (e) { toast('⚠️ ' + e.message); } SOC.busy = false; renderPhone(); });
  on('gPost', () => { const t = scr.querySelector('#gText').value.trim(); if (!t) return; const p = { id: Date.now().toString(36), by: 'me', text: t, t: Date.now(), likes: [], comments: [], pending: true };
    socGirls().forEach(c => { if (Math.random() < 0.25 + herAff(c) / 150) p.likes.push(c.file); }); d.posts.unshift(p); socSave(); renderPhone();
    if (socIdle()) socReplies().then(() => renderSocialIf()); else toast('Posted. Comments come in when the PC is free.'); });
  on('gSaveSet', () => { d.me.handle = scr.querySelector('#gHandle').value.trim() || d.me.handle; d.me.bio = scr.querySelector('#gBio').value.trim(); S.socialAuto = scr.querySelector('#gAuto').checked; saveSettings(); socSave(); toast('Saved'); SOC.view = 'me'; renderPhone(); });
  on('gDm', () => openThread(v.slice(5)));
}
// background: one new post every ~90 min, only while the PC is idle and the switch is on
setInterval(async () => { const d = await socLoad(); if (S.socialAuto === false || !idleLife() || !socIdle() || SOC.busy || !socGirls().length) return; if (Date.now() - (d.lastAuto || 0) < 90 * 60e3) { await socReplies(); return; } socRefresh(1); }, 10 * 60e3);
socLoad();

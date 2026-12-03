// ---------- 🖼 Asset gallery: every picture made for a story or a world, in one place ----------

function assetGrid(items, cls = '') {
  if (!items.length) return '<p class="hint">Nothing yet.</p>';
  return `<div class="agrid ${cls}">${items.map(x => `<figure class="aitem" data-full="${esc(x.url)}" data-cap="${esc(x.cap || '')}"${x.qi != null ? ` data-qi="${x.qi}"` : ''}><img loading="lazy" src="${x.url}">${x.qi != null ? `<button class="aredo" data-qi="${x.qi}" title="Make a new one">🔁</button>` : ''}${x.vers ? `<button class="aver" data-qv="${x.qi}" title="Older versions: switch back or delete">🕘 ${x.vers + 1}</button>` : ''}${x.pending ? '<em class="apend">⏳ redoing</em>' : ''}<figcaption>${esc(x.cap || '')}</figcaption></figure>`).join('')}</div>`;
}
async function castAssets(cards, Q = null) {
  // portraits and her full body saved on each character card
  const out = [];
  for (const c of cards) {
    const set = c.file ? await loadExpressions(c.file).catch(() => ({})) : {};
    const ex = Object.entries(set || {}).filter(([k, u]) => u && typeof u === 'string');
    out.push(`<div class="acast"><div class="acasth">${c.avatar ? `<img src="${c.avatar}">` : ''}<div><b>${esc(c.name)}</b><small class="hint">${esc(c.sub || '')}</small></div></div>
      ${assetGrid([...(c.extra || []), ...ex.filter(([k]) => k === 'body').map(([k, u]) => ({ url: u, cap: 'full body' }))], 'small')}</div>`);
  }
  return out.join('') || '<p class="hint">No character cards yet.</p>';
}
// which writers'-room job made a picture (so it can be made again)
function qOf(Q, pred) { if (!Q) return {}; const i = Q.findIndex(pred); return i < 0 ? {} : { qi: i, pending: !!Q[i].redo && !Q[i].done, vers: (Q[i].versions || []).length }; }
function bindAssetViewer(root) {
  root.querySelectorAll('.aredo').forEach(b => b.onclick = (e) => { e.stopPropagation(); askRedo(+b.dataset.qi); });
  root.querySelectorAll('.aver').forEach(b => b.onclick = (e) => { e.stopPropagation(); openVersions(+b.dataset.qv); });
  root.querySelectorAll('.aitem').forEach(f => f.onclick = () => { const qi = f.dataset.qi;
    bigView(f.dataset.full, { cap: f.dataset.cap || '', acts: qi != null ? [['gal', '🖼 From gallery'], ['ver', '🕘 Versions'], ['redo', '🔁 New one']] : [],
      onAct: (k) => k === 'gal' ? assetFromGallery(+qi) : k === 'ver' ? openVersions(+qi) : askRedo(+qi) }); });
}
function assetsScreen(title, html) {
  let el = $('#assetScr'); if (!el) { el = document.createElement('div'); el.id = 'assetScr'; document.body.appendChild(el); }
  el.innerHTML = `<div class="asthead"><button class="ghost sm" id="asClose">✕</button><h2>🖼 ${esc(title)}</h2></div><div class="astbody">${html}</div>`;
  $('#asClose').onclick = () => el.remove(); bindAssetViewer(el); return el;
}
async function openStoryAssets(id) {
  const el = assetsScreen('Loading…', '<p class="hint">Gathering pictures…</p>');
  const s = await fetch(`/api/stories/${id}/play`).then(r => r.json()).catch(() => null);
  if (!s?.assets) { el.querySelector('.astbody').innerHTML = '<p class="hint">No pictures yet: the writers\' room paints them after the writing is done.</p>'; el.querySelector('h2').textContent = '🖼 ' + (s?.title || 'Story'); return; }
  ASSET_CUR = { id, s }; const a = s.assets, q = a.queue || [], failed = q.filter(x => x.failed), done = q.filter(x => x.done && !x.failed).length;
  await loadChars();
  const cast = (s.cast || []).filter(c => !c.light && (c.portrait || c.file)).map(c => {
    const card = chars.find(x => x.file === c.file);
    return { name: c.name, file: c.file, avatar: card?.avatar || c.portrait, sub: c.role || '', extra: [c.portrait && { url: c.portrait, cap: 'face close-up (master)', ...qOf(q, x => x.k === 'portrait' && x.who === c.name) }, c.body && { url: c.body, cap: 'full body (from her face)', ...qOf(q, x => x.k === 'body' && x.who === c.name) }, c.sprite && { url: c.sprite, cap: 'sprite', ...qOf(q, x => x.k === 'sprite' && x.who === c.name) }].filter(Boolean) };
  });
  const men = (s.cast || []).filter(c => c.light).map(c => c.name);
  const html = `<div class="astsum"><b>${done}</b> pictures made${q.length ? ` of ${q.length} planned` : ''}${failed.length ? ` · <span class="bad">${failed.length} failed</span> <button class="primary sm" id="asRedo">🔁 Redo failed pictures</button>` : ''}</div>
    ${failed.length ? `<details class="afail"><summary>What failed</summary><ul>${failed.map(x => `<li>${esc(x.label || x.k)}: <small>${esc(x.failed)}</small></li>`).join('')}</ul></details>` : ''}
    <h3>Cover</h3>${assetGrid(a.cover ? [{ url: a.cover, cap: s.title, ...qOf(q, x => x.k === 'cover') }] : [], 'wide')}
    <h3>Cast</h3>${await castAssets(cast, q)}${men.length ? `<p class="hint">Side characters without a card: ${esc(men.join(', '))}</p>` : ''}
    <h3>Episode title cards</h3>${assetGrid(Object.entries(a.cards || {}).map(([n, u]) => ({ url: u, cap: `Episode ${n}: ${s.episodes?.find(e => +e.n === +n)?.title || ''}`, ...qOf(q, x => x.k === 'card' && +x.ep === +n) })), 'wide')}
    <h3>Locations</h3>${assetGrid(Object.entries(a.locations || {}).map(([n, u]) => ({ url: u, cap: n, ...qOf(q, x => x.k === 'location' && x.loc === n) })), 'wide')}
    <h3>Story scenes</h3><p class="hint">These are spoilers: they show up during play.</p>${assetGrid((a.gallery || []).map((g, k) => ({ url: g.url, cap: `Ep ${g.ep}: ${g.scene || ''}`, ...qOf(q, x => x.k === 'cg' && +x.ep === +g.ep && (g.i != null ? x.i === g.i : x.i === (a.gallery || []).filter((h, j) => j < k && +h.ep === +g.ep).length)) })), 'wide spoil')}
    <h3>Enemies</h3>${assetGrid(Object.entries(a.foes || {}).map(([n, u]) => ({ url: u, cap: n, ...qOf(q, x => x.k === 'foe' && x.who === n) })))}
    ${s.art ? `<h3>Art direction</h3><div class="aart">${Object.entries(s.art).filter(([k, v]) => typeof v === 'string' && v).map(([k, v]) => `<p><b>${esc(k)}</b> ${esc(v)}</p>`).join('')}</div>` : ''}`;
  assetsScreen(s.title, html);
  const r = $('#asRedo'); if (r) r.onclick = async () => {
    r.disabled = true; const j = await fetch(`/api/stories/${id}/repaint`, { method: 'POST' }).then(r => r.json()).catch(() => ({})); REDO_WATCH[id] = s.title;
    toast(j.repaint ? `🔁 Repainting ${j.repaint} pictures (the story stays playable)` : 'Nothing to redo'); r.textContent = '⏳ Queued';
  };
  document.querySelectorAll('#assetScr .spoil .aitem').forEach(f => { f.classList.add('blur'); f.addEventListener('click', () => f.classList.remove('blur'), { capture: true, once: true }); });
}
async function openWorldAssets(wid) {
  const el = assetsScreen('Loading…', '<p class="hint">Gathering pictures…</p>');
  const w = await getWorld(wid); await loadChars(); if (typeof listStories === 'function') await listStories();
  const cards = chars.filter(c => { const nd = c.data?.extensions?.nightdeck || {}; return (nd.world || nd.rpg?.world) === wid && !isGroup(c); })
    .map(c => ({ name: c.name, file: c.file, avatar: c.avatar, sub: (c.data?.extensions?.nightdeck?.story || c.data?.extensions?.nightdeck?.rpg?.story) ? '📖 story character' : '🌍 world character', extra: c.avatar ? [{ url: c.avatar, cap: 'card picture' }] : [] }));
  const stories = (ST?.list || []).filter(x => x.worldId === wid);
  const html = `${w.cover ? `<h3>Cover</h3>${assetGrid([{ url: w.cover, cap: w.name }], 'wide')}` : ''}
    <h3>Stories in this world</h3>${stories.length ? `<div class="agrid">${stories.map(x => `<figure class="astory" data-sid="${x.id}">${x.cover ? `<img src="${x.cover}">` : '<div class="ini">📖</div>'}<figcaption>${esc(x.title)} · ${statusPill(x)}</figcaption></figure>`).join('')}</div><p class="hint">Tap a story to see all its pictures.</p>` : '<p class="hint">No stories yet.</p>'}
    <h3>Characters from this world</h3>${await castAssets(cards)}
    <h3>People of the world</h3><p class="hint">${(w.npcs || []).length} people. Portraits are painted when you meet them, or when a story casts them.</p>
    <div class="apeople">${(w.npcs || []).map(n => `<span>${/^m/i.test(n.gender || '') ? '♂' : '♀'} ${esc(n.name)} <small>${esc(n.role || '')}</small></span>`).join('')}</div>
    <h3>Regions</h3><div class="apeople">${(w.regions || []).map(r => `<span>${esc(r.name)} <small>danger ${r.danger ?? '?'}</small></span>`).join('')}</div>
    ${w.art ? `<h3>Art direction</h3><div class="aart">${Object.entries(w.art).filter(([k, v]) => typeof v === 'string' && v).map(([k, v]) => `<p><b>${esc(k)}</b> ${esc(v)}</p>`).join('')}</div>` : ''}`;
  const scr = assetsScreen(w.name, html);
  scr.querySelectorAll('[data-sid]').forEach(f => f.onclick = () => openStoryAssets(f.dataset.sid));
}
// add 🖼 Assets to the world and story hubs
const _worldHub0 = worldHub, _storyHub0 = storyHub;
worldHub = function (w) { _worldHub0(w); if (!w) return; addHubAssets(() => { closeSheet(); openWorldAssets(w.id); }); };
storyHub = function (x) { _storyHub0(x); if (!x) return; addHubAssets(() => { closeSheet(); openStoryAssets(x.id); }); };
storyMenu = storyHub;
function addHubAssets(fn) {
  const g = document.querySelector('.hubgrid'); if (!g) return;
  const b = document.createElement('button'); b.className = 'hubb'; b.innerHTML = '<i>🖼</i><b>Assets</b><small>Every picture made</small>'; b.onclick = fn; g.appendChild(b);
}

// ----- 🔁 redo one picture, and say what else it touches -----
let ASSET_CUR = null;
const REDO_NOTE = { cover: 'It is also the story\'s card picture on Home.', sprite: 'Used in the VN view and in battles.', location: 'Used as a background in the VN view and battles.',
  foe: 'Used as this enemy\'s picture in battles.', card: 'Shown when this episode starts.', cg: 'Shown during this scene in play.', sticker: 'Shown as her sticker in chats.', expr: 'Shown as her face in chats for this mood.' };
async function askRedo(qi) {
  const { id, s } = ASSET_CUR || {}; if (!s) return; const Q = s.assets.queue, a = Q[qi]; if (!a) return;
  const rel = [];   // pictures made FROM this one
  if (a.k === 'portrait') {
    Q.forEach((x, i) => { if (['body', 'sprite', 'sticker', 'expr'].includes(x.k) && x.who === a.who) rel.push(i); });
    (s.assets.gallery || []).forEach(g => { if ((g.who || []).includes(a.who) || (!g.who && String(g.scene || '').includes(a.who.split(' ')[0]))) { const i = Q.findIndex(x => x.k === 'cg' && +x.ep === +g.ep && (g.i == null || x.i === g.i)); if (i >= 0 && !rel.includes(i)) rel.push(i); } });
  }
  if (a.k === 'body') Q.forEach((x, i) => { if (x.k === 'sprite' && x.who === a.who) rel.push(i); });
  const what = a.k === 'portrait' ? `${a.who}'s portrait` : (a.label || a.k);
  const notes = a.k === 'body' ? [`Her full-body art is drawn from her face close-up, so her face stays the same. It is her big gacha card, and her sprite (VN view, battles) is cut out of it.`, rel.length ? 'Her sprite is cut from this picture: redo it too so it matches.' : ''] : a.k === 'portrait' ? [`It is ${a.who}'s card picture (Home, chats, gacha), and her face reference.`, rel.length ? `${rel.length} other pictures were drawn from her current face (full body, sprite, stickers, expressions, scenes). After a new face they will not match her any more.` : ''] : [REDO_NOTE[a.k] || ''];
  // the same picture window as every other picture (genDialog), with this redo's last prompt, style and the related pictures
  const art0 = a.artStyle || s.artStyle || { model: s.art?.style || S.style || 'anime' }, key = (x) => JSON.stringify([x?.model || '', x?.tags || '', x?.neg || '', x?.preset || '']);
  // no saved prompt (a picture taken from the gallery, an old story): every picture carries its own recipe, so start from that
  let pos0 = a.lastPos || '', neg0 = a.lastNeg || '', fromPng = false;
  if (!pos0) { const now = assetNow(s, a); const pr = now && typeof pngPrompt === 'function' ? await pngPrompt(now).catch(() => null) : null;
    if (pr?.['6']?.inputs?.text) { pos0 = pr['6'].inputs.text; neg0 = String(pr['7']?.inputs?.text || '').replace(/^(embedding:\S+,\s*)+/, ''); fromPng = true; } }
  const o = await genDialog({ kind: 'image', ctx: 'story', title: `🔁 Make a new ${what}`, base: pos0, neg: neg0, final: true, art: art0, style: art0.model, ideas: false,
    hide: ['size', 'count', 'face'], size: ['card', 'location', 'cg'].includes(a.k) ? '1216x832' : '832x1216', go: '🔁 Make a new one',
    notes: [...notes, 'The old picture is kept: 🕘 on it switches back, or deletes the ones you don\'t want. The story stays playable; the new one is painted in the background (it waits while you chat).',
      a.lastPos ? 'The prompt below is exactly what was sent last time. Change anything; the art style swaps its own words.' : fromPng ? 'The prompt below is the one saved inside the picture in use. Change anything.' : 'No saved prompt: leave it as it is to build it automatically, or write your own.'],
    extra: rel.length ? `<label class="row" style="gap:8px;margin:10px 0"><input type="checkbox" data-gx="rel" checked> Also redo the ${rel.length} related picture${rel.length > 1 ? 's' : ''} so ${a.k === 'body' ? 'it matches' : 'they match her new face'}</label>` : '' });
  if (!o) return;
  const items = [qi, ...(o.extra?.rel ? rel : [])];
  const artNow = { ...(o.art || art0), model: o.style || o.art?.model || art0.model };
  if (key(artNow) !== key(art0) && typeof modelOk === 'function' && !modelOk(artNow.model)) return toast(`${modelName(artNow.model)} is not downloaded yet (Settings → Picture styles)`);
  const styles = key(artNow) !== key(art0) ? Object.fromEntries(items.map(i => [i, artNow])) : undefined;
  const refs = {};
  try { if (o.poseUrl) refs.pose = (await uploadToComfy(o.poseUrl)).name; if (o.styleUrl) refs.styleRef = (await uploadToComfy(o.styleUrl)).name; } catch (e) {}
  const fxs = o.fx ? Object.fromEntries(items.map(i => [i, { ...o.fx, ...refs }])) : undefined;
  const posCh = o.posEdited || fromPng || (a.lastPos && o.pos !== a.lastPos), negCh = o.negEdited || fromPng || (a.lastNeg && o.neg !== a.lastNeg);
  const j = await fetch(`/api/stories/${id}/repaint`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ items, styles, fxs, prompts: posCh || negCh ? { [qi]: { pos: posCh ? o.pos : '', neg: negCh ? o.neg : '' } } : undefined }) }).then(r => r.json()).catch(() => ({}));
  toast(j.repaint ? `🔁 ${j.repaint} picture${j.repaint > 1 ? 's' : ''} queued next in the Control hub (a story being written steps aside). I'll tell you when they are done.` : 'Could not queue it');
  REDO_WATCH[id] = s.title; if ($('#assetScr')) openStoryAssets(id);
}
// tell me when a redo has finished
const REDO_WATCH = {};
setInterval(async () => {
  for (const id of Object.keys(REDO_WATCH)) {
    const x = await fetch('/api/stories/' + id).then(r => r.json()).catch(() => null);
    if (x?.status === 'ready') { toast(`🖼 New pictures for "${REDO_WATCH[id]}" are ready`); delete REDO_WATCH[id]; if ($('#assetScr') && ASSET_CUR?.id === id) openStoryAssets(id); }
    else if (x?.status === 'error') { toast(`⚠️ Redo for "${REDO_WATCH[id]}" stopped: ${x.error}`); delete REDO_WATCH[id]; }
  }
}, 15000);

// ----- 🕘 versions of one picture: use an older one again, or delete the ones you don't like -----
// the picture a story job shows right now (same rule as the server's assetUrl)
function assetNow(s, a) {
  const A = s.assets || {};
  return a.k === 'cover' ? A.cover : a.k === 'portrait' ? (s.cast || []).find(c => c.name === a.who)?.portrait : a.k === 'card' ? A.cards?.[a.ep] : a.k === 'location' ? A.locations?.[a.loc] : a.k === 'foe' ? A.foes?.[a.who] : a.k === 'cg' ? (a.url || (A.gallery || []).find(g => +g.ep === +a.ep && g.i === a.i)?.url) : null;
}
function openVersions(qi) {
  const { id, s } = ASSET_CUR || {}; if (!s) return; const a = s.assets.queue[qi]; if (!a) return;
  const urlNow = assetNow(s, a);
  const what = a.k === 'portrait' ? `${a.who}'s portrait` : (a.label || a.k);
  const call = (op) => async (url) => {
    const j = await fetch(`/api/stories/${id}/version`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ qi, url, op }) }).then(r => r.json());
    if (j.error) return j.error;
    toast(op === 'use' ? (a.k === 'portrait' ? `✓ ${a.who}'s old portrait is back (card picture too)` : '✓ Switched back') : '🗑 Deleted');
    if (a.k === 'portrait') await loadChars().catch(() => {});
    const fresh = await fetch(`/api/stories/${id}/play`).then(r => r.json()).catch(() => null); if (fresh?.assets) ASSET_CUR = { id, s: fresh };
    if ($('#assetScr')) openStoryAssets(id).catch(() => {}); return null;
  };
  const del = call('delete'); del.current = true;   // deleting the one in use: the previous one takes its place
  versionSheet({ title: `🕘 Versions: ${what}`, hint: a.k === 'portrait' ? 'The one in use is her card picture and face reference. ' : '',
    list: [{ url: urlNow, at: a.paintedAt, style: a.artStyle?.name || '', now: true }, ...(a.versions || [])],
    onUse: call('use'), onDelete: del, onGallery: () => assetFromGallery(qi), reopen: () => openVersions(qi) });
}

// ----- 🖼 use any gallery picture for this story picture (the current one is kept as a version) -----
async function assetFromGallery(qi) {
  const { id, s } = ASSET_CUR || {}; if (!s) return; const a = s.assets.queue[qi]; if (!a) return;
  const who = a.k === 'portrait' ? (s.cast || []).find(c => c.name === a.who) : null;
  const what = a.k === 'portrait' ? `${a.who}'s portrait` : (a.label || a.k);
  const url = await pickFromGallery({ title: `🖼 Pick a picture for ${what}`, char: who?.file || null, wide: ['card', 'location', 'cg'].includes(a.k) });
  if (!url) return;
  const j = await fetch(`/api/stories/${id}/version`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ qi, url, op: 'adopt' }) }).then(r => r.json()).catch(e => ({ error: e.message }));
  if (j.error) return toast('⚠️ ' + j.error);
  if (who?.file && typeof faceRefs === 'object') delete faceRefs[who.file];
  if (a.k === 'portrait' && typeof loadChars === 'function') await loadChars().catch(() => {});
  toast(`✓ New ${what} (the old one is kept: 🕘 to switch back)`);
  const fresh = await fetch(`/api/stories/${id}/play`).then(r => r.json()).catch(() => null); if (fresh?.assets) ASSET_CUR = { id, s: fresh };
  if ($('#assetScr')) await openStoryAssets(id).catch(() => {});
}

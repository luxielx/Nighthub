// ---------- 🖼 Asset gallery: every picture made for a story or a world, in one place ----------

function assetGrid(items, cls = '') {
  if (!items.length) return '<p class="hint">Nothing yet.</p>';
  return `<div class="agrid ${cls}">${items.map(x => `<figure class="aitem" data-full="${esc(x.url)}" data-cap="${esc(x.cap || '')}"><img loading="lazy" src="${x.url}"><figcaption>${esc(x.cap || '')}</figcaption></figure>`).join('')}</div>`;
}
async function castAssets(cards) {
  // portraits, sprite cut-outs, expressions and stickers saved on each character card
  const out = [];
  for (const c of cards) {
    const set = c.file ? await loadExpressions(c.file).catch(() => ({})) : {};
    const ex = Object.entries(set || {}).filter(([k, u]) => u && typeof u === 'string');
    out.push(`<div class="acast"><div class="acasth">${c.avatar ? `<img src="${c.avatar}">` : ''}<div><b>${esc(c.name)}</b><small class="hint">${esc(c.sub || '')}</small></div></div>
      ${assetGrid([...(c.extra || []), ...ex.filter(([k]) => !k.startsWith('stk')).map(([k, u]) => ({ url: u, cap: k.replace(/^cut_/, 'cut-out · ') }))], 'small')}
      ${ex.some(([k]) => k.startsWith('stk')) ? `<div class="astk">${ex.filter(([k]) => k.startsWith('stk')).map(([k, u]) => `<img class="aitem" data-full="${u}" data-cap="${k.slice(3)}" src="${u}" title="${k.slice(3)}">`).join('')}</div>` : ''}</div>`);
  }
  return out.join('') || '<p class="hint">No character cards yet.</p>';
}
function bindAssetViewer(root) {
  root.querySelectorAll('.aitem').forEach(f => f.onclick = () => {
    const lb = document.createElement('div'); lb.className = 'alight';
    lb.innerHTML = `<img src="${f.dataset.full}"><p>${esc(f.dataset.cap || '')}</p><div class="row"><a class="ghost sm" href="${f.dataset.full}" download>⬇ Save</a><button class="ghost sm">✕ Close</button></div>`;
    lb.onclick = (e) => { if (e.target.tagName !== 'A') lb.remove(); }; document.body.appendChild(lb);
  });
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
  const a = s.assets, q = a.queue || [], failed = q.filter(x => x.failed), done = q.filter(x => x.done && !x.failed).length;
  await loadChars();
  const cast = (s.cast || []).filter(c => !c.light && (c.portrait || c.file)).map(c => {
    const card = chars.find(x => x.file === c.file);
    return { name: c.name, file: c.file, avatar: card?.avatar || c.portrait, sub: c.role || '', extra: [c.portrait && { url: c.portrait, cap: 'portrait' }, c.sprite && { url: c.sprite, cap: 'sprite' }].filter(Boolean) };
  });
  const men = (s.cast || []).filter(c => c.light).map(c => c.name);
  const html = `<div class="astsum"><b>${done}</b> pictures made${q.length ? ` of ${q.length} planned` : ''}${failed.length ? ` · <span class="bad">${failed.length} failed</span> <button class="primary sm" id="asRedo">🔁 Redo failed pictures</button>` : ''}</div>
    ${failed.length ? `<details class="afail"><summary>What failed</summary><ul>${failed.map(x => `<li>${esc(x.label || x.k)}: <small>${esc(x.failed)}</small></li>`).join('')}</ul></details>` : ''}
    <h3>Cover</h3>${assetGrid(a.cover ? [{ url: a.cover, cap: s.title }] : [], 'wide')}
    <h3>Cast</h3>${await castAssets(cast)}${men.length ? `<p class="hint">Side characters without a card: ${esc(men.join(', '))}</p>` : ''}
    <h3>Episode title cards</h3>${assetGrid(Object.entries(a.cards || {}).map(([n, u]) => ({ url: u, cap: `Episode ${n}: ${s.episodes?.find(e => +e.n === +n)?.title || ''}` })), 'wide')}
    <h3>Locations</h3>${assetGrid(Object.entries(a.locations || {}).map(([n, u]) => ({ url: u, cap: n })), 'wide')}
    <h3>Story scenes</h3><p class="hint">These are spoilers: they show up during play.</p>${assetGrid((a.gallery || []).map(g => ({ url: g.url, cap: `Ep ${g.ep}: ${g.scene || ''}` })), 'wide spoil')}
    <h3>Enemies</h3>${assetGrid(Object.entries(a.foes || {}).map(([n, u]) => ({ url: u, cap: n })))}
    ${s.art ? `<h3>Art direction</h3><div class="aart">${Object.entries(s.art).filter(([k, v]) => typeof v === 'string' && v).map(([k, v]) => `<p><b>${esc(k)}</b> ${esc(v)}</p>`).join('')}</div>` : ''}`;
  assetsScreen(s.title, html);
  const r = $('#asRedo'); if (r) r.onclick = async () => {
    r.disabled = true; const j = await fetch(`/api/stories/${id}/repaint`, { method: 'POST' }).then(r => r.json()).catch(() => ({}));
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

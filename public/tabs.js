// ---------- main tabs: Gacha (every banner across stories and worlds) and Hub (the control hub) ----------
(function addTabs() {
  const main = document.querySelector('main'); if (!main) return;
  for (const [id, html] of [['gacha', '<div class="tabhead"><h1>Gacha</h1><p class="hint">Banners from every story and world. Each has its own Stellar Jade.</p></div><div class="gbody"><p class="hint">Loading banners…</p></div>'],
                            ['phone', '<div class="ptab"></div>'],
                            ['gallery', '<div class="tabhead"><h1>Gallery</h1><p class="hint">Every picture and video you made, by girl. Tap one to see it, enhance it, fix a part or animate it.</p></div><div class="galhost"></div>'],
                            ['inv', '<div class="tabhead"><h1>Inventory</h1><p class="hint">Your bag, currencies, keepsakes and today\'s shop. Each story and world has its own bag.</p></div><div class="invscopes"></div><div class="invbody"></div>'],
                            ['hub', '<div class="tabhead"><h1>Control hub</h1><p class="hint">Everything NIGHTDECK is doing, and the controls for it.</p></div><div class="ctlbody"><p class="hint">Loading…</p></div>']]) {
    if (document.getElementById('view-' + id)) continue;
    const s = document.createElement('section'); s.id = 'view-' + id; s.className = 'view tabview'; s.innerHTML = html; main.appendChild(s);
  }
  // nav buttons (side + bottom bar), placed after Chat
  const side = document.querySelector('.side nav'), bar = document.getElementById('tabbar');
  const add = (nav, v, icon, label, mobile) => {
    if (!nav || nav.querySelector(`[data-view="${v}"]`)) return;
    const b = document.createElement('button'); b.dataset.view = v;
    b.innerHTML = mobile ? `<i>${icon}</i><span>${label}</span>` : `${icon} ${label}`; b.onclick = () => show(v);
    const after = nav.querySelector('[data-view="chat"]'); after ? after.after(b) : nav.appendChild(b);
  };
  add(side, 'hub', '📊', 'Hub', false); add(side, 'inv', '🎒', 'Inventory', false); add(side, 'gallery', '🖼', 'Gallery', false); add(side, 'gacha', '💠', 'Gacha', false); add(side, 'phone', '📱', 'Phone', false);
  add(bar, 'hub', '📊', 'Hub', true); add(bar, 'inv', '🎒', 'Bag', true); add(bar, 'gallery', '🖼', 'Gallery', true); add(bar, 'gacha', '💠', 'Gacha', true); add(bar, 'phone', '📱', 'Phone', true);
})();
const _show0 = show;
show = function (v, keep) {
  _show0(v);
  if (v === 'phone') { PHONE.open = true; if (!keep) { if (PHONE.view === 'thread' && !PHONE.file) PHONE.view = 'home'; phoneRefresh().then(renderPhone); } }
  else if (typeof PHONE !== 'undefined') PHONE.open = false;
  if (v === 'hub') { CTL.open = true; ctlRefresh(); clearInterval(CTL.timer); CTL.timer = setInterval(ctlRefresh, 3000); }
  else { CTL.open = false; clearInterval(CTL.timer); }
  if (v === 'gacha') renderGacha();
  // the gallery lives in its own tab, and inside the picture studio when that is open
  const host = v === 'gallery' ? $('#view-gallery .galhost') : v === 'studio' ? $('#view-studio') : null;
  if (host) { const gt = $('#galTabs'), g = $('#gallery'); if (gt && g && gt.parentElement !== host) { host.appendChild(gt); host.appendChild(g); } if (v === 'gallery' && !window.__allPics) { window.__allPics = true; fetch('/api/allpics').then(r => r.json()).then(j => { const have = new Set(gallery.map(x => String(x.url || '').split('?')[1])); const jobs = gallery.filter(x => x.kind === 'job'); gallery = [...jobs, ...(j.items || [])]; void have; renderGallery(); }).catch(() => {}); }
    if (typeof renderGallery === 'function') renderGallery(); }
  if (typeof INVT !== 'undefined') { INVT.open = v === 'inv'; if (v === 'inv') renderInvTab(); }
};
// the hub lives in its tab now
openCtl = () => show('hub');
closeCtl = () => {};
// ----- Gacha tab -----
function gachaFallbackArt(d) {   // a world with no cover and no drawn people yet: borrow a story cover from that world
  const wid = d.scope.startsWith('world:') ? d.scope.slice(6) : null, st = wid && (ST?.list || []).find(s => s.worldId === wid && s.cover);
  return st?.cover || WORLDS.find(w => w.id === wid)?.cover || null;
}
async function renderGacha() {
  const box = $('#view-gacha .gbody'); if (!box) return;
  if (!WORLDS.length) await listWorlds(); if (typeof listStories === 'function') await listStories();
  const scopes = [...(ST?.list || []).filter(s => (s.playable || s.status === 'ready') && s.economy !== false).map(s => ({ scope: 'story:' + s.id, kind: 'story', title: s.title, sub: WORLDS.find(w => w.id === s.worldId)?.name || '' })),
    ...WORLDS.map(w => ({ scope: 'world:' + w.id, kind: 'world', title: w.name, sub: `${w.npcs || 0} people` }))];
  const data = await Promise.all(scopes.map(x => fetch('/api/jade?scope=' + encodeURIComponent(x.scope)).then(r => r.json()).then(v => ({ ...x, v })).catch(() => null)));
  const ok = data.filter(d => d?.v && !d.v.error);
  if (!ok.length) { box.innerHTML = '<p class="hint">No banners yet. Finish a story in the writers\' room or make a world.</p>'; return; }
  const featuredOf = (v) => (v.banners || []).find(b => b.isFeatured) || (v.banners || []).find(b => b.unlocked);
  const card = (d) => { const b = featuredOf(d.v), f = b?.featuredUnits?.[0], art = f?.body || f?.portrait || b?.cover || d.v.cover || (d.v.pool || []).find(u => u.portrait)?.portrait || gachaFallbackArt(d);
    const locked = (d.v.banners || []).filter(x => !x.unlocked).length, past = (d.v.banners || []).filter(x => x.past).length;
    return `<button class="gcard" data-scope="${esc(d.scope)}"><div class="gart" ${art ? `style="background-image:url('${art}')"` : ''}></div>
      <div class="ginfo"><em>${d.kind === 'story' ? '📖 Story' : '🌍 World'}${d.sub ? ' · ' + esc(d.sub) : ''}</em><b>${esc(d.title)}</b>
      <span>${b ? esc(b.name) : 'Standard warp'}${f ? ` · featuring ${esc(b.featuredUnits.map(u => u.name).join(', '))}` : ''}</span>
      <small>💠 ${fmtJ(d.v.jade)} · ${(d.v.pool || []).filter(u => u.owned).length}/${(d.v.pool || []).length} recruited${past ? ` · ${past} past` : ''}${locked ? ` · ${locked} locked` : ''}</small></div></button>`; };
  const stories = ok.filter(d => d.kind === 'story'), worlds = ok.filter(d => d.kind === 'world');
  box.innerHTML = (stories.length ? `<h3>Stories</h3><div class="ggrid">${stories.map(card).join('')}</div>` : '') + (worlds.length ? `<h3>Worlds</h3><div class="ggrid">${worlds.map(card).join('')}</div>` : '');
  box.querySelectorAll('[data-scope]').forEach(b => b.onclick = () => openWarp(b.dataset.scope, 'warp'));
}

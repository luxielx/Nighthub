// ---------- banners: Featured (newest unlocked) · Past · Standard · Locked, per story chapter or world faction ----------
function bannerPick(v) {
  const bl = v.banners || []; if (!bl.length) return null;
  return bl.find(b => b.id === WARP.banner && b.unlocked) || bl.find(b => b.isFeatured) || bl.find(b => b.unlocked) || bl[0];
}
function bannerStrip(v, cur) {
  const bl = v.banners || [], order = [...bl.filter(b => b.isFeatured), ...bl.filter(b => b.past).reverse(), ...bl.filter(b => b.kind === 'standard'), ...bl.filter(b => !b.unlocked)];
  return `<div class="bnstrip">${order.map(b => `<button class="bncard ${b.id === cur?.id ? 'on' : ''} ${b.unlocked ? '' : 'lock'}" data-bn="${esc(b.id)}" ${b.unlocked ? '' : 'disabled'}
    ${b.cover ? `style="background-image:linear-gradient(180deg,rgba(9,9,11,.15),rgba(9,9,11,.92)),url('${b.cover}')"` : ''}>
    <em>${b.isFeatured ? 'FEATURED' : b.past ? 'PAST' : b.kind === 'standard' ? 'STANDARD' : 'LOCKED'}</em><b>${esc(b.name)}</b>${b.unlocked ? '' : `<small>🔒 ${esc(b.lock || 'Locked')}</small>`}</button>`).join('')}</div>`;
}
const _renderWarpB = renderWarp;
renderWarp = function () {
  _renderWarpB();
  const v = WARP?.v; if (WARP?.tab !== 'warp' || !v?.banners?.length) return;
  const cur = bannerPick(v); WARP.banner = cur?.id;
  const hero = $('#warpScr .wbanner'); if (!hero) return;
  const feat = cur.featuredUnits || [];
  hero.outerHTML = bannerStrip(v, cur) + `<div class="wbanner bnhero" ${cur.cover ? `style="background-image:linear-gradient(90deg,rgba(9,9,11,.96) 35%,rgba(9,9,11,.35)),url('${cur.cover}')"` : ''}>
      <small>${cur.isFeatured ? 'FEATURED WARP' : cur.past ? 'PAST WARP' : 'STANDARD WARP'}</small><h2>${esc(cur.name)}</h2><p class="hint">${esc(cur.desc || '')}</p>
      ${feat.length ? `<div class="wfeat">${feat.slice(0, 4).map(f => unitCard({ ...f, owned: true }, true)).join('')}</div>` : ''}
      <p class="hint">5★ ${(v.rates.SSR * 100).toFixed(0)}% · 4★ ${(v.rates.SR * 100).toFixed(0)}% · 10× always has a 4★ or better · 5★ within <b>${Math.max(0, v.rates.hard - v.pity)}</b> warps${feat.length ? ' · featured win 50% of their rarity' : ''}${cur.guaranteed ? ' · <b class="bnguar">next 5★ is a featured one (guaranteed)</b>' : ''}</p></div>`;
  // the "who can be found here" list follows the selected banner
  const grid = $('#warpScr .ugrid'); if (grid && cur.pool) { const keep = new Set(cur.pool); grid.innerHTML = v.pool.filter(u => keep.has(u.id)).map(u => unitCard(u)).join('') || '<p class="hint">Nobody yet.</p>'; }
  document.querySelectorAll('[data-bn]').forEach(b => b.onclick = () => { WARP.banner = b.dataset.bn; renderWarp(); });
};
// warps go to the selected banner
doWarp = async function (n) {
  const { scope, v } = WARP; if (v.jade < v.cost * (n - Math.min(n, v.inv?.passes || 0))) return toast(`Not enough Stellar Jade (${fmtJ(v.jade)} / ${fmtJ(v.cost * n)})`);
  const r = await jApi('/warp', { scope, n, banner: WARP.banner }); if (r.error) return toast('⚠️ ' + r.error);
  await warpAnimation(r.results); await afterUnlock(r.results.filter(x => x.isNew));
  const keep = WARP.banner; await openWarp(scope, 'warp'); WARP.banner = keep; renderWarp();
};
// cheat: unlock every chapter banner now
const _renderWarpC = renderWarp;
renderWarp = function () {
  _renderWarpC();
  if (WARP?.tab !== 'cheat') return; const p = $('#warpScr .panel'); if (!p || p.querySelector('#chBanners')) return;
  const row = document.createElement('div'); row.className = 'row wrap'; row.style.marginTop = '8px';
  row.innerHTML = '<button class="ghost" id="chBanners">🔓 Unlock all banners</button><button class="ghost" id="chBannersOff">Banners follow the story</button>';
  p.appendChild(row);
  const go = async (on) => { const r = await jApi('/cheat', { scope: WARP.scope, allBanners: on }); toast(r.did?.join(', ') || 'Done'); };
  $('#chBanners').onclick = () => go(true); $('#chBannersOff').onclick = () => go(false);
};

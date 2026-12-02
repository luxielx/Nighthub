// ---------- 🎒 Bag: gifts, consumables, tickets, boxes, mementos (one bag per story / world / home) ----------
const RAR_STAR = { R: 3, SR: 4, SSR: 5 };
const KIND_NAME = { gift: 'Gifts', use: 'Battle items', ticket: 'Tickets', box: 'Boxes', memento: 'Mementos', misc: 'Other' };
const iApi = (p, b) => fetch('/api/inv' + p, b ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) } : undefined).then(r => r.json());
// which bag a character uses: her story, her world, or the home bag for your own characters
function cardScope(c = cur) {
  const nd = c?.data?.extensions?.nightdeck || {};
  if (nd.rpg?.story || nd.story) return 'story:' + (nd.rpg?.story || nd.story);
  if (nd.rpg?.world || nd.world) return 'world:' + (nd.rpg?.world || nd.world);
  return 'home:main';
}
const itemGlyph = (x) => typeof ico === 'function' && ICONS_READY ? ico(x.icon || 'package') : '🎁';
// real photos for items: searched online once by the server and kept (no picture model used); the icon shows until then, or if nothing is found
const ITEM_Q = { rose: 'red rose bouquet', choco: 'box of chocolate truffles', cake: 'strawberry shortcake', tea: 'porcelain tea set', perfume: 'perfume bottle', necklace: 'silver crescent moon necklace',
  plush: 'plush bunny toy', hairpin: 'cherry blossom hair pin', wine: 'vintage red wine bottle', poetry: 'old poetry book', tickets: 'concert tickets', blade: 'whetstone knife sharpening', scarf: 'silk scarf',
  tonic: 'potion bottle glowing', charm: 'protective amulet charm', feather: 'red phoenix feather', film: 'instant camera film photo', date: 'romantic dinner invitation card', outfit: 'dress on mannequin boutique',
  box: 'wrapped gift box ribbon', pouch: 'small drawstring pouch', credits: 'gold coins pile', books: 'stack of old books', passes: 'golden ticket' };
const ITEM_V = {};   // photo version (after "Other photo")
const itemPicQ = (x) => { const id = String(x.itemId || x.id || '').replace(/^i:/, ''); if (/^m:/.test(id)) return null; return { id, q: ITEM_Q[id] || x.name || id }; };
const itemIcon = (x) => { const g = itemGlyph(x), p = S.itemPhotos === false ? null : itemPicQ(x); if (!p?.q) return g;
  return `<img class="itpic" loading="lazy" src="/itemimg/${encodeURIComponent(p.id)}?q=${encodeURIComponent(p.q)}${ITEM_V[p.id] ? '&v=' + ITEM_V[p.id] : ''}" alt="" onerror="this.outerHTML=this.dataset.g" data-g="${esc(g)}">`; };
function itemTile(x, extra = '') {
  return `<button class="itile r${RAR_STAR[x.rar] || 3}" data-item="${esc(x.id)}" ${extra}><span class="iico">${itemIcon(x)}</span><b>${esc(x.name)}</b><small>${'★'.repeat(RAR_STAR[x.rar] || 3)}</small>${x.n > 1 ? `<em>×${x.n}</em>` : ''}</button>`;
}
// ----- the Bag tab in the Warp screen -----
async function bagTab(ctx = WARP) {
  const v = await iApi('?scope=' + encodeURIComponent(ctx.scope)).catch(e => ({ error: e.message })); if (v.error) return `<p class="hint">⚠️ ${esc(v.error)}</p>`;
  ctx.inv = v; const groups = {}; for (const x of v.items) (groups[x.kind] ||= []).push(x);
  const sub = ctx.bagSub || 'items';
  const switcher = `<div class="bagsw"><button class="${sub === 'items' ? 'on' : ''}" data-bsub="items">Items</button><button class="${sub === 'keep' ? 'on' : ''}" data-bsub="keep">Keepsakes${v.keepsakes?.length ? ` · ${v.keepsakes.length}` : ''}</button></div>`;
  if (sub === 'keep') return switcher + keepsakesHtml(v.keepsakes || []);
  const order = ['gift', 'ticket', 'use', 'box', 'memento', 'misc'];
  return switcher + `<div class="bagtop"><span>🪙 <b>${fmtJ(v.credits)}</b> credits</span><span>📘 <b>${v.books}</b> EXP books</span><span>🎫 <b>${v.passes}</b> passes</span>${v.buff ? `<span class="bagbuff">Next battle: ${esc(Object.entries(v.buff).map(([k, x]) => k === 'atk' ? `+${Math.round((x - 1) * 100)}% damage` : k === 'shield' ? 'shields' : 'one revive').join(', '))}</span>` : ''}</div>
    ${v.items.length ? order.filter(k => groups[k]).map(k => `<h3 class="wh">${KIND_NAME[k]}</h3><div class="igrid">${groups[k].map(x => itemTile(x)).join('')}</div>`).join('') : '<p class="hint">Your bag is empty. Battles, episodes and the daily login drop items, or buy some below.</p>'}
    <h3 class="wh">Shop · today</h3><p class="hint">New items every day. The first one is today's deal.</p>
    <div class="igrid">${v.shop.map(x => itemTile(x, `data-buy="${esc(x.id)}"`).replace('</button>', `<i class="iprice${x.deal ? ' deal' : ''}">🪙 ${fmtJ(x.price)}</i></button>`)).join('')}</div>`;
}
function itemSheet(x, scope, buying) {
  const v = (INVT.open && INVT.scope === scope ? INVT : WARP)?.inv, owned = v?.items.find(i => i.id === x.id)?.n || 0;
  const how = x.kind === 'gift' ? 'Give it to her in a 1:1 chat (the gift button next to Picture). Some girls love it, some do not.' : x.kind === 'ticket' ? 'Use it in a 1:1 chat with her (the gift button).' : x.kind === 'memento' ? 'A keepsake from your story.' : '';
  sheet(`<div class="ihead"><span class="iico big r${RAR_STAR[x.rar] || 3}">${itemIcon(x)}</span><div><h3>${esc(x.name)}</h3><small>${'★'.repeat(RAR_STAR[x.rar] || 3)} · ${KIND_NAME[x.kind] || ''}${x.cat ? ' · ' + x.cat : ''}${owned ? ` · you have ${owned}` : ''}</small></div></div>
    <p>${esc(x.desc || '')}</p>${how ? `<p class="hint">${how}</p>` : ''}
    <div class="row end">${buying ? `<button class="ghost" data-q="1">Buy 1 · 🪙 ${fmtJ(x.price)}</button><button class="primary" data-q="5">Buy 5 · 🪙 ${fmtJ(x.price * 5)}</button>` : ['use', 'box'].includes(x.kind) ? `<button class="primary" id="iUse">${x.kind === 'box' ? 'Open' : 'Use for the next battle'}</button>` : ''}</div>`);
  document.querySelectorAll('[data-q]').forEach(b => b.onclick = async () => { const r = await iApi('/buy', { scope, id: x.id, qty: +b.dataset.q }); if (r.error) return toast('⚠️ ' + r.error); toast(`Bought ${b.dataset.q} × ${x.name}`); closeSheet(); bagRefresh(); });
  const pq = S.itemPhotos === false ? null : itemPicQ(x), hd = document.querySelector('#sheet .ihead');
  if (pq?.q && hd) { hd.insertAdjacentHTML('beforeend', '<button class="ghost sm iphoto" title="Find a different photo online">🔄 Other photo</button>');
    hd.querySelector('.iphoto').onclick = async () => { await fetch(`/itemimg/${encodeURIComponent(pq.id)}`, { method: 'DELETE' }); ITEM_V[pq.id] = Date.now(); const im = hd.querySelector('.itpic'); if (im) im.src = `/itemimg/${encodeURIComponent(pq.id)}?q=${encodeURIComponent(pq.q)}&v=${ITEM_V[pq.id]}`; if (WARP) bagRefresh(); }; }
  const u = $('#iUse'); if (u) u.onclick = async () => { const r = await iApi('/use', { scope, id: x.id }); if (r.error) return toast('⚠️ ' + r.error); toast((x.kind === 'box' ? 'You got: ' : '') + r.got.join(', ')); closeSheet(); bagRefresh(); };
}
const _renderWarpI = renderWarp;
renderWarp = function () {
  if (WARP?.tab !== 'bag') { _renderWarpI(); addBagTab(); return; }
  WARP.tab = 'team'; _renderWarpI(); WARP.tab = 'bag'; addBagTab();
  const body = $('#warpScr .wbody'); body.innerHTML = '<p class="hint">Opening your bag…</p>';
  bagTab().then(html => { if (WARP?.tab !== 'bag') return; body.innerHTML = html;
    body.querySelectorAll('[data-bsub]').forEach(b => b.onclick = () => { WARP.bagSub = b.dataset.bsub; renderWarp(); });
    body.querySelectorAll('[data-ks]').forEach(b => b.onclick = () => keepsakeSheet(WARP.inv.keepsakes[+b.dataset.ks]));
    body.querySelectorAll('[data-item]').forEach(b => b.onclick = () => { const buy = b.dataset.buy; const x = buy ? WARP.inv.shop.find(s => s.id === buy) : WARP.inv.items.find(i => i.id === b.dataset.item); if (x) itemSheet(x, WARP.scope, !!buy); }); });
};
function addBagTab() {
  const tabs = $('#warpScr .wtabs'); if (!tabs || tabs.querySelector('[data-wtab="bag"]')) return;
  const b = document.createElement('button'); b.dataset.wtab = 'bag'; b.textContent = '🎒 Bag';
  if (WARP.tab === 'bag') { tabs.querySelectorAll('button').forEach(x => x.classList.remove('on')); b.classList.add('on'); }
  b.onclick = () => { WARP.tab = 'bag'; renderWarp(); };
  tabs.insertBefore(b, tabs.querySelector('[data-wtab="cheat"]'));
}
// ----- gifting and tickets in a 1:1 chat -----
let GIFT_NOTE = null;   // a one-shot note for her next reply (how she feels about the gift)
const _systemPrompt0 = systemPrompt;
systemPrompt = function () { let p = _systemPrompt0(); if (GIFT_NOTE) { p += `\n\n[What just happened] ${GIFT_NOTE}`; GIFT_NOTE = null; } return p; };
async function openGiftSheet() {
  if (!cur || isGroup?.() || isAdventure?.()) return toast('Gifts work in 1:1 chats');
  const c = who(), scope = cardScope(c), v = await iApi('?scope=' + encodeURIComponent(scope)).catch(() => null);
  const usable = (v?.items || []).filter(x => ['gift', 'ticket'].includes(x.kind));
  sheet(`<h3>Give ${esc(c.name)} something</h3><p class="hint">From your ${scope.startsWith('story') ? 'story' : scope.startsWith('world') ? 'world' : 'home'} bag. Gifts raise her affection; she has favourites (and one kind she dislikes).</p>
    ${usable.length ? `<div class="igrid">${usable.map(x => itemTile(x)).join('')}</div>` : '<p class="hint">Nothing to give yet.</p>'}
    <h3 class="wh" style="margin-top:14px">Shop · today</h3><div class="igrid">${(v?.shop || []).filter(x => ['gift', 'ticket'].includes(x.kind)).map(x => itemTile(x, `data-buy="${esc(x.id)}"`).replace('</button>', `<i class="iprice">🪙 ${fmtJ(x.price)}</i></button>`)).join('')}</div>
    <p class="hint">🪙 ${fmtJ(v?.credits || 0)} credits</p>`);
  document.querySelectorAll('#sheet [data-item]').forEach(b => b.onclick = async () => {
    if (b.dataset.buy) { const r = await iApi('/buy', { scope, id: b.dataset.buy, qty: 1 }); if (r.error) return toast('⚠️ ' + r.error); toast('Bought'); return openGiftSheet(); }
    const x = usable.find(i => i.id === b.dataset.item); if (!x) return; closeSheet(); useInChat(c, scope, x);
  });
}
async function useInChat(c, scope, x) {
  if (x.id === 'outfit') return outfitVoucher(c, scope);
  const r = await iApi('/give', { scope, id: x.id, who: c.name, text: `${c.data?.personality || ''} ${c.data?.description || ''}`.slice(0, 1500) });
  if (r.error) return toast('⚠️ ' + r.error);
  if (x.kind === 'gift') {
    const st = relState(c.file); st.affection = Math.max(0, Math.min(100, st.affection + r.gain)); st.lastChange = { a: r.gain, t: 0, why: 'gift: ' + x.name };
    GIFT_NOTE = `${S.user} just gave ${c.name} a gift: ${x.name} (${x.desc}). ${r.tier === 'loves' ? `She LOVES this kind of gift (${x.cat}); show real delight, it touches her.` : r.tier === 'dislikes' ? `She does not like this kind of gift (${x.cat}); react honestly in character (polite, awkward or teasing), not cruel.` : 'She likes it; react warmly in character.'} Do not mention numbers or game terms.`;
    relBump(c.file, 'gifts', 1, `You gave her ${x.name}${r.tier === 'loves' ? ' (she loved it)' : r.tier === 'dislikes' ? ' (not her thing)' : ''}`); if (r.tier === 'loves') relBump(c.file, 'giftsLoved');
    toast(r.tier === 'loves' ? `💗 She loves it! +${r.gain} affection` : r.tier === 'dislikes' ? `😕 Not her thing… ${r.gain} affection` : `💕 +${r.gain} affection`);
    $('#input').value = `*gives you the ${x.name.toLowerCase()}*`;
  } else if (x.id === 'film') {
    GIFT_NOTE = `${S.user} handed ${c.name} an instant camera and asked her for a photo. She agrees in her own way and poses; describe it.`;
    $('#input').value = '*hands you an instant camera* Take a photo for me?';
    setTimeout(() => typeof autoSelfie === 'function' && autoSelfie(null, c, true), 4000);
  } else if (x.id === 'date') { return askDate(true); }   // an invitation always gets a yes
  saveChat(); send();
}
// outfit voucher: a new outfit picture of her, drawn from her look profile with the new clothes
// a fresh outfit that fits her world (modern or not), never the one she usually wears
const OUTFITS = {
  modern: ['black off-shoulder sweater, pleated mini skirt, thigh-high socks', 'white sundress, straw hat, sandals', 'oversized hoodie, bike shorts, sneakers', 'red evening gown, long gloves, high heels', 'denim jacket, crop top, high-waisted jeans',
    'office blouse, pencil skirt, pantyhose, heels', 'floral yukata, obi, hair ornament', 'black lace cocktail dress, choker, earrings', 'sporty tank top, leggings, ponytail', 'cozy cardigan, turtleneck, plaid skirt, boots'],
  other: ['flowing silk robe, jade hairpin, embroidered sash', 'light leather armor, hooded cloak, thigh boots', 'elegant ball gown, tiara, satin gloves', 'shrine maiden outfit, red hakama, white haori', 'battle mage coat, corset, knee boots',
    'qipao with gold embroidery, side slit, hair sticks', 'dancer outfit, sheer veil, gold jewelry', 'hunter outfit, fur-trimmed cape, bracers', 'noble riding habit, cravat, tall boots', 'priestess robe, silver circlet, long sleeves'],
};
function pickOutfit(c) {
  const usual = String(lookOf(c)?.outfit || '').toLowerCase(), pool = OUTFITS[typeof phoneWorld === 'function' && phoneWorld(c) ? 'modern' : 'other'];
  const fresh = pool.filter(o => !o.split(',').some(p => usual.includes(p.trim().split(' ').pop())));
  return (fresh.length ? fresh : pool)[Math.floor(Math.random() * (fresh.length || pool.length))];
}
function outfitVoucher(c, scope) {
  sheet(`<h3>Outfit voucher: ${esc(c.name)}</h3><p class="hint">Describe the outfit, or leave it empty and she picks something that suits her.</p>
    <label class="glabel">Outfit<input id="ovText" placeholder="e.g. black qipao with gold embroidery, thigh-high stockings"></label>
    <div class="row end"><button class="primary" id="ovGo">Commission it</button></div>`);
  $('#ovGo').onclick = async () => {
    const r = await iApi('/give', { scope, id: 'outfit', who: c.name }); if (r.error) return toast('⚠️ ' + r.error);
    let outfit = $('#ovText').value.trim(); closeSheet();
    if (!outfit) outfit = pickOutfit(c); else outfit = typeof clothTags === 'function' ? clothTags(outfit) : outfit;
    const L = { ...(lookOf(c) || {}), outfit }; const tags = lookTags(L);
    const styleId = preferredStyle('chat'), face = await faceRefFor(c).catch(() => null);
    const msg = { role: 'char', text: `*${c.name} shows off a new outfit.*`, media: [{ kind: 'job', label: 'Trying it on…' }] }; msgs.push(msg); renderMsgs();
    try {
      const wf = sdxlWF(`${stylePos(styleId)}, solo, 1girl, ${tags}, (full body:1.2), (wide shot, whole figure from head to feet, face visible:1.2), standing, posing, looking at viewer, fashion photo, simple background`, styleNeg(styleId) + ', (elongated body, long torso, unnaturally long legs, stretched body, tiny head:1.3), (head out of frame, cropped head:1.4), bad anatomy, multiple views', 832, 1216, styleId, { face, faceDetailOnly: true });
      const o = await jobRun(face ? 'imageface' : 'image', wf, (t) => { msg.media[0] = { kind: 'job', label: t }; renderMsgs(); });
      msg.media = [{ kind: 'image', url: o[0].url, prompt: outfit }]; addToGallery?.(msg.media, c.file); renderMsgs(); saveChat();
      GIFT_NOTE = `${c.name} just put on a new outfit ${S.user} commissioned for her: ${outfit}. React to wearing it.`; toast('New outfit ready');
    } catch (e) { msg.media = [{ kind: 'job', label: '⚠️ ' + e.message }]; renderMsgs(); }
  };
}
// the gift button in the chat toolbar
(function () {
  const pic = document.getElementById('btnPic'); if (!pic || document.getElementById('btnGift')) return;
  const b = document.createElement('button'); b.id = 'btnGift'; b.title = 'Give her a gift or use a ticket'; b.textContent = '🎁 Gift'; b.onclick = openGiftSheet; pic.after(b);
})();

// ----- keepsakes: a memory book of what she gave you and what your stories left behind -----
function keepsakesHtml(list) {
  if (!list.length) return '<p class="hint">No keepsakes yet. Girls give you something when you grow close or after a good date, and every finished episode leaves a memento.</p>';
  const by = {}; list.forEach((k, i) => (by[k.kind === 'memento' ? '📖 ' + (k.from || 'Story') : k.from || 'Someone'] ||= []).push({ ...k, i }));
  return Object.entries(by).map(([from, ks]) => { const c = chars.find(x => x.file === ks[0].file || x.name === from);
    return `<div class="kgroup"><div class="khead">${c ? avatarHtml(c) : ''}<b>${esc(from)}</b><small>${ks.length} keepsake${ks.length > 1 ? 's' : ''}</small></div>
      <div class="igrid">${ks.map(k => `<button class="itile ktile ${k.spicy ? 'spicy' : ''}" data-ks="${k.i}"><span class="iico">${typeof ico === 'function' && ICONS_READY ? ico(k.icon || 'heart') : '🎀'}</span><b>${esc(k.name)}</b><small>${new Date(k.t).toLocaleDateString([], { month: 'short', day: 'numeric' })}</small></button>`).join('')}</div></div>`; }).join('');
}
function keepsakeSheet(k) {
  if (!k) return;
  sheet(`<div class="ihead"><span class="iico big r5">${typeof ico === 'function' && ICONS_READY ? ico(k.icon || 'heart') : '🎀'}</span><div><h3>${esc(k.name)}</h3><small>${k.kind === 'memento' ? 'Memento' : k.kind === 'date' ? 'From a date' : 'A gift'} · from ${esc(k.from || '')} · ${new Date(k.t).toLocaleDateString()}</small></div></div>
    ${k.desc ? `<blockquote class="knote">${esc(k.desc)}</blockquote>` : ''}`);
}

// ---------- 🎒 Inventory tab: the bag of any story / world / home, outside the Warp screen ----------
const INVT = { open: false, scope: null, bagSub: 'items', inv: null };
function bagRefresh() { if (WARP && $('#warpScr')) renderWarp(); if (INVT.open) renderInvTab(); }
async function renderInvTab() {
  const box = $('#view-inv .invbody'), top = $('#view-inv .invscopes'); if (!box) return;
  if (typeof WORLDS !== 'undefined' && !WORLDS.length && typeof listWorlds === 'function') await listWorlds();
  if (typeof listStories === 'function' && !(ST?.list || []).length) await listStories();
  const scopes = [{ scope: 'home:main', label: '🏠 Home' }, ...(ST?.list || []).filter(s => s.playable || s.status === 'ready').map(s => ({ scope: 'story:' + s.id, label: '📖 ' + s.title })), ...(WORLDS || []).map(w => ({ scope: 'world:' + w.id, label: '🌍 ' + w.name }))];
  if (!INVT.scope || !scopes.some(x => x.scope === INVT.scope)) { const c = typeof cur !== 'undefined' && cur ? cardScope(cur) : null; INVT.scope = scopes.some(x => x.scope === c) ? c : scopes[0].scope; }
  top.innerHTML = scopes.map(x => `<button class="${x.scope === INVT.scope ? 'on' : ''}" data-iscope="${esc(x.scope)}">${esc(x.label)}</button>`).join('');
  top.querySelectorAll('[data-iscope]').forEach(b => b.onclick = () => { INVT.scope = b.dataset.iscope; renderInvTab(); });
  box.innerHTML = box.innerHTML.trim() ? box.innerHTML : '<p class="hint">Opening your bag…</p>';
  const html = await bagTab(INVT); if (!INVT.open) return; box.innerHTML = html;
  box.querySelectorAll('[data-bsub]').forEach(b => b.onclick = () => { INVT.bagSub = b.dataset.bsub; renderInvTab(); });
  box.querySelectorAll('[data-ks]').forEach(b => b.onclick = () => keepsakeSheet(INVT.inv.keepsakes[+b.dataset.ks]));
  box.querySelectorAll('[data-item]').forEach(b => b.onclick = () => { const buy = b.dataset.buy; const x = buy ? INVT.inv.shop.find(s => s.id === buy) : INVT.inv.items.find(i => i.id === b.dataset.item); if (x) itemSheet(x, INVT.scope, !!buy); });
}

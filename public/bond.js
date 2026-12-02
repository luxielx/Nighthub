// ---------- 💞 Bond perks: what she shares with you unlocks with affection, or with her copies (dupes) pulled from banners ----------
// Each perk opens at an affection level OR at an eidolon (E1 = one extra copy). "Devoted" needs E6 for banner girls.
// Girls who are on no banner (Home cards) use affection only.
const BOND = { dupes: {}, at: 0, safe: false };
const PERKS = [
  { id: 'date', icon: '💞', name: 'Dates', desc: 'She can say yes when you ask her out', aff: 30, e: 1 },
  { id: 'mood', icon: '🎭', name: 'Read her mood', desc: 'See how she feels and why (otherwise it stays hidden)', aff: 35, e: 1 },
  { id: 'mind', icon: '💭', name: 'Read her mind', desc: 'Now and then you see what she really thinks under her reply', aff: 60, e: 2 },
  { id: 'photo', icon: '📷', name: 'Selfies', desc: 'She sends photos of herself in texts', aff: 40, e: 1 },
  { id: 'outfit', icon: '👗', name: 'Wardrobe', desc: 'Outfit vouchers work on her', aff: 50, e: 2 },
  { id: 'video', icon: '🎬', name: 'Video clips', desc: 'Short videos in texts (worlds with phones)', aff: 65, e: 3 },
  { id: 'spicy', icon: '🔥', name: 'Private side', desc: 'Flirty, revealing photos and intimate keepsakes', aff: 75, e: 4 },
  { id: 'devoted', icon: '💍', name: 'Devoted', desc: 'She texts you first more often and almost never turns down a date', aff: 95, e: 6, dupeOnly: true },
];
async function bondLoad(force) {
  if (!force && Date.now() - BOND.at < 30e3) return BOND.dupes;
  BOND.dupes = await fetch('/api/jade/bonds').then(r => r.json()).catch(() => BOND.dupes); BOND.at = Date.now(); return BOND.dupes;
}
bondLoad();
const bondAff = (c) => (cur?.file === c.file && chatState?.affection != null ? chatState.affection : null) ?? META?.[c.file]?.mem?.rel?.a ?? 35;
function perkState(c, p) {
  const nd = c?.data?.extensions?.nightdeck || {}, d = BOND.dupes[c.file], a = bondAff(c), e = d?.e ?? 0;
  const gacha = !!(d || nd.story || nd.world);   // she can be pulled on a story or world banner
  const byAff = (!p.dupeOnly || !gacha) && a >= p.aff, byE = gacha && !!d && e >= p.e;
  const need = !gacha ? `affection ${p.aff}` : p.dupeOnly ? `E${p.e} (${d ? `${p.e - e} more cop${p.e - e === 1 ? 'y' : 'ies'}` : 'pull her first'})` : `affection ${p.aff} or E${p.e}`;
  return { ok: byAff || byE, a, e, owned: !!d, gacha, need, via: byAff ? 'affection' : byE ? 'copies' : '' };
}
function hasPerk(c, id) { const p = PERKS.find(x => x.id === id); return !p || !c || perkState(c, p).ok; }
function perkGate(c, id) {
  const p = PERKS.find(x => x.id === id); if (!p || !c) return true;
  const s = perkState(c, p); if (s.ok) return true;
  toast(`🔒 ${p.name} with ${c.name} opens at ${s.need}. Now: affection ${s.a}${s.gacha ? `, E${s.owned ? s.e : '–'}` : ''}`); return false;
}
function perksHtml(c) {
  return `<div class="perks">${PERKS.map(p => { const s = perkState(c, p);
    return `<div class="perk ${s.ok ? 'on' : ''}"><span class="pi">${s.ok ? p.icon : '🔒'}</span><div><b>${p.name}</b><small>${esc(p.desc)}</small><small class="pneed">${s.ok ? `Unlocked (${s.via === 'copies' ? 'her copies' : 'affection'})` : 'Opens at ' + esc(s.need)}</small></div></div>`; }).join('')}</div>
    <p class="hint">Affection ${bondAff(c)}/100${perkState(c, PERKS[0]).gacha ? ` · copies: ${BOND.dupes[c.file] ? 'E' + BOND.dupes[c.file].e : 'not pulled yet'} (each extra copy from a banner raises her E level)` : ' · she is on no banner, so affection opens everything'}</p>`;
}
// tell the player when something new opens (checked for the girl you are talking to)
async function perkWatch() {
  if (!cur || isGroup() || (typeof isAdventure === 'function' && isAdventure()) || typeof relOf !== 'function') return;
  await bondLoad(); await relLoad?.(); const c = cur, s = relOf(c.file), had = s.perks || null, now = PERKS.filter(p => perkState(c, p).ok).map(p => p.id);
  if (had) { const fresh = now.filter(id => !had.includes(id)); for (const id of fresh) { const p = PERKS.find(x => x.id === id); toast(`🔓 ${c.name}: ${p.icon} ${p.name} unlocked`); relBump(c.file, 'perksOpened', 1, `${p.name} unlocked`); } }
  if (!had || now.join() !== had.join()) { s.perks = now; relSave(); }
}
setInterval(perkWatch, 15e3);

// ----- where the perks bite -----
const _askDateB = askDate;
askDate = async function (viaTicket = false) { if (cur && !isGroup() && !(typeof dateOn === 'function' && dateOn()) && !perkGate(cur, 'date')) return; return _askDateB(viaTicket); };
const _dateOddsB = dateOdds;
dateOdds = function (c, ticket) { const o = _dateOddsB(c, ticket); if (hasPerk(c, 'devoted') && !o.yes && Math.random() < 0.9) { o.yes = true; o.why.push('she is devoted to you'); } return o; };
const _useInChatB = useInChat;
useInChat = async function (c, scope, x) { if (x.id === 'date' && !perkGate(c, 'date')) return; if (x.id === 'outfit' && !perkGate(c, 'outfit')) return; return _useInChatB(c, scope, x); };
const _outfitVoucherB = outfitVoucher;
outfitVoucher = function (c, scope) { if (!perkGate(c, 'outfit')) return; return _outfitVoucherB(c, scope); };
// texts: photos and videos only once unlocked; how daring her photos are
const _deviceOfB = deviceOf;
deviceOf = async function (c) { const d = await _deviceOfB(c); return { ...d, images: !!d.images && hasPerk(c, 'photo'), video: !!d.video && hasPerk(c, 'video') }; };
const _textSystemB = textSystem;
textSystem = function (c, dev) {
  return _textSystemB(c, dev) + (dev.images ? (hasPerk(c, 'spicy') ? ' Your photos may be flirty or revealing when the mood is right.' : ' Keep any photos tasteful and clothed.') : '') +
    (hasPerk(c, 'devoted') ? ' You are devoted to him and text him often.' : '');
};
const _unveilB = unveil;
unveil = async function (c, i) { BOND.safe = !hasPerk(c, 'spicy'); try { return await _unveilB(c, i); } finally { BOND.safe = false; } };
const _sdxlWFB = sdxlWF;
sdxlWF = function (pos, neg, ...rest) { return _sdxlWFB(pos, BOND.safe ? `${neg ? neg + ', ' : ''}(nsfw, nude, topless, nipples:1.3)` : neg, ...rest); };
// she texts first more often when devoted (an extra chance on its own timer)
async function devotedPing() {
  if (PHONE.busy || S.textFirst === false || !idleLife() || (typeof socIdle === 'function' && !socIdle())) return;
  const d = contacts().filter(c => hasPerk(c, 'devoted') && !(PHONE.threads[c.file]?.unread) && Date.now() - (PHONE.threads[c.file]?.last?.t || 0) > 2 * 36e5);
  const c = d[Math.floor(Math.random() * d.length)]; if (!c || Math.random() < 0.5) return;
  try { const out = await herReply(c, true); if (out.length) { toast(`📱 ${c.name}: ${out[0].text || 'sent you something'}`.slice(0, 90)); phoneRefresh(); } } catch (e) {}
}
setInterval(devotedPing, 25 * 60e3);

// ----- show the perks: in "Our story" and in her gacha page -----
const _openOurStoryB = openOurStory;
openOurStory = async function (c) {
  await bondLoad(true); await _openOurStoryB(c);
  const sh = document.querySelector('#sheet .rgrid'); if (!sh) return;
  const box = document.createElement('div'); box.innerHTML = `<h4 class="hubsub">What she shares with you</h4>${perksHtml(c)}`; sh.after(box);
  const body = exprCache?.[c.file]?.body; if (body) { const im = document.createElement('img'); im.className = 'rbody'; im.src = body; sh.before(im); }
};
const _unitMenuB = unitMenu;
unitMenu = async function (id) {
  _unitMenuB(id); const u = WARP.v.roster.find(x => x.id === id), c = u?.file && chars.find(x => x.file === u.file); if (!c) return;
  await bondLoad(true); const pl = document.querySelector('#sheet .pwrlist'); if (!pl) return;
  const box = document.createElement('details'); box.className = 'uperks'; box.innerHTML = `<summary>💞 Bond perks · E${u.eidolon || 0}</summary>${perksHtml(c)}`; pl.before(box);
};
// pulled a copy of someone you already have: say what it opened
const _warpAnimationB = warpAnimation;
warpAnimation = async function (res) {
  const r = await _warpAnimationB(res); bondLoad(true);
  const seen = new Set();
  for (const u of (res || []).filter(x => !x.isNew && x.file)) { if (seen.has(u.file)) continue; seen.add(u.file);
    const opened = PERKS.filter(p => p.e <= u.eidolon && p.e > u.eidolon - (res.filter(x => x.file === u.file && !x.isNew).length)).map(p => p.icon + ' ' + p.name);
    toast(`⭐ ${u.name} E${u.eidolon}${opened.length ? ' · opens ' + opened.join(', ') : ''}`); }
  return r;
};

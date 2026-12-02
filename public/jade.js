// ---------- 💠 Stellar Jade + Warp (gacha). Every story and every world has its own wallet and banner. ----------
const JADE = { unlocked: new Set(), mem: {}, cache: {} };
const fmtJ = (n) => (+n || 0).toLocaleString();
// which wallet the current adventure pays into (null = rewards off)
function jadeScope(c = cur) {
  const rpg = c?.data?.extensions?.nightdeck?.rpg; if (!rpg) return null;
  if (rpg.story) { const sp = STORYP?.[rpg.story]; return sp && sp.economy === false ? null : 'story:' + rpg.story; }
  if (rpg.world) { const w = typeof WCACHE !== 'undefined' ? WCACHE[rpg.world] : null; return w && w.economy === false ? null : 'world:' + rpg.world; }
  return null;
}
const jApi = (p, b) => fetch('/api/jade' + p, b ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) } : undefined).then(r => r.json());
async function loadUnlocked() { try { JADE.unlocked = new Set(await jApi('/unlocked')); } catch (e) {} }

// ---------- earning ----------
async function earnJade(kind, amount, key, reason) {
  const scope = jadeScope(); if (!scope) return;
  try {
    const r = await jApi('/earn', { scope, kind, amount, key: `${cur.file}|${key}`, reason });
    if (r.got) { JADE.cache[scope] = r.jade; jadeToast(r.got, reason + itemText(r.items) + (r.drops?.length ? ' · 🎒 ' + r.drops.join(', ') : '')); renderJadeChip(); }
  } catch (e) {}
}
const ITEMS = { credits: ['🪙', 'Credits'], books: ['📘', 'EXP Books'], passes: ['🎫', 'Star Rail Passes'] };
const itemText = (it) => it && Object.keys(it).length ? ' · ' + Object.entries(it).map(([k, v]) => `${ITEMS[k]?.[0] || ''}+${fmtJ(v)}`).join(' ') : '';
function jadeToast(n, why) {
  const el = document.createElement('div'); el.className = 'jtoast'; el.innerHTML = `<b>💠 +${fmtJ(n)}</b><span>${esc(why || '')}</span>`;
  document.body.appendChild(el); setTimeout(() => el.classList.add('out'), 2200); setTimeout(() => el.remove(), 2700);
  if (typeof sfx === 'function') sfx('item');
}
// engine notes -> rewards (each pays once per playthrough thanks to the key)
function jadeNotes(notes) {
  for (const n of notes || []) {
    let m;
    if ((m = n.match(/^✅ Quest complete: (.+)/))) earnJade('quest', 90, 'q:' + m[1], 'Quest complete');
    else if ((m = n.match(/^⬆ LEVEL (\d+)/))) earnJade('level', 60, 'lv:' + m[1], 'Level up');
    else if ((m = n.match(/^👤 New character: ([^(]+)/))) earnJade('meet', 15, 'meet:' + m[1].trim(), 'New acquaintance');
  }
}
async function jadeDaily() {
  const scope = jadeScope(); if (!scope) return;
  try { const r = await jApi('/daily', { scope }); if (r.got) { JADE.cache[scope] = r.jade; jadeToast(r.got, 'Daily login'); } else JADE.cache[scope] = r.jade; renderJadeChip(); } catch (e) {}
}
function renderJadeChip() {
  const scope = jadeScope(), hud = $('#rpgHud'); if (!hud) return;
  let chip = hud.querySelector('.jchip');
  if (!scope) { chip?.remove(); return; }
  if (!chip) { chip = document.createElement('button'); chip.className = 'ghost sm jchip'; chip.title = 'Stellar Jade · Warp'; chip.onclick = () => openWarp(jadeScope()); hud.querySelector('.hudrow')?.appendChild(chip); }
  chip.textContent = `💠 ${JADE.cache[scope] != null ? fmtJ(JADE.cache[scope]) : '…'}`;
  if (JADE.cache[scope] == null) jApi('?scope=' + encodeURIComponent(scope)).then(v => { JADE.cache[scope] = v.jade; renderJadeChip(); }).catch(() => {});
}

// ---------- the Warp screen ----------
const RAR = { SSR: { stars: 5, cls: 'ssr' }, SR: { stars: 4, cls: 'sr' }, R: { stars: 3, cls: 'r' } };
let WARP = null;
async function openWarp(scope, tab = 'warp') {
  if (!scope) return toast('No Stellar Jade here');
  const v = await jApi('?scope=' + encodeURIComponent(scope)).catch(e => ({ error: e.message })); if (v.error) return toast('⚠️ ' + v.error);
  WARP = { scope, v, tab }; JADE.cache[scope] = v.jade; renderWarp();
}
function closeWarp() { $('#warpScr')?.remove(); WARP = null; renderJadeChip(); }
function unitCard(u, big = false) {
  const r = RAR[u.rarity] || RAR.R;
  if (u.item) return `<div class="ucard ${r.cls} ${big ? 'big' : ''} uitem"><div class="uico">${typeof ico === 'function' && typeof ICONS_READY !== 'undefined' && ICONS_READY ? ico(u.icon || 'package') : ({ coins: '🪙', 'book-open': '📘', ticket: '🎫' }[u.icon] || '🎁')}</div>
    <div class="uinfo"><i>${'★'.repeat(r.stars)}</i><b>${esc(u.name)}</b></div></div>`;   // a goodie from the warp (3★ always, 4★ sometimes)
  return `<div class="ucard ${r.cls} ${big ? 'big' : ''} ${u.owned === false ? 'locked' : ''}" ${u.id ? `data-unit="${esc(u.id)}"` : ''}>
    ${u.portrait ? `<img src="${(big && (u.body || (typeof exprCache !== 'undefined' && exprCache[u.file]?.body))) || u.portrait}">` : `<div class="usil">?</div>`}
    <div class="uinfo"><i>${'★'.repeat(r.stars)}${u.lvl ? ` <span class="ulv">Lv${u.lvl}</span>` : ''}</i><b>${esc(u.owned === false ? '???' : u.name)}</b>${u.eidolon ? `<small>E${u.eidolon}</small>` : ''}</div></div>`;
}
function renderWarp() {
  const { v, tab } = WARP; let el = $('#warpScr');
  if (!el) { el = document.createElement('div'); el.id = 'warpScr'; document.body.appendChild(el); }
  const toHard = Math.max(0, v.rates.hard - v.pity);
  const body = tab === 'warp' ? `
      <div class="wbanner" ${v.cover ? `style="background-image:linear-gradient(90deg,rgba(8,4,20,.95) 30%,rgba(8,4,20,.4)),url('${v.cover}')"` : ''}>
        <small>EVENT WARP</small><h2>${esc(v.name)}</h2>
        <div class="wfeat">${v.featured.slice(0, 4).map(f => unitCard({ ...f, rarity: 'SSR' }, true)).join('')}</div>
        <p class="hint">SSR ${(v.rates.SSR * 100).toFixed(0)}% · SR ${(v.rates.SR * 100).toFixed(0)}% · 3★ pulls are credits, training books and gifts; a 4★ is a girl or a 4★ goodie · 10× warps always include a 4★ or better · SSR guaranteed within <b>${toHard}</b> warps</p></div>
      <div class="row wrap end wbtns">${v.daily ? '<button class="ghost" id="wDaily">🎁 Daily 300</button>' : ''}
        <button class="wbtn" data-warp="1">Warp ×1<span>${v.inv?.passes ? '🎫 1' : '💠 ' + v.cost}</span></button><button class="wbtn ten" data-warp="10">Warp ×10<span>${v.inv?.passes ? `🎫 ${Math.min(10, v.inv.passes)} + 💠 ${v.cost * (10 - Math.min(10, v.inv.passes))}` : '💠 ' + v.cost * 10}</span></button></div>
      <h3 class="wh">Who can be found here</h3><div class="ugrid">${v.pool.map(u => unitCard(u)).join('')}</div>`
    : tab === 'roster' ? `<div class="ugrid">${[...v.roster].sort((a, b) => (b.stats?.power || 0) - (a.stats?.power || 0)).map(u => unitCard({ ...u, owned: true })).join('') || '<p class="hint">Nobody yet. Warp to recruit characters.</p>'}</div><p class="hint">Tap a character to chat 1:1 or change your team. They remember what happened in your story.</p>`
    : tab === 'team' ? `<div class="teamrow">${[0, 1, 2, 3].map(i => { const id = v.team[i], u = v.roster.find(x => x.id === id); return u ? unitCard({ ...u, owned: true }) : `<div class="ucard empty" data-slot="${i}"><div class="usil">＋</div></div>`; }).join('')}</div>
      <p class="hint">Team power: <b>${fmtJ(v.team.map(id => v.roster.find(x => x.id === id)?.stats?.power || 0).reduce((a, b) => a + b, 0))}</b> · Your team of 4 fights with you and can join your adventures as companions. Tap a member to level up or swap.</p>`
    : `<div class="panel"><h2>// 🛠 CHEATS <small>it's your game</small></h2>
        <div class="row"><input id="chJade" type="number" value="16000" style="flex:1"><button class="primary" id="chAdd">💠 Add jade</button></div>
        <div class="row wrap" style="margin-top:8px"><button class="ghost" data-cheat="nextSSR">✨ Next warp is SSR</button><button class="ghost" data-cheat="unlock">🔓 Unlock everyone</button><button class="ghost" data-cheat="resetPity">↺ Reset pity</button><button class="ghost" data-cheat="maxEidolon">⭐ Max eidolons</button><button class="ghost" data-cheat="maxLevel">⬆ Everyone Lv80</button></div>
        <div class="row wrap" style="margin-top:8px"><button class="ghost" data-give="credits:1000000">🪙 +1M credits</button><button class="ghost" data-give="books:200">📘 +200 books</button><button class="ghost" data-give="passes:10">🎫 +10 passes</button></div></div>`;
  el.innerHTML = `<div class="wtop"><div class="wtabs">${[['warp', '✦ Warp'], ['roster', `Roster ${v.roster.length}`], ['team', 'Team'], ['cheat', '🛠']].map(([k, n]) => `<button class="${tab === k ? 'on' : ''}" data-wtab="${k}">${n}</button>`).join('')}</div>
      <div class="wjade">💠 ${fmtJ(v.jade)} <span class="winv">🪙 ${fmtJ(v.inv?.credits)} · 📘 ${fmtJ(v.inv?.books)} · 🎫 ${fmtJ(v.inv?.passes)}</span></div><button class="wx" id="wClose">✕</button></div><div class="wbody">${body}</div>`;
  $('#wClose').onclick = closeWarp;
  el.querySelectorAll('[data-wtab]').forEach(b => b.onclick = () => { WARP.tab = b.dataset.wtab; renderWarp(); });
  el.querySelectorAll('[data-warp]').forEach(b => b.onclick = () => doWarp(+b.dataset.warp));
  const dl = $('#wDaily'); if (dl) dl.onclick = async () => { const r = await jApi('/daily', { scope: WARP.scope }); if (r.got) jadeToast(r.got, 'Daily login'); openWarp(WARP.scope, 'warp'); };
  if (tab === 'roster' || tab === 'team') el.querySelectorAll('[data-unit]').forEach(c => c.onclick = () => unitMenu(c.dataset.unit));
  el.querySelectorAll('[data-slot]').forEach(c => c.onclick = () => { WARP.tab = 'roster'; renderWarp(); toast('Tap a character → Add to team'); });
  const add = $('#chAdd'); if (add) add.onclick = () => cheat({ jade: +$('#chJade').value });
  el.querySelectorAll('[data-cheat]').forEach(b => b.onclick = () => cheat({ [b.dataset.cheat]: b.dataset.cheat === 'unlock' ? 'all' : true }));
  el.querySelectorAll('[data-give]').forEach(b => b.onclick = () => { const [k, n] = b.dataset.give.split(':'); cheat({ [k]: +n }); });
}
async function cheat(b) {
  const r = await jApi('/cheat', { scope: WARP.scope, ...b }); if (r.error) return toast('⚠️ ' + r.error);
  toast('🛠 ' + (r.did.join(', ') || 'done')); if (b.unlock) await afterUnlock(null);
  openWarp(WARP.scope, 'cheat');
}
function unitMenu(id) {
  const u = WARP.v.roster.find(x => x.id === id); if (!u) return;
  const inTeam = WARP.v.team.includes(id), st = u.stats || {}, k = u.kit || {}, inv = WARP.v.inv || {};
  const els = WARP.v.elements || [], el = els.find(e => e.name === k.element);
  sheet(`<div class="row" style="gap:12px;align-items:flex-start"><div style="width:110px;flex:none">${unitCard({ ...u, owned: true })}</div><div style="flex:1;min-width:0"><h3 style="margin:0">${esc(u.name)} <small class="hint">Lv${u.lvl}/${WARP.v.maxLv}</small></h3>
      <p class="hint">${esc(u.role || '')} · ${u.rarity}${u.eidolon ? ' · E' + u.eidolon : ''}${k.class ? ' · ' + esc(k.class) : ''}${k.element ? ' · ' + (el?.icon || '') + ' ' + esc(k.element) : ''}${k.row ? ' · ' + esc(k.row) + ' row' : ''}</p>
      <div class="ustats"><span>❤ HP <b>${fmtJ(st.hp)}</b></span><span>⚔ ATK <b>${fmtJ(st.atk)}</b></span><span>🛡 DEF <b>${fmtJ(st.def)}</b></span><span>💨 SPD <b>${fmtJ(st.spd)}</b></span><span>✦ Power <b>${fmtJ(st.power)}</b></span></div></div></div>
    ${(k.skills || []).length ? `<div class="uskills">${k.skills.map(x => `<div><b>${esc(x.name)}</b> <small>${esc(x.kind || '')}${x.cd ? ' · CD ' + x.cd : ''}</small><p class="hint">${esc(x.desc || '')}</p></div>`).join('')}${k.passive?.name ? `<div><b>✧ ${esc(k.passive.name)}</b> <small>passive</small><p class="hint">${esc(k.passive.desc || '')}</p></div>` : ''}</div>` : ''}
    ${u.next ? `<div class="ulvup"><span class="hint">Next level: 📘 ${u.next.books} · 🪙 ${fmtJ(u.next.credits)} &nbsp;(you have 📘 ${fmtJ(inv.books)} · 🪙 ${fmtJ(inv.credits)})</span>
      <div class="row wrap"><button class="primary sm" data-lv="1">⬆ Level up</button><button class="ghost sm" data-lv="10">+10</button><button class="ghost sm" data-lv="max">Max</button></div></div>` : '<p class="hint">⭐ Max level</p>'}
    <div class="pwrlist">${u.file ? `<button class="pwr" id="umChat"><b>💬 Chat with ${esc(u.name)}</b><small>A private chat. She remembers what happened in your story.</small></button>` : `<button class="pwr" id="umMake"><b>✍ Write ${esc(u.name)}'s card</b><small>Creates her full character card and portrait.</small></button>`}
      <button class="pwr" id="umTeam"><b>${inTeam ? '➖ Remove from team' : '➕ Add to team'}</b></button></div>`);
  document.querySelectorAll('[data-lv]').forEach(b => b.onclick = async () => {
    const r = await jApi('/levelup', { scope: WARP.scope, id, times: b.dataset.lv === 'max' ? 'max' : +b.dataset.lv }); if (r.error) return toast('⚠️ ' + r.error);
    if (typeof sfx === 'function') sfx('level'); toast(`⬆ ${u.name} is now Lv${r.lvl}`); const v = await jApi('?scope=' + encodeURIComponent(WARP.scope)); WARP.v = v; unitMenu(id); });
  const ch = $('#umChat'); if (ch) ch.onclick = async () => { closeSheet(); closeWarp(); await loadChars(); const c = chars.find(x => x.file === u.file); if (c) openChar(c); else toast('Card not found'); };
  const mk = $('#umMake'); if (mk) mk.onclick = async () => { mk.disabled = true; mk.querySelector('b').textContent = 'Writing and painting… (~1 min)'; await afterUnlock([u]); closeSheet(); openWarp(WARP.scope, 'roster'); };
  $('#umTeam').onclick = async () => { const ids = inTeam ? WARP.v.team.filter(x => x !== id) : [...WARP.v.team, id].slice(-4); await jApi('/team', { scope: WARP.scope, ids }); closeSheet(); openWarp(WARP.scope, WARP.tab); };
}
const _closeSheet0 = closeSheet; closeSheet = function () { _closeSheet0(); if (WARP && $('#warpScr')) jApi('?scope=' + encodeURIComponent(WARP.scope)).then(v => { if (WARP) { WARP.v = v; renderWarp(); } }).catch(() => {}); };

// ---------- the warp itself ----------
async function doWarp(n) {
  const { scope, v } = WARP; if (v.jade < v.cost * (n - Math.min(n, v.inv?.passes || 0))) return toast(`Not enough Stellar Jade (${fmtJ(v.jade)} / ${fmtJ(v.cost * n)})`);
  const r = await jApi('/warp', { scope, n }); if (r.error) return toast('⚠️ ' + r.error);
  await warpAnimation(r.results);
  await afterUnlock(r.results.filter(x => x.isNew));
  openWarp(scope, 'warp');
}
function warpAnimation(res) {
  return new Promise(done => {
    const best = res.some(x => x.rarity === 'SSR') ? 'ssr' : res.some(x => x.rarity === 'SR') ? 'sr' : 'r';
    const el = document.createElement('div'); el.className = 'warpfx ' + best; el.innerHTML = `<div class="wstars"></div><div class="worb"></div><div class="wflash"></div><div class="wcards"></div><small class="wskip">tap to skip</small>`;
    document.body.appendChild(el);
    const stars = el.querySelector('.wstars'); for (let i = 0; i < 60; i++) { const s = document.createElement('i'); s.style.left = Math.random() * 100 + '%'; s.style.animationDelay = Math.random() * 1.2 + 's'; s.style.animationDuration = 0.6 + Math.random() * 0.8 + 's'; stars.appendChild(s); }
    if (typeof sfx === 'function') sfx('battle');
    let skipped = false, step = 0; const timers = [];
    const show = () => {
      el.classList.add('reveal'); if (typeof sfx === 'function') sfx(best === 'ssr' ? 'ssr' : best === 'sr' ? 'level' : 'success');
      const box = el.querySelector('.wcards'); box.classList.toggle('one', res.length === 1);
      res.forEach((u, i) => { const t = setTimeout(() => { const d = document.createElement('div'); d.innerHTML = unitCard(u, res.length === 1); const c = d.firstElementChild; c.classList.add('flip'); if (u.isNew) c.insertAdjacentHTML('beforeend', '<em class="unew">NEW</em>'); box.appendChild(c); if (u.rarity !== 'R' && typeof sfx === 'function') sfx(u.rarity === 'SSR' ? 'crit' : 'item'); }, skipped ? 0 : i * 230); timers.push(t); });
    };
    timers.push(setTimeout(show, 1700));
    el.onclick = () => { step++; if (!el.classList.contains('reveal')) { skipped = true; timers.forEach(clearTimeout); show(); return; } if (step > 0 && el.querySelectorAll('.wcards .ucard').length >= res.length) { el.remove(); done(); } else { skipped = true; } };
  });
}
// pulled people get a real chat card (story cast already has one; world people may still be sketches)
async function afterUnlock(units) {
  if (units?.length) for (const u of units) {
    if (u.file || !u.world) continue;
    try { const w = await getWorld(u.world); const npc = (w.npcs || []).find(n => n.name === u.name); if (!npc) continue;
      toast(`✍ Writing ${u.name}'s card…`); const file = await makeFullCharacter(w, npc, true); await jApi('/link', { scope: WARP?.scope || 'world:' + u.world, id: u.id, file }); } catch (e) { toast('⚠️ ' + u.name + ': ' + e.message); }
  }
  await loadUnlocked(); await loadChars();
}

// ---------- pulled characters remember the story in 1:1 chats ----------
async function loadStoryMem(id) { try { JADE.mem[id] = await fetch('/api/storymem/' + id).then(r => r.json()); } catch (e) {} return JADE.mem[id]; }
function storyMemoryBlock(me) {
  const nd = me?.data?.extensions?.nightdeck; if (!nd?.story || nd.rpg) return '';
  const m = JADE.mem[nd.story]; if (!m) return '';
  const mine = m.chars?.[me.name] || [];
  return `\n[What ${me.name} lived through with ${S.user} in their story]\n${m.recaps.slice(-8).map(r => `Episode ${r.ep}: ${r.text}`).join('\n') || '(the story has only begun)'}` +
    (m.choices?.length ? `\nChoices ${S.user} made: ${m.choices.slice(-6).map(c => c.text).join('; ')}` : '') +
    (mine.length ? `\n${me.name}'s own moments: ${mine.slice(-8).join(' ')}` : '') +
    `\nThis private chat happens outside the story. ${me.name} remembers all of the above and is exactly the person from the story (same voice, secrets, feelings toward ${S.user} as things stand now).`;
}
async function recordStoryMemory(ep, recap, castNames, choice) {
  const id = storyId(); if (!id) return;
  const chars = {}; for (const n of castNames || []) chars[n] = `Ep${ep}: ${recap}`;
  try { await fetch('/api/storymem/' + id, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ep, play: cur.file, recap, chars, choice }) }); } catch (e) {}
}

// ---------- wiring ----------
const _openChar1 = openChar;
openChar = async function (c, go) {
  const r = await _openChar1(c, go);
  const nd = c?.data?.extensions?.nightdeck;
  if (nd?.story && !nd.rpg) await loadStoryMem(nd.story);
  if (nd?.rpg) { if (nd.rpg.world && typeof getWorld === 'function') await getWorld(nd.rpg.world).catch(() => {}); setTimeout(() => { renderJadeChip(); jadeDaily(); }, 600); }
  return r;
};
loadUnlocked().then(() => { if (typeof renderCharList === 'function') renderCharList(); });

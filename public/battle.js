// ---------- ⚔ Battles: Memento Mori-style turn-based PvE with an Auto / Manual toggle ----------
// The server plans the stages, stats and rewards; the fight itself plays out here.
// Turn order by speed (action value), skills on cooldowns, elements, front/back rows, shields, buffs and debuffs.
let BTL = null;
const bApi = (p, b) => fetch('/api/battle' + p, b ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) } : undefined).then(r => r.json());
const B_HP = 2.5;   // longer fights so skills come around
const B_KIND = { damage: '🗡', aoe: '💥', heal: '💚', buff: '⬆', debuff: '⬇', shield: '🛡' };

// ----- the stage list (a tab of the Warp screen) -----
async function battleTab() {
  const v = await bApi('?scope=' + encodeURIComponent(WARP.scope)).catch(e => ({ error: e.message }));
  if (v.error) return `<p class="hint">⚠️ ${esc(v.error)}</p>`;
  WARP.bv = v; const next = v.cleared + 1;
  const team = v.allies.length ? v.allies.map(a => `<div class="bmini" title="${esc(a.name)}">${a.portrait ? `<img src="${a.portrait}">` : '?'}<i>Lv${a.lvl}</i></div>`).join('') : '<p class="hint">Nobody on your team yet. Warp first, then pick your team.</p>';
  return `<div class="bhead"><div class="bteam">${team}</div><div><b>Team power ✦ ${fmtJ(v.power)}</b><p class="hint">${v.allies.length < 4 ? 'Tip: a full team of 4 fights much better. ' : ''}Level up in Roster. Stages ${v.cleared}/${v.stages.length} cleared.</p></div></div>
    <div class="bstages">${v.stages.map(s => { const lock = s.n > next, cls = s.cleared ? 'done' : s.n === next ? 'next' : lock ? 'lock' : '';
      const risk = !lock && !s.cleared ? (v.power >= s.power ? 'ok' : v.power >= s.power * 0.8 ? 'mid' : 'hard') : '';
      return `<button class="bstage ${cls} ${s.boss ? 'boss' : ''}" data-stage="${s.n}" ${lock ? 'disabled' : ''}><b>${s.boss ? '👑 ' : ''}${s.n}</b><small>Lv${s.lvl}</small><span class="${risk}">✦ ${fmtJ(s.power)}</span>${s.cleared ? '<em>✓</em>' : ''}<p>${esc(s.names.slice(0, 3).join(' · '))}</p></button>`; }).join('')}</div>
    <p class="hint">First clear: 💠 jade (bosses every 5th stage pay more). Replays give 🪙 credits and 📘 EXP books.</p>`;
}

// ----- start a fight -----
async function openBattle(scope, n) {
  const d = await bApi('/start', { scope, n }); if (d.error) return toast('⚠️ ' + d.error);
  return openBattleWith(scope, n, d);
}
async function openBattleWith(scope, n, d, story = null) {
  const unit = (u, side, i) => {
    const k = u.kit || {}, st = u.stats;
    return { side, i, id: u.id, name: u.name, hero: !!u.hero, file: u.file || null, img: u.sprite || null, portrait: u.portrait || u.art || null, art: u.art || null, boss: !!u.boss,
      el: k.element || '', cls: k.class || 'striker', row: /back/i.test(k.row || '') ? 'back' : 'front', skills: (k.skills || []).slice(0, 3).map(s => ({ ...s, kind: B_KIND[s.kind] ? s.kind : 'damage', cd: Math.max(2, Math.min(6, +s.cd || 3)), power: Math.max(1, Math.min(5, +s.power || 3)) })),
      maxhp: Math.round(st.hp * B_HP), hp: Math.round(st.hp * B_HP), atk: st.atk, def: st.def, spd: st.spd, shield: 0, fx: [], cds: {}, av: 10000 / st.spd, lvl: u.lvl };
  };
  const A = d.allies.map((u, i) => unit(u, 'a', i)), E = d.enemies.map((u, i) => unit(u, 'e', i));
  [...A, ...E].forEach(u => u.skills.forEach((s, k) => u.cds[k] = Math.ceil(s.cd / 2)));   // skills charge up at the start
  // cut-out sprites for card characters (made by the background remover), when they exist
  if (d.buff?.atk) A.forEach(u => u.fx.push({ stat: 'atk', mult: d.buff.atk, turns: 99 }));   // battle tonic
  if (d.buff?.shield) A.forEach(u => u.shield = Math.round(u.maxhp * d.buff.shield));        // guard charm
  BTL = { scope, d, n: d.stage.n, story, A, E, revive: d.buff?.revive || 0, els: d.elements || [], auto: !!d.auto, speed: d.speed || 1, round: 1, log: [], over: false, waiting: null, skip: false };
  renderBattle(); if (typeof sfx === 'function') sfx('battle');
  await bSleep(700); battleLoop();
}
const bSleep = (ms) => BTL?.skip ? Promise.resolve() : new Promise(r => setTimeout(r, ms / (BTL?.speed || 1)));
const alive = (arr) => arr.filter(u => u.hp > 0);
const elIcon = (name) => (BTL?.els || []).find(e => e.name === name)?.icon || '';

// element wheel: the first four form a cycle (each beats the next), the last two beat each other
function elMult(a, b) {
  const names = BTL.els.map(e => e.name), i = names.indexOf(a), j = names.indexOf(b);
  if (i < 0 || j < 0) return 1;
  if (i < 4 && j < 4) return (i + 1) % 4 === j ? 1.3 : (j + 1) % 4 === i ? 0.85 : 1;
  if (i >= 4 && j >= 4 && i !== j) return 1.3;
  return 1;
}
const stat = (u, k) => u[k] * u.fx.filter(f => f.stat === k).reduce((m, f) => m * f.mult, 1);

// ----- rendering -----
function bUnitHtml(u) {
  const pic = u.hero && !u.portrait ? `<div class="bframe bhero">⭐<b>${esc(u.name[0] || '?')}</b></div>` : u.img ? `<img class="bsprite" src="${u.img}">` : u.portrait ? `<div class="bframe"><img src="${u.portrait}"></div>` : `<div class="bframe bfoe">${elIcon(u.el) || '👹'}<b>${esc(u.name[0] || '?')}</b></div>`;
  return `<div class="bu ${u.side} ${u.row} ${u.boss ? 'boss' : ''} ${u.hp <= 0 ? 'ko' : ''}" id="bu_${u.side}${u.i}" data-bt="${u.side}${u.i}">
    ${pic}<div class="bbar"><i style="width:${100 * u.hp / u.maxhp}%"></i>${u.shield ? `<s style="width:${Math.min(100, 100 * u.shield / u.maxhp)}%"></s>` : ''}</div>
    <div class="bname">${elIcon(u.el)} ${esc(u.name)} <small>Lv${u.lvl}</small></div>
    <div class="bfx">${u.fx.map(f => `<span>${f.mult > 1 ? '⬆' : '⬇'}${f.turns}</span>`).join('')}</div></div>`;
}
function renderBattle() {
  let el = $('#battleScr'); if (!el) { el = document.createElement('div'); el.id = 'battleScr'; document.body.appendChild(el); }
  const bg = BTL.d.place || BTL.d.cover;
  const side = (arr, s) => `<div class="bside ${s}">${(s === 'a' ? ['back', 'front'] : ['front', 'back']).map(row => `<div class="bcol">${arr.filter(u => u.row === row).map(bUnitHtml).join('')}</div>`).join('')}</div>`;
  el.innerHTML = `<div class="bbg" ${bg ? `style="background-image:url('${bg}')"` : ''}></div>
    <div class="btop"><button class="ghost sm" id="bQuit">✕</button><b>${BTL.d.stage.boss ? '👑 BOSS · ' : ''}Stage ${BTL.n}</b><span class="hint">Round <b id="bRound">${BTL.round}</b></span><div class="border" id="bOrder"></div>
      <div class="bctl"><button class="ghost sm ${BTL.auto ? 'on' : ''}" id="bAuto">${BTL.auto ? '⚙ AUTO' : '✋ MANUAL'}</button><button class="ghost sm" id="bSpeed">${BTL.speed}×</button><button class="ghost sm" id="bSkip" title="Finish instantly">⏭</button></div></div>
    <div class="bfield">${side(BTL.A, 'a')}<div class="bmid" id="bMid"></div>${side(BTL.E, 'e')}</div>
    <div class="bact" id="bAct"></div><div class="blog" id="bLog"></div>`;
  $('#bQuit').onclick = () => { if (BTL.over || confirm('Leave this fight? It counts as a loss.')) closeBattle(); };
  $('#bAuto').onclick = () => { BTL.auto = !BTL.auto; bApi('/prefs', { scope: BTL.scope, auto: BTL.auto }); $('#bAuto').textContent = BTL.auto ? '⚙ AUTO' : '✋ MANUAL'; $('#bAuto').classList.toggle('on', BTL.auto); if (BTL.auto && BTL.waiting) BTL.waiting(null); };
  $('#bSpeed').onclick = () => { BTL.speed = BTL.speed >= 4 ? 1 : BTL.speed * 2; $('#bSpeed').textContent = BTL.speed + '×'; bApi('/prefs', { scope: BTL.scope, speed: BTL.speed }); };
  $('#bSkip').onclick = () => { BTL.skip = true; BTL.auto = true; if (BTL.waiting) BTL.waiting(null); };
  renderOrder();
}
function refreshUnit(u) { const n = $('#bu_' + u.side + u.i); if (n) n.outerHTML = bUnitHtml(u); }
function renderOrder() {
  const el = $('#bOrder'); if (!el || BTL.skip) return;
  // preview the next 7 turns from the current action values
  const sim = [...alive(BTL.A), ...alive(BTL.E)].map(u => ({ u, av: u.av })), out = [];
  for (let k = 0; k < 7 && sim.length; k++) { sim.sort((a, b) => a.av - b.av); const t = sim[0]; out.push(t.u); const dv = t.av; sim.forEach(x => x.av -= dv); t.av = 10000 / t.u.spd; }
  el.innerHTML = out.map((u, k) => `<span class="${u.side} ${k ? '' : 'now'}" title="${esc(u.name)}">${u.portrait || u.img ? `<img src="${u.img || u.portrait}">` : esc(u.name[0])}</span>`).join('');
}
function floatNum(u, text, cls) {
  if (BTL.skip) return; const n = $('#bu_' + u.side + u.i); if (!n) return;
  const f = document.createElement('div'); f.className = 'bnum ' + cls; f.textContent = text; n.appendChild(f); setTimeout(() => f.remove(), 1100);
}
function bBanner(text, side) {
  if (BTL.skip) return; const m = $('#bMid'); if (!m) return;
  m.innerHTML = `<div class="bskill ${side}">${text}</div>`; setTimeout(() => { if (m.firstChild) m.firstChild.classList.add('out'); }, 900 / BTL.speed);
}
function blog(t) { BTL.log.push(t); const el = $('#bLog'); if (el && !BTL.skip) { el.textContent = t; } }

// ----- the fight -----
async function battleLoop() {
  try { await battleLoop0(); } catch (e) { if (BTL) { console.error(e); toast('⚠️ Battle error: ' + e.message); } }   // closed mid-turn: nothing to do
}
async function battleLoop0() {
  while (BTL && !BTL.over) {
    const all = [...alive(BTL.A), ...alive(BTL.E)];
    all.sort((a, b) => a.av - b.av); const u = all[0], dv = u.av; all.forEach(x => x.av -= dv); u.av = 10000 / u.spd;
    await takeTurn(u);
    if (!BTL || BTL.over) return;
    const aw = alive(BTL.A).length, ew = alive(BTL.E).length;
    if (!ew) return finish(true); if (!aw) return finish(false);
    BTL.turns = (BTL.turns || 0) + 1;
    const r = 1 + Math.floor(BTL.turns / Math.max(1, BTL.A.length + BTL.E.length)); if (r !== BTL.round) { BTL.round = r; const rn = $('#bRound'); if (rn) rn.textContent = r; }
    if (BTL.round > 30) return finish(false, 'Time is up');
    renderOrder();
  }
}
async function takeTurn(u) {
  for (const k in u.cds) if (u.cds[k] > 0) u.cds[k]--;
  u.fx = u.fx.map(f => ({ ...f, turns: f.turns - 1 })).filter(f => f.turns > 0);
  const n = $('#bu_' + u.side + u.i); n?.classList.add('turn');
  let act = null;
  if (u.side === 'a' && !BTL.auto) act = await askAction(u);
  if (!BTL) return;
  if (!act) act = aiAction(u);
  await doAction(u, act);
  $('#bu_' + u.side + u.i)?.classList.remove('turn');
}
const foesOf = (u) => alive(u.side === 'a' ? BTL.E : BTL.A), friendsOf = (u) => alive(u.side === 'a' ? BTL.A : BTL.E);
function defaultTarget(u) {
  const f = foesOf(u), front = f.filter(x => x.row === 'front');
  if (u.cls === 'sniper' || u.cls === 'mage') return [...f].sort((a, b) => a.hp - b.hp)[0];   // ranged: picks off the weakest
  const pool = front.length ? front : f; return pool[Math.floor(Math.random() * pool.length)];
}
function aiAction(u) {
  const ready = u.skills.map((s, k) => ({ s, k })).filter(x => !u.cds[x.k]);
  const friends = friendsOf(u), hurt = friends.filter(x => x.hp < x.maxhp * 0.55), low = friends.filter(x => x.hp < x.maxhp * 0.75 && !x.shield);
  const pick = (kind) => ready.find(x => x.s.kind === kind);
  const choice = (hurt.length && pick('heal')) || (low.length && pick('shield')) || (foesOf(u).length >= 2 && pick('aoe')) || pick('damage') || pick('debuff') || pick('buff') || (ready.find(x => x.s.kind === 'aoe'));
  return choice ? { k: choice.k, target: needsTarget(choice.s) ? defaultTarget(u) : null } : { k: -1, target: defaultTarget(u) };
}
const needsTarget = (s) => ['damage', 'debuff'].includes(s?.kind);
function askAction(u) {
  return new Promise(resolve => {
    BTL.waiting = (a) => { BTL.waiting = null; $('#bAct').innerHTML = ''; document.querySelectorAll('.bu.e').forEach(x => x.classList.remove('pick')); resolve(a); };
    const btn = (k, s) => { const cd = k >= 0 ? u.cds[k] : 0; return `<button class="bskbtn ${cd ? 'cd' : ''}" data-sk="${k}" ${cd ? 'disabled' : ''}><b>${k < 0 ? '⚔' : B_KIND[s.kind] || '✦'} ${esc(k < 0 ? 'Attack' : s.name)}</b><small>${k < 0 ? 'basic hit' : cd ? `ready in ${cd}` : esc(s.kind)}</small></button>`; };
    $('#bAct').innerHTML = `<div class="bwho">${esc(u.name)}'s turn</div>${btn(-1)}${u.skills.map((s, k) => btn(k, s)).join('')}`;
    $('#bAct').querySelectorAll('[data-sk]').forEach(b => b.onclick = () => {
      const k = +b.dataset.sk, s = u.skills[k];
      if (k >= 0 && !needsTarget(s)) return BTL.waiting({ k });
      // pick a target: tap an enemy (or tap the same button again for the suggested one)
      $('#bAct').querySelectorAll('.bskbtn').forEach(x => x.classList.toggle('sel', x === b));
      document.querySelectorAll('.bu.e:not(.ko)').forEach(x => { x.classList.add('pick'); x.onclick = () => BTL.waiting({ k, target: BTL.E[+x.dataset.bt.slice(1)] }); });
      b.onclick = () => BTL.waiting({ k, target: defaultTarget(u) });
      blog('Tap an enemy to target');
    });
  });
}
function bHit(u, t, m, opts = {}) {
  const crit = Math.random() < 0.12, em = elMult(u.el, t.el);
  const ak = stat(u, 'atk'); let dmg = Math.round(ak * m * 1.3 * ak / (ak + stat(t, 'def')) * em * (crit ? 1.6 : 1) * (0.92 + Math.random() * 0.16));
  let abs = 0; if (t.shield) { abs = Math.min(t.shield, dmg); t.shield -= abs; dmg -= abs; }
  t.hp = Math.max(0, t.hp - dmg);
  floatNum(t, `${crit ? '✦' : ''}${dmg + abs}${em > 1 ? '!' : ''}`, crit ? 'crit' : em > 1 ? 'weak' : em < 1 ? 'resist' : '');
  const n = $('#bu_' + t.side + t.i); if (n && !BTL.skip) { n.classList.remove('hurt'); void n.offsetWidth; n.classList.add('hurt'); }
  if (t.hp <= 0 && t.side === 'a' && BTL.revive > 0) { BTL.revive--; t.hp = Math.round(t.maxhp * 0.5); floatNum(t, 'REVIVE', 'heal'); blog(`Phoenix feather: ${t.name} gets back up!`); }
  if (t.hp <= 0) { blog(`${t.name} is down`); if (typeof sfx === 'function' && !BTL.skip) sfx('ko'); }
  return dmg;
}
async function doAction(u, act) {
  const s = act.k >= 0 ? u.skills[act.k] : null, p = s?.power || 3;
  const n = $('#bu_' + u.side + u.i); if (n && !BTL.skip) n.classList.add('lunge');
  if (s) { bBanner(`${B_KIND[s.kind] || '✦'} ${esc(s.name)}`, u.side); u.cds[act.k] = s.cd; if (typeof sfx === 'function' && !BTL.skip) sfx('skill'); await bSleep(450); }
  else if (typeof sfx === 'function' && !BTL.skip) sfx('hit');
  const kind = s?.kind || 'basic';
  if (kind === 'basic' || kind === 'damage') {
    const t = act.target?.hp > 0 ? act.target : defaultTarget(u); if (t) { const d = bHit(u, t, kind === 'basic' ? 1 : 1.1 + 0.22 * p); blog(`${u.name} → ${t.name}: ${d}`); }
  } else if (kind === 'aoe') {
    for (const t of foesOf(u)) bHit(u, t, 0.5 + 0.13 * p); blog(`${u.name} hits everyone`);
  } else if (kind === 'heal') {
    const t = [...friendsOf(u)].sort((a, b) => a.hp / a.maxhp - b.hp / b.maxhp)[0], amt = Math.round(stat(u, 'atk') * (0.9 + 0.25 * p) * B_HP * 0.6);
    for (const x of friendsOf(u)) { const g = Math.min(x.maxhp - x.hp, Math.round(amt * (x === t ? 1 : 0.35))); x.hp += g; if (g) floatNum(x, '+' + g, 'heal'); refreshUnit(x); }
    blog(`${u.name} heals the team`);
  } else if (kind === 'shield') {
    const t = [...friendsOf(u)].sort((a, b) => a.hp / a.maxhp - b.hp / b.maxhp)[0], amt = Math.round(stat(u, 'def') * (1.2 + 0.35 * p) * B_HP * 0.5);
    for (const x of friendsOf(u)) { const g = Math.round(amt * (x === t ? 1 : 0.4)); x.shield = Math.min(x.maxhp, x.shield + g); floatNum(x, '🛡' + g, 'shield'); refreshUnit(x); }
    blog(`${u.name} shields the team`);
  } else if (kind === 'buff') {
    for (const x of friendsOf(u)) { x.fx.push({ stat: 'atk', mult: 1.15 + 0.05 * p, turns: 3 }); floatNum(x, 'ATK⬆', 'buff'); refreshUnit(x); }
    blog(`${u.name} rallies the team`);
  } else if (kind === 'debuff') {
    const t = act.target?.hp > 0 ? act.target : defaultTarget(u); if (t) { bHit(u, t, 0.7 + 0.1 * p); t.fx.push({ stat: 'def', mult: Math.max(0.5, 0.78 - 0.04 * p), turns: 3 }); t.fx.push({ stat: 'atk', mult: 0.88, turns: 2 }); floatNum(t, 'DEF⬇', 'debuff'); blog(`${u.name} weakens ${t.name}`); }
  }
  [...BTL.A, ...BTL.E].forEach(x => { if (x !== u) refreshUnit(x); });
  await bSleep(s ? 650 : 420);
  refreshUnit(u);
  await bSleep(150);
}
async function finish(won, why) {
  BTL.over = true; BTL.skip = false; [...BTL.A, ...BTL.E].forEach(refreshUnit);
  if (BTL.story) {   // a fight inside a story: small rewards, then back to the narrator with the result
    const st = BTL.story, d = BTL.d; let r = null; if (won) r = await bApi('/storywin', { scope: BTL.scope, lvl: d.stage.lvl, boss: d.stage.boss }).catch(() => null);
    if (typeof sfx === 'function') sfx(won ? 'level' : 'fail');
    const hurt = BTL.A.map(u => `${u.name} ${u.hp <= 0 ? 'down' : Math.round(u.hp / u.maxhp * 100) + '% HP'}`).join(', ');
    const res = { won, why: why || '', rounds: BTL.round, allies: hurt, foesLeft: BTL.E.filter(u => u.hp > 0).map(u => u.name), mvp: [...BTL.A].filter(u => u.hp > 0).sort((a, b) => b.hp / b.maxhp - a.hp / a.maxhp)[0]?.name || '' };
    const box = document.createElement('div'); box.className = 'bresult ' + (won ? 'win' : 'lose');
    box.innerHTML = `<h1>${won ? 'VICTORY' : 'DEFEAT'}</h1><p>${won ? 'You won the fight.' : esc(why || 'Your side fell.')}</p>${won && r?.items ? `<div class="brew"><span>🪙 +${fmtJ(r.items.credits)} · 📘 +${r.items.books}</span>${r.drops?.length ? `<span>🎒 ${esc(r.drops.join(', '))}</span>` : ''}</div>` : ''}
      <p class="hint">${esc(hurt)}</p><div class="row wrap" style="justify-content:center"><button class="primary" id="bStory">📖 Back to the story</button>${won ? '' : '<button class="ghost" id="bRetry">↻ Try again</button>'}</div>`;
    $('#battleScr').appendChild(box);
    $('#bStory').onclick = () => { closeBattle(); st.done(res); };
    const rt = $('#bRetry'); if (rt) rt.onclick = () => { const sc = BTL.scope, dd = BTL.d; closeBattle(); openBattleWith(sc, 0, dd, st); };
    return;
  }
  let r = null; if (won) { r = await bApi('/win', { scope: BTL.scope, n: BTL.n }).catch(() => null); if (r?.jade != null) JADE.cache[BTL.scope] = r.jade; }
  if (typeof sfx === 'function') sfx(won ? 'level' : 'fail');
  const items = r?.items ? Object.entries(r.items).map(([k, v]) => `${ITEMS[k]?.[0] || ''} +${fmtJ(v)}`).join(' · ') : '';
  const mvp = [...BTL.A].sort((a, b) => b.hp - a.hp)[0];
  const box = document.createElement('div'); box.className = 'bresult ' + (won ? 'win' : 'lose');
  box.innerHTML = `<h1>${won ? 'VICTORY' : 'DEFEAT'}</h1><p>${won ? (r?.first ? `First clear of stage ${BTL.n}!` : `Stage ${BTL.n} cleared again`) : esc(why || 'Your team fell')}</p>
    ${won ? `<div class="brew">${r?.got ? `<b>💠 +${fmtJ(r.got)}</b>` : ''}<span>${items}</span>${r?.drops?.length ? `<span>🎒 ${esc(r.drops.join(', '))}</span>` : ''}</div>${mvp ? `<p class="hint">Still standing strongest: ${esc(mvp.name)}</p>` : ''}` : `<p class="hint">Level up your team in Roster, swap in a different element, or try Manual mode to time your heals and big skills.</p>`}
    <div class="row wrap" style="justify-content:center">${won && BTL.n < 30 ? '<button class="primary" id="bNext">Next stage ▶</button>' : ''}<button class="ghost" id="bRetry">↻ ${won ? 'Replay' : 'Retry'}</button><button class="ghost" id="bBack">Stages</button></div>`;
  $('#battleScr').appendChild(box);
  const sc = BTL.scope, n = BTL.n;
  $('#bBack').onclick = () => { closeBattle(); openWarp(sc, 'battle'); };
  $('#bRetry').onclick = () => { closeBattle(); openBattle(sc, n); };
  const nx = $('#bNext'); if (nx) nx.onclick = () => { closeBattle(); openBattle(sc, n + 1); };
}
function closeBattle() { if (BTL?.waiting) BTL.waiting(null); $('#battleScr')?.remove(); BTL = null; if (typeof renderJadeChip === 'function') renderJadeChip(); }

// ----- hook into the Warp screen: a ⚔ Battle tab -----
const _renderWarp0 = renderWarp;
renderWarp = function () {
  if (WARP?.tab !== 'battle') { _renderWarp0(); addBattleTab(); return; }
  WARP.tab = 'cheat'; _renderWarp0(); WARP.tab = 'battle'; addBattleTab();   // reuse the frame, then swap the body
  const body = $('#warpScr .wbody'); body.innerHTML = '<p class="hint">Loading stages…</p>';
  battleTab().then(html => { if (WARP?.tab !== 'battle') return; body.innerHTML = html;
    body.querySelectorAll('[data-stage]').forEach(b => b.onclick = () => { const sc = WARP.scope; closeWarp(); openBattle(sc, +b.dataset.stage); }); });
};
function addBattleTab() {
  const tabs = $('#warpScr .wtabs'); if (!tabs || tabs.querySelector('[data-wtab="battle"]')) return;
  const b = document.createElement('button'); b.dataset.wtab = 'battle'; b.textContent = '⚔ Battle'; if (WARP.tab === 'battle') { tabs.querySelectorAll('button').forEach(x => x.classList.remove('on')); b.classList.add('on'); }
  b.onclick = () => { WARP.tab = 'battle'; renderWarp(); };
  tabs.insertBefore(b, tabs.querySelector('[data-wtab="cheat"]'));
}
// a ⚔ button next to the 💠 chip in adventures
const _renderJadeChip0 = renderJadeChip;
renderJadeChip = function () {
  _renderJadeChip0();
  const scope = jadeScope(), hud = $('#rpgHud'); if (!hud) return; let b = hud.querySelector('.bchip');
  if (!scope) { b?.remove(); return; }
  if (!b) { b = document.createElement('button'); b.className = 'ghost sm bchip'; b.title = 'Battles'; b.textContent = '⚔'; b.onclick = () => openWarp(jadeScope(), 'battle'); hud.querySelector('.jchip')?.after(b); }
};

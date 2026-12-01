// NIGHTDECK economy: 💠 Stellar Jade. Every story and every world has its own wallet and its own banner.
// Jade is earned by playing (story beats, episodes, quests, exploring, fights, daily) and spent on a server-side gacha
// (fair rolls, pity, saved roster). Pulled characters join your team and unlock a 1:1 chat card that remembers the story.
const fs = require('fs');
const path = require('path');

module.exports = function economy(ctx) {
  const { ROOT, log, safe } = ctx;
  const F = path.join(ROOT, 'data', 'wallets.json'), MEM = path.join(ROOT, 'data', 'storymem'); fs.mkdirSync(MEM, { recursive: true });
  const SDIR = path.join(ROOT, 'data', 'stories'), WDIR = path.join(ROOT, 'data', 'worlds');
  const COST = 160, START = 3200, DAILY = 300;
  const RATES = { SSR: 0.04, SR: 0.18 }, SOFT = 50, HARD = 70;     // generous: you are the only player
  const CAP = { beat: 25, choice: 45, episode: 240, finale: 900, quest: 90, level: 60, meet: 15, region: 45, win: 30, boss: 180, misc: 80 };
  const readJSON = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return null; } };
  const cardAvatar = (file) => file && /\.png$/i.test(file) ? '/characters/' + encodeURIComponent(file) : null;

  let DB = readJSON(F) || { wallets: {} };
  const persist = () => fs.writeFileSync(F, JSON.stringify(DB));
  function W(scope) {
    if (!/^(story|world):[\w-]+$/.test(scope)) throw new Error('bad wallet');
    if (!DB.wallets[scope]) { DB.wallets[scope] = { inv: { credits: 20000, books: 10, passes: 0 }, jade: START, pity: { since: 0, lost: false }, roster: {}, team: [], log: [{ t: Date.now(), d: START, why: 'Welcome gift' }], earned: {}, daily: '', nextSSR: false }; persist(); }
    const w = DB.wallets[scope]; w.inv ||= { credits: 20000, books: 10, passes: 0 }; const ks = Object.keys(w.earned); if (ks.length > 3000) for (const k of ks.slice(0, 1000)) delete w.earned[k]; w.log = w.log.slice(-120);
    return w;
  }

  // ----- game rules: simple stats, upgrade = level up -----
  const MAXLV = 80, RBASE = { SSR: { hp: 1100, atk: 620, def: 460 }, SR: { hp: 900, atk: 500, def: 380 }, R: { hp: 760, atk: 420, def: 320 } };
  const CLASS_MOD = { striker: { atk: 1.15, def: 0.9 }, guardian: { hp: 1.2, def: 1.25, atk: 0.85 }, support: { hp: 1.05, atk: 0.85 }, mage: { atk: 1.2, hp: 0.9, def: 0.85 }, sniper: { atk: 1.25, hp: 0.85, def: 0.8 } };
  const lvCost = (lv) => ({ books: 1 + Math.floor(lv / 10), credits: 500 + lv * 150 });
  function unitStats(u, kit) {
    const b = RBASE[u.rarity] || RBASE.R, k = kit || {}, cm = CLASS_MOD[String(k.class || '').toLowerCase()] || {}, lv = u.lvl || 1;
    const grow = 1 + 0.09 * (lv - 1), eid = 1 + 0.06 * (u.eidolon || 0), knob = (x) => 0.85 + 0.03 * Math.max(1, Math.min(10, +x || 5));
    const hp = Math.round(b.hp * grow * eid * (cm.hp || 1) * knob(k.hp)), atk = Math.round(b.atk * grow * eid * (cm.atk || 1) * knob(k.atk)), def = Math.round(b.def * grow * eid * (cm.def || 1) * knob(k.def));
    const spd = Math.round(95 + (+k.spd || 5) * 2 + (u.rarity === 'SSR' ? 4 : u.rarity === 'SR' ? 2 : 0));
    return { hp, atk, def, spd, power: Math.round(hp / 4 + atk * 1.4 + def + spd * 3) };
  }
  // item rewards that come with jade (each reward kind gives the rest of the economy too)
  const LOOT = { beat: { credits: 600 }, choice: { credits: 800, books: 1 }, episode: { credits: 6000, books: 6, passes: 1 }, finale: { credits: 20000, books: 20, passes: 5 }, quest: { credits: 2500, books: 2 },
    level: { books: 2 }, meet: { credits: 300 }, region: { credits: 1500, books: 1 }, win: { credits: 1200, books: 1 }, boss: { credits: 8000, books: 5, passes: 1 } };

  // ----- who can be pulled in this wallet's banner -----
  // the gacha only offers women: story cast has a gender; world people are judged from what we know about them
  const MALE = /\b(male|man|men|boy|guy|gentleman|he|him|his|husband|father|brother|son|king|lord|prince|monk|priest|sir|mister|mr)\b/i, FEMALE = /\b(female|woman|women|girl|lady|she|her|wife|mother|sister|daughter|queen|princess|priestess|madam|mrs|ms|miss|maiden|witch|nun|empress|matriarch)\b/i;
  const isWoman = (x) => { const g = String(x.gender || '').toLowerCase(); if (g) return /^f|woman|girl|female/.test(g) && !/^male/.test(g);
    const t = `${x.role || ''} ${x.look || ''} ${x.personality || ''} ${x.appearance || ''} ${x.image_tags || ''}`; return (FEMALE.test(t) || /\b\d?girls?\b|1girl/i.test(t)) && !(MALE.test(t) && !/1girl|woman|female/i.test(t)); };
  const LEADER = /\b(leader|master|queen|king|lord|lady|director|captain|priestess|high priest|general|boss|head|chief|commander|emperor|empress|grandmaster|matriarch|patriarch)\b/i;
  function banner(scope) {
    const [kind, id] = scope.split(':');
    if (kind === 'story') {
      const s = readJSON(path.join(SDIR, safe(id) + '.json')); if (!s) throw new Error('story not found');
      const units = (s.bible?.cast || []).filter(isWoman).map(c => ({ id: 'n:' + c.name, name: c.name, file: c.file || null, role: c.role || '', rarity: c.importance === 'main' ? 'SSR' : c.importance === 'supporting' ? 'SR' : 'R',
        portrait: c.portrait || cardAvatar(c.file), kit: c.kit || null, element: c.kit?.element || '', story: s.id, world: s.worldId }));
      return { scope, name: s.title, cover: s.assets?.cover || null, units, featured: units.filter(u => u.rarity === 'SSR').map(u => u.id), elements: s.bible?.elements || [] };
    }
    const w = readJSON(path.join(WDIR, safe(id) + '.json')); if (!w) throw new Error('world not found');
    const leaders = new Set((w.factions || []).map(f => String(f.leader || '').toLowerCase()).filter(Boolean));
    const units = (w.npcs || []).filter(n => n.name && !n.story && isWoman(n)).map(n => ({ id: 'n:' + n.name, name: n.name, file: n.file || null, role: n.role || '',
      rarity: leaders.has(n.name.toLowerCase()) ? 'SSR' : LEADER.test(n.role || '') ? 'SR' : 'R', portrait: cardAvatar(n.file), kit: n.kit || null, world: w.id, sketch: !n.file }));
    if (!units.some(u => u.rarity === 'SSR')) units.filter(u => u.rarity === 'SR').slice(0, 2).forEach(u => u.rarity = 'SSR');
    return { scope, name: w.name, cover: w.cover || null, units, featured: units.filter(u => u.rarity === 'SSR').map(u => u.id) };
  }

  function rollOne(b, w, forceSR) {
    const p = w.pity; p.since = (p.since || 0) + 1;
    const ssr = w.nextSSR || p.since >= HARD ? 1 : p.since > SOFT ? RATES.SSR + (p.since - SOFT) * 0.05 : RATES.SSR;
    const r = Math.random();
    let rar = r < ssr ? 'SSR' : (r < ssr + RATES.SR || forceSR) ? 'SR' : 'R';
    const has = (k) => b.units.some(u => u.rarity === k);
    if (!has(rar)) rar = rar === 'R' ? (['SR', 'SSR'].find(has)) : (['SSR', 'SR', 'R'].find(has));
    if (rar === 'SSR') { p.since = 0; w.nextSSR = false; }
    let list = b.units.filter(u => u.rarity === rar);
    if (rar === 'SSR' && b.featured.length > 1) {   // 50/50 between featured SSRs is pointless when all SSRs are featured; prefer ones you don't own yet
      const fresh = list.filter(u => !w.roster[u.id]); if (fresh.length && Math.random() < 0.6) list = fresh;
    }
    return list[Math.floor(Math.random() * list.length)];
  }
  function pull(scope, n) {
    const w = W(scope), b = banner(scope); if (!b.units.length) throw new Error('Nobody to summon here yet');
    const usePass = Math.min(w.inv.passes || 0, n), cost = COST * (n - usePass); if (w.jade < cost) throw new Error(`Not enough Stellar Jade (${w.jade} / ${cost})`);
    w.jade -= cost; w.inv.passes -= usePass; const res = [];
    for (let i = 0; i < n; i++) {
      const u = rollOne(b, w, n === 10 && i === n - 1 && !res.some(x => x.rarity !== 'R')); if (!u) continue;
      const own = w.roster[u.id], isNew = !own;
      if (own) { if ((own.eidolon || 0) < 6) own.eidolon = (own.eidolon || 0) + 1; else { const back = { SSR: 480, SR: 120, R: 30 }[u.rarity]; w.jade += back; } }
      else w.roster[u.id] = { id: u.id, name: u.name, file: u.file, rarity: u.rarity, eidolon: 0, lvl: 1, got: Date.now() };
      res.push({ ...u, isNew, eidolon: w.roster[u.id].eidolon });
    }
    w.log.push({ t: Date.now(), d: -cost, why: `${n}× warp` });
    if (w.team.length < 4) for (const x of res) if (x.isNew && !w.team.includes(x.id) && w.team.length < 4) w.team.push(x.id);
    persist(); log(`Warp ${n}× on ${b.name}: ${res.map(x => x.rarity + ' ' + x.name).join(', ')}`);
    return { results: res, jade: w.jade, pity: w.pity.since };
  }
  function earn(scope, { key, amount, reason, kind }) {
    const w = W(scope); key = String(key || '').slice(0, 160);
    if (key && w.earned[key]) return { jade: w.jade, dup: true };
    const d = Math.max(1, Math.min(CAP[kind] || CAP.misc, Math.round(+amount || 0)));
    w.jade += d; if (key) w.earned[key] = 1; w.log.push({ t: Date.now(), d, why: String(reason || kind || 'reward').slice(0, 80) });
    const items = LOOT[kind] || {}; for (const [k, v] of Object.entries(items)) w.inv[k] = (w.inv[k] || 0) + v; persist();
    return { jade: w.jade, got: d, items };
  }
  function view(scope) {
    const w = W(scope), b = banner(scope), all = new Map(b.units.map(u => [u.id, u]));
    const today = new Date().toISOString().slice(0, 10);
    return { scope, name: b.name, cover: b.cover, jade: w.jade, cost: COST, rates: { ...RATES, soft: SOFT, hard: HARD }, pity: w.pity.since, daily: w.daily !== today, team: w.team, elements: b.elements || [],
      featured: b.units.filter(u => b.featured.includes(u.id)).map(u => ({ id: u.id, name: u.name, portrait: u.portrait, role: u.role, element: u.element })),
      pool: b.units.map(u => ({ id: u.id, name: u.name, rarity: u.rarity, portrait: w.roster[u.id] ? u.portrait : null, owned: !!w.roster[u.id] })),
      inv: w.inv, maxLv: MAXLV,
      roster: Object.values(w.roster).map(r => { const u = all.get(r.id) || {}, lvl = r.lvl || 1; return { ...u, ...r, lvl, file: u.file || r.file, portrait: u.portrait || cardAvatar(r.file), stats: unitStats({ ...r, lvl }, u.kit), next: lvl < MAXLV ? lvCost(lvl) : null }; }),
      log: w.log.slice(-25).reverse() };
  }
  // every unlocked card, for the client's character list
  const unlockedFiles = () => { const out = []; for (const w of Object.values(DB.wallets)) for (const r of Object.values(w.roster)) if (r.file) out.push(r.file); return out; };

  async function handle(p, r, res, { json, readBody }) {
    const body = async () => JSON.parse((await readBody(r)) || '{}');
    const scopeOf = (b) => String(b.scope || '');
    try {
      if (p === '/api/jade' && r.method === 'GET') { const u = new URL(r.url, 'http://x'); json(res, 200, view(u.searchParams.get('scope') || '')); return true; }
      if (p === '/api/jade/unlocked' && r.method === 'GET') { json(res, 200, unlockedFiles()); return true; }
      if (p === '/api/jade/earn' && r.method === 'POST') { const b = await body(); json(res, 200, earn(scopeOf(b), b)); return true; }
      if (p === '/api/jade/daily' && r.method === 'POST') { const b = await body(), w = W(scopeOf(b)), today = new Date().toISOString().slice(0, 10);
        if (w.daily === today) { json(res, 200, { jade: w.jade, dup: true }); return true; }
        w.daily = today; w.jade += DAILY; w.inv.books += 3; w.inv.credits += 8000; w.log.push({ t: Date.now(), d: DAILY, why: 'Daily login' }); persist(); json(res, 200, { jade: w.jade, got: DAILY }); return true; }
      if (p === '/api/jade/warp' && r.method === 'POST') { const b = await body(); json(res, 200, pull(scopeOf(b), +b.n === 10 ? 10 : 1)); return true; }
      if (p === '/api/jade/levelup' && r.method === 'POST') {   // times: 1, 10 or 'max' (as many as you can afford)
        const b = await body(), w = W(scopeOf(b)), u = w.roster[b.id]; if (!u) throw new Error('Not in your roster');
        const want = b.times === 'max' ? MAXLV : Math.max(1, Math.min(MAXLV, +b.times || 1)); let n = 0; u.lvl ||= 1;
        while (n < want && u.lvl < MAXLV) { const c = lvCost(u.lvl); if (w.inv.books < c.books || w.inv.credits < c.credits) break; w.inv.books -= c.books; w.inv.credits -= c.credits; u.lvl++; n++; }
        if (!n) throw new Error(u.lvl >= MAXLV ? 'Already at max level' : 'Not enough EXP Books or Credits'); persist();
        json(res, 200, { lvl: u.lvl, up: n, inv: w.inv }); return true; }
      if (p === '/api/jade/team' && r.method === 'POST') { const b = await body(), w = W(scopeOf(b)); w.team = (b.ids || []).filter(id => w.roster[id]).slice(0, 4); persist(); json(res, 200, { team: w.team }); return true; }
      if (p === '/api/jade/link' && r.method === 'POST') {   // a world person got a real card after being pulled
        const b = await body(), w = W(scopeOf(b)), u = w.roster[b.id]; if (u) { u.file = safe(b.file); persist(); } json(res, 200, { ok: !!u }); return true; }
      if (p === '/api/jade/cheat' && r.method === 'POST') {
        const b = await body(), w = W(scopeOf(b)), bn = banner(scopeOf(b)), did = [];
        if (+b.jade) { w.jade += Math.round(+b.jade); w.log.push({ t: Date.now(), d: Math.round(+b.jade), why: '🛠 cheat' }); did.push(`${b.jade} jade`); }
        if (b.unlock) for (const u of bn.units.filter(u => b.unlock === 'all' || u.id === b.unlock)) if (!w.roster[u.id]) { w.roster[u.id] = { id: u.id, name: u.name, file: u.file, rarity: u.rarity, eidolon: 0, lvl: 1, got: Date.now() }; did.push('unlocked ' + u.name); }
        if (b.nextSSR) { w.nextSSR = true; did.push('next warp is SSR'); }
        if (b.resetPity) { w.pity = { since: 0, lost: false }; did.push('pity reset'); }
        if (b.maxEidolon) for (const r of Object.values(w.roster)) r.eidolon = 6;
        for (const k of ['credits', 'books', 'passes']) if (+b[k]) { w.inv[k] = (w.inv[k] || 0) + Math.round(+b[k]); did.push(`${b[k]} ${k}`); }
        if (b.maxLevel) for (const r of Object.values(w.roster)) r.lvl = MAXLV;
        persist(); log(`🛠 Cheat on ${bn.name}: ${did.join(', ') || 'nothing'}`); json(res, 200, { ok: true, did, jade: w.jade }); return true; }
      // what happened in a story playthrough, so pulled characters remember it in 1:1 chats
      if (p.startsWith('/api/storymem/')) {
        const f = path.join(MEM, safe(p.slice(14)) + '.json'), m = readJSON(f) || { recaps: [], choices: [], chars: {} };
        if (r.method === 'GET') { json(res, 200, m); return true; }
        if (r.method === 'POST') { const b = await body();
          if (b.recap && !m.recaps.some(x => x.ep === b.ep && x.play === b.play)) m.recaps.push({ ep: b.ep, play: b.play, text: String(b.recap).slice(0, 500), t: Date.now() });
          if (b.choice) m.choices.push({ ep: b.ep, text: String(b.choice).slice(0, 200) });
          for (const [name, note] of Object.entries(b.chars || {})) (m.chars[name] ||= []).push(String(note).slice(0, 240));
          m.recaps = m.recaps.slice(-40); m.choices = m.choices.slice(-40); for (const k of Object.keys(m.chars)) m.chars[k] = m.chars[k].slice(-20);
          fs.writeFileSync(f, JSON.stringify(m)); json(res, 200, { ok: true }); return true; }
      }
    } catch (e) { json(res, 400, { error: e.message }); return true; }
    return false;
  }
  return { handle };
};

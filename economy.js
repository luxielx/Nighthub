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
    if (!DB.wallets[scope]) { DB.wallets[scope] = { jade: START, pity: { since: 0, lost: false }, roster: {}, team: [], log: [{ t: Date.now(), d: START, why: 'Welcome gift' }], earned: {}, daily: '', nextSSR: false }; persist(); }
    const w = DB.wallets[scope]; const ks = Object.keys(w.earned); if (ks.length > 3000) for (const k of ks.slice(0, 1000)) delete w.earned[k]; w.log = w.log.slice(-120);
    return w;
  }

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
    const cost = COST * n; if (w.jade < cost) throw new Error(`Not enough Stellar Jade (${w.jade} / ${cost})`);
    w.jade -= cost; const res = [];
    for (let i = 0; i < n; i++) {
      const u = rollOne(b, w, n === 10 && i === n - 1 && !res.some(x => x.rarity !== 'R')); if (!u) continue;
      const own = w.roster[u.id], isNew = !own;
      if (own) { if ((own.eidolon || 0) < 6) own.eidolon = (own.eidolon || 0) + 1; else { const back = { SSR: 480, SR: 120, R: 30 }[u.rarity]; w.jade += back; } }
      else w.roster[u.id] = { id: u.id, name: u.name, file: u.file, rarity: u.rarity, eidolon: 0, got: Date.now() };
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
    w.jade += d; if (key) w.earned[key] = 1; w.log.push({ t: Date.now(), d, why: String(reason || kind || 'reward').slice(0, 80) }); persist();
    return { jade: w.jade, got: d };
  }
  function view(scope) {
    const w = W(scope), b = banner(scope), all = new Map(b.units.map(u => [u.id, u]));
    const today = new Date().toISOString().slice(0, 10);
    return { scope, name: b.name, cover: b.cover, jade: w.jade, cost: COST, rates: { ...RATES, soft: SOFT, hard: HARD }, pity: w.pity.since, daily: w.daily !== today, team: w.team, elements: b.elements || [],
      featured: b.units.filter(u => b.featured.includes(u.id)).map(u => ({ id: u.id, name: u.name, portrait: u.portrait, role: u.role, element: u.element })),
      pool: b.units.map(u => ({ id: u.id, name: u.name, rarity: u.rarity, portrait: w.roster[u.id] ? u.portrait : null, owned: !!w.roster[u.id] })),
      roster: Object.values(w.roster).map(r => ({ ...(all.get(r.id) || {}), ...r, file: all.get(r.id)?.file || r.file, portrait: all.get(r.id)?.portrait || cardAvatar(r.file) })),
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
        w.daily = today; w.jade += DAILY; w.log.push({ t: Date.now(), d: DAILY, why: 'Daily login' }); persist(); json(res, 200, { jade: w.jade, got: DAILY }); return true; }
      if (p === '/api/jade/warp' && r.method === 'POST') { const b = await body(); json(res, 200, pull(scopeOf(b), +b.n === 10 ? 10 : 1)); return true; }
      if (p === '/api/jade/team' && r.method === 'POST') { const b = await body(), w = W(scopeOf(b)); w.team = (b.ids || []).filter(id => w.roster[id]).slice(0, 4); persist(); json(res, 200, { team: w.team }); return true; }
      if (p === '/api/jade/link' && r.method === 'POST') {   // a world person got a real card after being pulled
        const b = await body(), w = W(scopeOf(b)), u = w.roster[b.id]; if (u) { u.file = safe(b.file); persist(); } json(res, 200, { ok: !!u }); return true; }
      if (p === '/api/jade/cheat' && r.method === 'POST') {
        const b = await body(), w = W(scopeOf(b)), bn = banner(scopeOf(b)), did = [];
        if (+b.jade) { w.jade += Math.round(+b.jade); w.log.push({ t: Date.now(), d: Math.round(+b.jade), why: '🛠 cheat' }); did.push(`${b.jade} jade`); }
        if (b.unlock) for (const u of bn.units.filter(u => b.unlock === 'all' || u.id === b.unlock)) if (!w.roster[u.id]) { w.roster[u.id] = { id: u.id, name: u.name, file: u.file, rarity: u.rarity, eidolon: 0, got: Date.now() }; did.push('unlocked ' + u.name); }
        if (b.nextSSR) { w.nextSSR = true; did.push('next warp is SSR'); }
        if (b.resetPity) { w.pity = { since: 0, lost: false }; did.push('pity reset'); }
        if (b.maxEidolon) for (const r of Object.values(w.roster)) r.eidolon = 6;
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

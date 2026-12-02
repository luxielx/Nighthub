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
    if (!/^(story|world|home):[\w-]+$/.test(scope)) throw new Error('bad wallet');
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

  // ----- ⚔ battles: Memento Mori-style PvE stages for each wallet -----
  const ELEMENTS_DEFAULT = [{ name: 'Flame', icon: '🔥' }, { name: 'Tide', icon: '🌊' }, { name: 'Gale', icon: '🍃' }, { name: 'Stone', icon: '⛰' }, { name: 'Radiance', icon: '✨' }, { name: 'Umbra', icon: '🌑' }];
  const STAGES = 30;
  const hash = (t) => { let h = 2166136261; for (const ch of String(t)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); return h >>> 0; };
  // world people have no combat kit yet: give them a simple one from their role (stable: same person, same kit)
  function autoKit(u, els) {
    const role = `${u.role || ''}`.toLowerCase(), h = hash(u.name);
    const cls = /heal|doctor|nurse|priest|cleric|medic|herbal|saint|maid|support|singer|idol|dancer/.test(role) ? 'support'
      : /guard|knight|soldier|captain|paladin|shield|warden|bouncer|enforcer/.test(role) ? 'guardian'
      : /mage|witch|sorcer|wizard|scholar|sage|shaman|alchem|mystic|oracle|spirit/.test(role) ? 'mage'
      : /archer|hunter|sniper|ranger|gunner|scout|assassin|spy|thief/.test(role) ? 'sniper' : ['striker', 'striker', 'mage', 'support', 'guardian', 'sniper'][h % 6];
    const el = els[h % els.length]?.name || 'Flame';
    const SK = { striker: [{ name: 'Rending Rush', kind: 'damage', cd: 3, power: 4 }, { name: 'Whirlwind', kind: 'aoe', cd: 4, power: 2 }],
      guardian: [{ name: 'Bulwark', kind: 'shield', cd: 3, power: 3 }, { name: 'Shield Bash', kind: 'debuff', cd: 3, power: 2 }],
      support: [{ name: 'Mending Light', kind: 'heal', cd: 3, power: 3 }, { name: 'Battle Hymn', kind: 'buff', cd: 4, power: 2 }],
      mage: [{ name: 'Arcane Storm', kind: 'aoe', cd: 3, power: 3 }, { name: 'Hex', kind: 'debuff', cd: 4, power: 2 }],
      sniper: [{ name: 'Piercing Shot', kind: 'damage', cd: 3, power: 5 }, { name: 'Mark Target', kind: 'debuff', cd: 4, power: 2 }] };
    return { element: el, class: cls, row: cls === 'guardian' || cls === 'striker' ? 'front' : 'back', spd: 3 + (h % 6), hp: 5, atk: 5, def: 5, skills: SK[cls], auto: true };
  }
  function battleData(scope) {
    const [kind, id] = scope.split(':');
    if (kind === 'story') {
      const st = readJSON(path.join(SDIR, safe(id) + '.json')) || {};
      const els = st.bible?.elements?.length ? st.bible.elements : ELEMENTS_DEFAULT;
      const foes = (st.bible?.foes || []).map(f => ({ name: f.name, boss: f.type === 'boss', kit: f.kit || null, art: st.assets?.foes?.[f.name] || null, tactic: f.tactic || '' }));
      return { els, foes, cover: st.assets?.cover || null, place: st.assets?.locations ? Object.values(st.assets.locations)[0] : null };
    }
    const w = readJSON(path.join(WDIR, safe(id) + '.json')) || {};
    const els = w.elements?.length ? w.elements : ELEMENTS_DEFAULT;
    let foes = (w.foes || []).map(f => ({ name: f.name, boss: !!f.boss, kit: f.kit || null, art: f.art || null }));
    if (!foes.length) {   // no bestiary yet: name foes after the world's regions and factions
      const places = [...(w.regions || []).map(r => r.name), ...(w.factions || []).map(f => f.name)].filter(Boolean);
      const KINDS = ['Stalker', 'Wraith', 'Raider', 'Sentinel', 'Hound', 'Cultist', 'Golem', 'Shade', 'Marauder', 'Wyrm'];
      const BOSS = ['Warlord', 'Tyrant', 'Matriarch', 'Colossus', 'Archon', 'Dread Queen'];
      const base = places.length ? places : ['Wild', 'Ruin', 'Border', 'Abyss'];
      foes = base.slice(0, 6).flatMap((pl, i) => [{ name: `${pl.split(/\s+/).slice(-1)[0]} ${KINDS[(hash(pl) + i) % KINDS.length]}` }, { name: `${pl.split(/\s+/).slice(-1)[0]} ${KINDS[(hash(pl) + i + 3) % KINDS.length]}` }])
        .concat(base.slice(0, 3).map(pl => ({ name: `${pl.split(/\s+/).slice(-1)[0]} ${BOSS[hash(pl) % BOSS.length]}`, boss: true })));
    }
    return { els, foes, cover: w.cover || null, place: null };
  }
  const stageLv = (n) => Math.max(1, Math.round(1 + (n - 1) * 2.75));
  function stagePlan(bd, n) {
    const regs = bd.foes.filter(f => !f.boss), bosses = bd.foes.filter(f => f.boss), boss = n % 5 === 0;
    const pick = (arr, k) => arr.length ? arr[k % arr.length] : null;
    const team = [];
    if (boss) { const b = pick(bosses, n / 5 - 1) || pick(regs, n); if (b) team.push({ ...b, boss: true }); }
    const count = boss ? 2 : Math.min(5, 2 + Math.floor((n + 1) / 4));
    for (let i = 0; i < count; i++) { const f = pick(regs, n * 3 + i) || pick(bosses, i); if (f) team.push({ ...f, boss: false }); }
    return { n, lvl: stageLv(n), boss, foes: team };
  }
  function foeUnit(f, lvl, els, i) {
    const kit = f.kit && f.kit.skills ? f.kit : autoKit({ name: f.name, role: f.tactic || '' }, els);
    const st = unitStats({ rarity: f.boss ? 'SSR' : 'R', lvl }, kit);
    if (f.boss) { st.hp *= 3; st.atk = Math.round(st.atk * 0.88); st.def = Math.round(st.def * 1.1); }
    else { st.hp = Math.round(st.hp * 0.9); st.atk = Math.round(st.atk * 0.82); }
    return { id: 'f' + i, name: f.name, boss: !!f.boss, art: f.art || null, kit, stats: st, lvl };
  }
  function battleView(scope) {
    const w = W(scope), bd = battleData(scope), v = view(scope);
    w.cleared ||= 0;
    const team = (v.team.length ? v.team : [...v.roster].sort((a, b) => (b.stats?.power || 0) - (a.stats?.power || 0)).slice(0, 4).map(u => u.id))
      .map(id => v.roster.find(u => u.id === id)).filter(Boolean);
    const allies = team.map(u => { const kit = u.kit?.skills ? u.kit : autoKit(u, bd.els); return { id: u.id, name: u.name, file: u.file || null, portrait: u.portrait, sprite: u.sprite || null, rarity: u.rarity, lvl: u.lvl, kit, stats: unitStats(u, kit) }; });
    const stages = Array.from({ length: STAGES }, (_, i) => { const p = stagePlan(bd, i + 1); return { n: p.n, lvl: p.lvl, boss: p.boss, names: p.foes.map(f => f.name),
      power: p.foes.reduce((a, f, k) => a + foeUnit(f, p.lvl, bd.els, k).stats.power, 0), cleared: i + 1 <= w.cleared }; });
    return { scope, name: v.name, elements: bd.els, cover: bd.cover, place: bd.place, cleared: w.cleared, allies, power: allies.reduce((a, u) => a + u.stats.power, 0), stages, auto: w.auto !== false, speed: w.speed || 1 };
  }
  function battleStart(scope, n) {
    const w = W(scope), bd = battleData(scope); n = Math.max(1, Math.min(STAGES, +n || 1));
    if (n > (w.cleared || 0) + 1) throw new Error('Clear the stage before it first');
    const p = stagePlan(bd, n); if (!p.foes.length) throw new Error('No enemies here yet');
    const bv = battleView(scope); if (!bv.allies.length) throw new Error('Nobody on your team yet: warp first');
    return { ...bv, stage: p, enemies: p.foes.map((f, i) => foeUnit(f, p.lvl, bd.els, i)), stages: undefined, buff: w.battleBuff || null };
  }
  // ----- a fight that breaks out inside a story: enemies from the scene, your team + you, no stage progress -----
  const BOSSY = /\b(boss|captain|leader|lord|lady|queen|king|chief|commander|master|warlord|alpha|elite|general)\b/i;
  const NUMW = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, several: 3, some: 2, pair: 2, couple: 2, few: 3, pack: 4, group: 4, horde: 5 };
  function storyFoes(bd, desc) {
    const parts = String(desc || 'an enemy').split(/,|;|\band\b|\bwith\b|\+/i).map(x => x.trim()).filter(Boolean).slice(0, 4), out = [];
    for (const p of parts) {
      const m = p.match(/^(\d+|a|an|one|two|three|four|five|several|some|pair of|couple of|few|pack of|group of|horde of)\s+/i);
      let n = m ? (+m[1] || NUMW[m[1].toLowerCase().split(' ')[0]] || 1) : 1; const name0 = (m ? p.slice(m[0].length) : p).replace(/^(the|of|their|his|her|its|a|an)\s+/i, '').trim().slice(0, 40) || 'Enemy';
      const head = (name0.toLowerCase().split(/\W+/).filter(Boolean).pop() || '').replace(/(es|s)$/, ''), known = head.length > 3 ? bd.foes.find(f => f.name.toLowerCase().split(/\W+/).some(w => w.replace(/(es|s)$/, '') === head)) : null;
      const boss = BOSSY.test(name0) || !!known?.boss; n = boss ? 1 : Math.min(n, 4);
      const nice = (t) => t.replace(/\b\w/g, c => c.toUpperCase()).replace(/s$/, n > 1 ? '' : 's');
      for (let i = 0; i < n && out.length < 5; i++) out.push({ ...(known || {}), name: n > 1 ? `${nice(known?.name || name0)} ${String.fromCharCode(65 + i)}` : (known?.name || nice(name0)), boss });
    }
    return out.length ? out : [{ name: 'Enemy' }];
  }
  function heroUnit(scope, els, lvl) {
    const [kind, id] = scope.split(':'); let p = {};
    if (kind === 'story') p = (readJSON(path.join(SDIR, safe(id) + '.json')) || {}).protagonist || {};
    const r = p.role || {}, kit = autoKit({ name: p.name || 'You', role: `${r.abilities || ''} ${r.concept || ''} ${r.name || ''}` }, els);
    return { id: 'hero', name: p.name || 'You', hero: true, portrait: null, rarity: 'SSR', lvl, kit, stats: unitStats({ rarity: 'SSR', lvl }, kit) };
  }
  function battleStory(scope, desc, ep) {
    const w = W(scope), bd = battleData(scope), bv = battleView(scope);
    const lv = bv.allies.length ? Math.round(bv.allies.reduce((a, u) => a + (u.lvl || 1), 0) / bv.allies.length) : Math.max(1, 1 + (+ep || 1) * 3);
    const allies = [heroUnit(scope, bd.els, Math.max(lv, 4 + (+ep || 1) * 3)), ...bv.allies].slice(0, 5);
    let foes = storyFoes(bd, desc); const boss = foes.some(f => f.boss);
    foes = [...foes.filter(f => f.boss), ...foes.filter(f => !f.boss).slice(0, Math.max(1, allies.length + (boss ? 0 : 1)))];   // a fair fight for the team you have
    const top = Math.max(...allies.map(u => u.lvl || 1)), flvl = Math.max(1, top - (allies.length < 3 ? 3 : 1) + (boss ? 1 : 0));
    return { ...bv, allies, stage: { n: 0, story: true, lvl: flvl, boss, desc: String(desc || '').slice(0, 120) }, enemies: foes.map((f, i) => foeUnit(f, flvl, bd.els, i)), stages: undefined, buff: w.battleBuff || null };
  }
  function battleStoryWin(scope, lvl, boss) {
    const w = W(scope), items = { credits: 500 + (+lvl || 1) * 50, books: boss ? 3 : 1 };
    for (const [k, v] of Object.entries(items)) w.inv[k] = (w.inv[k] || 0) + v;
    const drops = dropFor(scope, 'battle', { boss: !!boss }); delete w.battleBuff; persist();
    return { items, drops, jade: w.jade };
  }
  function battleWin(scope, n) {
    const w = W(scope); n = Math.max(1, Math.min(STAGES, +n || 1)); const first = n > (w.cleared || 0); const boss = n % 5 === 0;
    if (n > (w.cleared || 0) + 1) throw new Error('Stage locked');
    let r = { first };
    if (first) { w.cleared = n; r = { ...r, ...earn(scope, { kind: boss ? 'boss' : 'win', amount: boss ? 160 : 30 + n, key: 'stage:' + n, reason: `${boss ? 'Boss' : 'Stage'} ${n} cleared` }) }; }
    else { const items = { credits: 800 + n * 60, books: 1 + Math.floor(n / 10) }; for (const [k, v] of Object.entries(items)) w.inv[k] = (w.inv[k] || 0) + v; persist(); r.items = items; r.jade = w.jade; }
    r.drops = dropFor(scope, 'battle', { boss }); delete w.battleBuff; persist();
    return r;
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
        portrait: c.portrait || cardAvatar(c.file), sprite: c.sprite || null, body: c.body || null, kit: c.kit || null, element: c.kit?.element || '', story: s.id, world: s.worldId }));
      return { scope, name: s.title, cover: s.assets?.cover || null, units, featured: units.filter(u => u.rarity === 'SSR').map(u => u.id), elements: s.bible?.elements || [] };
    }
    const w = readJSON(path.join(WDIR, safe(id) + '.json')); if (!w) throw new Error('world not found');
    const leaders = new Set((w.factions || []).map(f => String(f.leader || '').toLowerCase()).filter(Boolean));
    const units = (w.npcs || []).filter(n => n.name && !n.story && isWoman(n)).map(n => ({ id: 'n:' + n.name, name: n.name, file: n.file || null, role: n.role || '',
      rarity: leaders.has(n.name.toLowerCase()) ? 'SSR' : LEADER.test(n.role || '') ? 'SR' : 'R', portrait: cardAvatar(n.file), kit: n.kit || null, world: w.id, sketch: !n.file }));
    if (!units.some(u => u.rarity === 'SSR')) units.filter(u => u.rarity === 'SR').slice(0, 2).forEach(u => u.rarity = 'SSR');
    return { scope, name: w.name, cover: w.cover || null, units, featured: units.filter(u => u.rarity === 'SSR').map(u => u.id) };
  }

  // ----- 🎒 items: gifts, consumables, tickets, boxes, mementos (per wallet) -----
  const ITEMS = {
    rose:      { name: 'Rose bouquet', kind: 'gift', cat: 'romantic', rar: 'R', price: 1200, icon: 'flower-2', desc: 'A dozen deep red roses.' },
    choco:     { name: 'Box of chocolates', kind: 'gift', cat: 'sweet', rar: 'R', price: 900, icon: 'candy', desc: 'Hand-made truffles in a velvet box.' },
    cake:      { name: 'Strawberry cake', kind: 'gift', cat: 'sweet', rar: 'R', price: 1000, icon: 'cake-slice', desc: 'Fresh cream, perfect berries.' },
    tea:       { name: 'Rare tea set', kind: 'gift', cat: 'elegant', rar: 'SR', price: 3500, icon: 'coffee', desc: 'Porcelain cups and a tin of first-flush leaves.' },
    perfume:   { name: 'Night bloom perfume', kind: 'gift', cat: 'luxury', rar: 'SR', price: 5000, icon: 'spray-can', desc: 'Jasmine and amber, made to be remembered.' },
    necklace:  { name: 'Silver moon necklace', kind: 'gift', cat: 'luxury', rar: 'SSR', price: 12000, icon: 'gem', desc: 'A crescent pendant that catches the light.' },
    plush:     { name: 'Fluffy plushie', kind: 'gift', cat: 'cute', rar: 'R', price: 800, icon: 'rabbit', desc: 'Soft, round and impossible to stay mad at.' },
    hairpin:   { name: 'Sakura hairpin', kind: 'gift', cat: 'cute', rar: 'SR', price: 2600, icon: 'flower', desc: 'Lacquered petals on a silver pin.' },
    wine:      { name: 'Vintage wine', kind: 'gift', cat: 'mature', rar: 'SR', price: 4200, icon: 'wine', desc: 'A dusty bottle from a very good year.' },
    poetry:    { name: 'Book of poetry', kind: 'gift', cat: 'intellectual', rar: 'R', price: 1100, icon: 'book-heart', desc: 'Dog-eared, with your note on the first page.' },
    tickets:   { name: 'Concert tickets', kind: 'gift', cat: 'fun', rar: 'SR', price: 3000, icon: 'ticket', desc: 'Two seats, front row.' },
    blade:     { name: 'Polished whetstone', kind: 'gift', cat: 'warrior', rar: 'R', price: 1300, icon: 'sword', desc: 'For someone who keeps her blade sharp.' },
    scarf:     { name: 'Silk scarf', kind: 'gift', cat: 'elegant', rar: 'R', price: 1500, icon: 'ribbon', desc: 'Light as breath, warm as a promise.' },
    tonic:     { name: 'Battle tonic', kind: 'use', rar: 'R', price: 2000, icon: 'flask-conical', desc: 'Next battle: your team deals +20% damage.', buff: { atk: 1.2 } },
    charm:     { name: 'Guard charm', kind: 'use', rar: 'R', price: 2000, icon: 'shield', desc: 'Next battle: everyone starts with a shield.', buff: { shield: 0.25 } },
    feather:   { name: 'Phoenix feather', kind: 'use', rar: 'SR', price: 6000, icon: 'feather', desc: 'Next battle: the first ally to fall gets back up.', buff: { revive: 1 } },
    film:      { name: 'Instant film', kind: 'ticket', rar: 'R', price: 1500, icon: 'camera', desc: 'Ask her for a photo in a 1:1 chat.' },
    date:      { name: 'Date invitation', kind: 'ticket', rar: 'SR', price: 4000, icon: 'heart-handshake', desc: 'Start a date scene with her in a 1:1 chat.' },
    outfit:    { name: 'Outfit voucher', kind: 'ticket', rar: 'SSR', price: 9000, icon: 'shirt', desc: 'Commission a new outfit picture of her.' },
    box:       { name: 'Mystery gift box', kind: 'box', rar: 'SR', price: 3000, icon: 'gift', desc: 'Three random gifts or goodies.' },
    pouch:     { name: 'Lucky pouch', kind: 'box', rar: 'R', price: 1500, icon: 'package', desc: 'Credits, books or a small surprise.' },
  };
  const GIFT_CATS = ['romantic', 'sweet', 'elegant', 'luxury', 'cute', 'mature', 'intellectual', 'fun', 'warrior'];
  const itemsOf = (w) => (w.items ||= {});
  const addItem = (w, id, n = 1) => { const it = itemsOf(w); it[id] = (it[id] || 0) + n; return id; };
  const RAR_W = { R: 6, SR: 3, SSR: 1 };
  function randomItem(kinds = ['gift', 'use', 'ticket'], seed = Math.random()) {
    const pool = Object.entries(ITEMS).filter(([, x]) => kinds.includes(x.kind)).flatMap(([id, x]) => Array(RAR_W[x.rar] || 1).fill(id));
    return pool[Math.floor(seed * pool.length) % pool.length];
  }
  // what she likes: stable per girl, nudged by words in her personality
  function tastes(name, text = '') {
    const t = String(text).toLowerCase(), score = Object.fromEntries(GIFT_CATS.map(c => [c, (hash(name + c) % 100) / 100]));
    const hint = { romantic: /romant|love|passion|tender/, sweet: /sweet|cheer|bubbl|playful/, elegant: /elegan|refined|noble|graceful|calm/, luxury: /rich|noble|proud|vain|glamour/, cute: /cute|shy|gentle|innocent|soft/,
      mature: /mature|bartender|wine|sultry|seductive|tired/, intellectual: /scholar|book|curious|smart|clever|librar|study/, fun: /music|idol|singer|energetic|adventur|wild/, warrior: /sword|warrior|fighter|guard|knight|soldier|hunter|blade/ };
    for (const [c, re] of Object.entries(hint)) if (re.test(t)) score[c] += 0.8;
    const order = GIFT_CATS.slice().sort((a, b) => score[b] - score[a]);
    return { loves: order.slice(0, 2), dislikes: [order[order.length - 1]] };
  }
  function shopToday(scope) {
    const day = new Date().toISOString().slice(0, 10), ids = Object.keys(ITEMS);
    const picks = []; for (let i = 0; picks.length < 6 && i < 40; i++) { const id = ids[hash(day + scope + i) % ids.length]; if (!picks.includes(id)) picks.push(id); }
    return picks.map((id, i) => ({ id, price: Math.round(ITEMS[id].price * (i === 0 ? 0.6 : 1)), deal: i === 0 }));
  }
  function invView(scope) {
    const w = W(scope), it = itemsOf(w);
    return { scope, credits: w.inv.credits || 0, books: w.inv.books || 0, passes: w.inv.passes || 0, buff: w.battleBuff || null,
      items: Object.entries(it).filter(([id, n]) => n > 0 && !id.startsWith('m:')).map(([id, n]) => ({ id, n, ...(ITEMS[id] || { name: id, kind: id.startsWith('m:') ? 'memento' : 'misc', rar: 'SR', icon: 'star', desc: (w.mementos || {})[id] || '' }) })),
      shop: shopToday(scope).map(x => ({ ...x, ...ITEMS[x.id], price: x.price })), catalog: ITEMS, keepsakes: (w.keepsakes || []).slice().reverse() };
  }
  function useItem(scope, id) {
    const w = W(scope), it = itemsOf(w), def = ITEMS[id]; if (!def || !(it[id] > 0)) throw new Error('You do not have that');
    if (def.kind === 'gift' || def.kind === 'ticket') throw new Error('Use this in a 1:1 chat with her');
    it[id]--; let got = [];
    if (def.kind === 'use') { w.battleBuff = { ...(w.battleBuff || {}), ...def.buff }; got.push(def.desc); }
    if (id === 'box') for (let i = 0; i < 3; i++) { const x = randomItem(['gift', 'use', 'ticket']); addItem(w, x); got.push(ITEMS[x].name); }
    if (id === 'pouch') { const r = Math.random(); if (r < 0.45) { w.inv.credits += 6000; got.push('6,000 credits'); } else if (r < 0.8) { w.inv.books += 4; got.push('4 EXP books'); } else { const x = randomItem(['gift']); addItem(w, x); got.push(ITEMS[x].name); } }
    persist(); return { ok: true, got, inv: invView(scope) };
  }
  function giveItem(scope, id, who, text) {
    const w = W(scope), it = itemsOf(w), def = ITEMS[id]; if (!def || !(it[id] > 0)) throw new Error('You do not have that');
    it[id]--; let r = { ok: true, item: def.name, kind: def.kind };
    if (def.kind === 'gift') {
      const t = tastes(who, text), base = { R: 4, SR: 7, SSR: 12 }[def.rar] || 4;
      const tier = t.loves.includes(def.cat) ? 'loves' : t.dislikes.includes(def.cat) ? 'dislikes' : 'likes';
      r = { ...r, tier, gain: tier === 'loves' ? base * 2 : tier === 'dislikes' ? -2 : base, loves: t.loves, dislikes: t.dislikes };
      (w.giftLog ||= {})[who] = { ...(w.giftLog[who] || {}), [def.cat]: tier };
    }
    persist(); return { ...r, inv: invView(scope) };
  }
  function buyItem(scope, id, qty = 1) {
    const w = W(scope), offer = shopToday(scope).find(x => x.id === id); if (!offer) throw new Error('Not in today\'s shop');
    qty = Math.max(1, Math.min(10, +qty || 1)); const cost = offer.price * qty;
    if ((w.inv.credits || 0) < cost) throw new Error(`Not enough credits (${w.inv.credits} / ${cost})`);
    w.inv.credits -= cost; addItem(w, id, qty); persist(); return { ok: true, inv: invView(scope) };
  }
  // drops: battles, episodes (+ a memento), daily login
  function dropFor(scope, kind, extra = {}) {
    const w = W(scope), got = [];
    if (kind === 'battle') { if (Math.random() < (extra.boss ? 1 : 0.45)) { const x = randomItem(extra.boss ? ['gift', 'use', 'ticket', 'box'] : ['gift', 'use']); addItem(w, x); got.push(x); } }
    if (kind === 'episode') { got.push(addItem(w, 'box')); got.push(addItem(w, randomItem(['gift']))); if (extra.memento) { const k = String(extra.key || ''); if (!(w.keepsakes || []).some(x => x.key === k)) { (w.keepsakes ||= []).push({ key: k, kind: 'memento', from: extra.from || 'Your story', name: extra.memento, desc: extra.note || 'A memory from your story.', icon: 'bookmark', t: Date.now() }); got.push(extra.memento); } } }
    if (kind === 'daily') got.push(addItem(w, Math.random() < 0.3 ? 'box' : 'pouch'));
    return got.map(id => ITEMS[id]?.name || (w.mementos || {})[id]?.split(':')[0] || id);
  }

  // ----- banners: Standard + one per story chapter (or world faction); the newest unlocked one is Featured -----
  function bannersFor(scope) {
    const b = banner(scope), w = W(scope), [kind, id] = scope.split(':'), out = [];
    const ids = (arr) => arr.map(u => u.id);
    if (kind === 'story') {
      const s = readJSON(path.join(SDIR, safe(id) + '.json')) || {}, eps = s.bible?.episodes || [], cast = s.bible?.cast || [];
      const intro = (u) => { const c = cast.find(x => 'n:' + x.name === u.id); const e = (c?.episodes || []).map(Number).filter(n => n > 0); return e.length ? Math.min(...e) : (u.rarity === 'SSR' ? 1 : 2); };
      let reached = 1; for (let n = 2; n <= eps.length; n++) if (w.earned['ep:' + (n - 1)] || Object.keys(w.earned).some(k => k.startsWith(`b:${n}:`))) reached = n;
      if (w.allBanners) reached = eps.length || 1;
      const met = b.units.filter(u => intro(u) <= reached);
      out.push({ id: 'std', kind: 'standard', name: 'Standard warp', desc: 'Everyone you have met in the story so far. No rate-up.', unlocked: true, pool: ids(met), featured: [], cover: s.assets?.cover || null });
      for (let n = 1; n <= Math.max(1, eps.length); n++) {
        const fresh = b.units.filter(u => intro(u) === n); if (!fresh.length) continue;
        const pool = b.units.filter(u => intro(u) <= n);
        out.push({ id: 'ch' + n, kind: 'chapter', ep: n, name: `Chapter ${n}${eps[n - 1]?.title ? ': ' + eps[n - 1].title : ''}`, desc: `Rate-up for who you meet in episode ${n}.`,
          unlocked: n <= reached, lock: n > reached ? `Finish episode ${n - 1} to unlock` : '', pool: ids(pool), featured: n <= reached ? ids(fresh) : [], cover: s.assets?.cards?.[n] || s.assets?.cover || null });
      }
    } else {
      const wd = readJSON(path.join(WDIR, safe(id) + '.json')) || {};
      out.push({ id: 'std', kind: 'standard', name: 'Standard warp', desc: 'Everyone in this world. No rate-up.', unlocked: true, pool: ids(b.units), featured: [], cover: wd.cover || null });
      for (const f of wd.factions || []) {
        const mem = b.units.filter(u => { const n = (wd.npcs || []).find(x => 'n:' + x.name === u.id); return n && (n.faction === f.name || String(f.leader || '').toLowerCase() === u.name.toLowerCase()); });
        if (mem.length) out.push({ id: 'f:' + f.name, kind: 'faction', name: f.name, desc: (f.desc || '').slice(0, 120), unlocked: true, pool: ids(b.units), featured: ids(mem), cover: null });
      }
    }
    const live = out.filter(x => x.unlocked && x.kind !== 'standard'), feat = live[live.length - 1];
    out.forEach(x => { x.isFeatured = x === feat; x.past = x.unlocked && x.kind !== 'standard' && x !== feat; x.guaranteed = !!w.guar?.[x.id]; });
    return out;
  }
  // 3★ pulls are always goodies (like HSR's 3★ light cones); 4★ pulls are a 4★ girl or a 4★ goodie; 5★ are girls only
  const FILL = {
    R: [{ w: 5, kind: 'credits', n: 2500, name: 'Credits', icon: 'coins' }, { w: 4, kind: 'books', n: 1, name: 'Training book', icon: 'book-open' }, { w: 2, kind: 'item', rar: 'R' }],
    SR: [{ w: 3, kind: 'credits', n: 12000, name: 'Credit pouch', icon: 'coins' }, { w: 3, kind: 'books', n: 4, name: 'Training books', icon: 'book-open' }, { w: 1, kind: 'passes', n: 1, name: 'Warp pass', icon: 'ticket' }, { w: 3, kind: 'item', rar: 'SR' }],
  };
  function fillReward(rar) {
    const L = FILL[rar] || FILL.R, tot = L.reduce((a, x) => a + x.w, 0); let r = Math.random() * tot, f = L[0];
    for (const x of L) { if ((r -= x.w) < 0) { f = x; break; } }
    if (f.kind === 'item') { const ids = Object.entries(ITEMS).filter(([, x]) => x.rar === f.rar && x.kind !== 'box').map(([id]) => id); const id = ids[Math.floor(Math.random() * ids.length)];
      return { item: true, id: 'i:' + id, itemId: id, kind: 'item', n: 1, rarity: rar, name: ITEMS[id].name, icon: ITEMS[id].icon }; }
    return { item: true, id: 'i:' + f.kind, kind: f.kind, n: f.n, rarity: rar, name: f.n > 1 && f.kind !== 'credits' ? `${f.n}× ${f.name}` : f.kind === 'credits' ? `${f.n.toLocaleString()} ${f.name}` : f.name, icon: f.icon };
  }
  function rollOne(b, w, forceSR, bn = null) {
    const p = w.pity; p.since = (p.since || 0) + 1;
    const ssr = w.nextSSR || p.since >= HARD ? 1 : p.since > SOFT ? RATES.SSR + (p.since - SOFT) * 0.05 : RATES.SSR;
    const r = Math.random();
    let rar = r < ssr ? 'SSR' : (r < ssr + RATES.SR || forceSR) ? 'SR' : 'R';
    const has = (k) => b.units.some(u => u.rarity === k);
    if (rar === 'SSR' && !has('SSR')) rar = 'SR';
    if (rar === 'SSR') { p.since = 0; w.nextSSR = false; }
    if (rar === 'R') return fillReward('R');
    if (rar === 'SR' && (!has('SR') || Math.random() < 0.5)) return fillReward('SR');   // a 4★ is a girl half the time, a 4★ goodie otherwise
    let list = b.units.filter(u => u.rarity === rar);
    const feat = bn ? list.filter(u => bn.featured.includes(u.id)) : [];
    if (feat.length) {   // rate-up: featured wins 50%; losing a 5★ 50/50 guarantees the next 5★ on this banner
      w.guar ||= {};
      if (rar === 'SSR') { if (w.guar[bn.id] || Math.random() < 0.5) { list = feat; w.guar[bn.id] = false; } else { const off = list.filter(u => !bn.featured.includes(u.id)); if (off.length) { list = off; w.guar[bn.id] = true; } else list = feat; } }
      else if (Math.random() < 0.5) list = feat;
      return list[Math.floor(Math.random() * list.length)];
    }
    if (rar === 'SSR' && b.featured.length > 1) {   // 50/50 between featured SSRs is pointless when all SSRs are featured; prefer ones you don't own yet
      const fresh = list.filter(u => !w.roster[u.id]); if (fresh.length && Math.random() < 0.6) list = fresh;
    }
    return list[Math.floor(Math.random() * list.length)];
  }
  function pull(scope, n, bannerId) {
    const w = W(scope), b0 = banner(scope), bl = bannersFor(scope), bn = bl.find(x => x.id === bannerId) || bl.find(x => x.isFeatured) || bl[0];
    if (bn && !bn.unlocked) throw new Error(bn.lock || 'This banner is locked');
    const b = { ...b0, units: bn ? b0.units.filter(u => bn.pool.includes(u.id)) : b0.units };
    if (!b.units.length) throw new Error('Nobody to summon here yet');
    const usePass = Math.min(w.inv.passes || 0, n), cost = COST * (n - usePass); if (w.jade < cost) throw new Error(`Not enough Stellar Jade (${w.jade} / ${cost})`);
    w.jade -= cost; w.inv.passes -= usePass; const res = [];
    for (let i = 0; i < n; i++) {
      const u = rollOne(b, w, n === 10 && i === n - 1 && !res.some(x => x.rarity !== 'R'), bn); if (!u) continue;
      if (u.item) {   // goodies go straight to the bag
        if (u.kind === 'item') addItem(w, u.itemId, u.n); else w.inv[u.kind] = (w.inv[u.kind] || 0) + u.n;
        res.push(u); continue;
      }
      const own = w.roster[u.id], isNew = !own;
      if (own) { if ((own.eidolon || 0) < 6) own.eidolon = (own.eidolon || 0) + 1; else { const back = { SSR: 480, SR: 120, R: 30 }[u.rarity]; w.jade += back; } }
      else w.roster[u.id] = { id: u.id, name: u.name, file: u.file, rarity: u.rarity, eidolon: 0, lvl: 1, got: Date.now() };
      res.push({ ...u, isNew, eidolon: w.roster[u.id].eidolon });
    }
    w.log.push({ t: Date.now(), d: -cost, why: `${n}× warp` });
    if (w.team.length < 4) for (const x of res) if (x.isNew && !x.item && !w.team.includes(x.id) && w.team.length < 4) w.team.push(x.id);
    persist(); log(`Warp ${n}× on ${b.name}${bn ? ' / ' + bn.name : ''}: ${res.map(x => x.rarity + ' ' + x.name).join(', ')}`);   // goodies included
    return { results: res, jade: w.jade, pity: w.pity.since };
  }
  function earn(scope, { key, amount, reason, kind }) {
    const w = W(scope); key = String(key || '').slice(0, 160);
    if (key && w.earned[key]) return { jade: w.jade, dup: true };
    const d = Math.max(1, Math.min(CAP[kind] || CAP.misc, Math.round(+amount || 0)));
    w.jade += d; if (key) w.earned[key] = 1; w.log.push({ t: Date.now(), d, why: String(reason || kind || 'reward').slice(0, 80) });
    const items = LOOT[kind] || {}; for (const [k, v] of Object.entries(items)) w.inv[k] = (w.inv[k] || 0) + v;
    const drops = kind === 'episode' ? dropFor(scope, 'episode', { key, memento: reason, from: (() => { try { return banner(scope).name; } catch (e) { return ''; } })() }) : kind === 'quest' && Math.random() < 0.5 ? dropFor(scope, 'battle', {}) : [];
    persist();
    return { jade: w.jade, got: d, items, drops };
  }
  function view(scope) {
    const w = W(scope), b = banner(scope), all = new Map(b.units.map(u => [u.id, u]));
    const today = new Date().toISOString().slice(0, 10);
    return { scope, name: b.name, cover: b.cover, jade: w.jade, cost: COST, rates: { ...RATES, soft: SOFT, hard: HARD }, pity: w.pity.since, daily: w.daily !== today, team: w.team, elements: b.elements || [],
      featured: b.units.filter(u => b.featured.includes(u.id)).map(u => ({ id: u.id, name: u.name, portrait: u.portrait, role: u.role, element: u.element })),
      pool: b.units.map(u => ({ id: u.id, name: u.name, rarity: u.rarity, portrait: w.roster[u.id] ? u.portrait : null, owned: !!w.roster[u.id] })),
      inv: w.inv, maxLv: MAXLV, banners: (() => { try { return bannersFor(scope).map(x => ({ ...x, featuredUnits: x.featured.map(id => b.units.find(u => u.id === id)).filter(Boolean).map(u => ({ id: u.id, name: u.name, rarity: u.rarity, portrait: u.portrait, body: u.body || null, element: u.element })) })); } catch (e) { return []; } })(),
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
      if (p === '/api/inv' && r.method === 'GET') { const u = new URL(r.url, 'http://x'); json(res, 200, invView(u.searchParams.get('scope') || 'home:main')); return true; }
      if (p === '/api/inv/use' && r.method === 'POST') { const b = await body(); json(res, 200, useItem(scopeOf(b) || 'home:main', b.id)); return true; }
      if (p === '/api/inv/give' && r.method === 'POST') { const b = await body(); json(res, 200, giveItem(scopeOf(b) || 'home:main', b.id, String(b.who || ''), String(b.text || '').slice(0, 2000))); return true; }
      if (p === '/api/inv/keepsake' && r.method === 'POST') { const b = await body(), w = W(scopeOf(b) || 'home:main');
        const k = { key: String(b.key || Date.now()), kind: ['gift', 'date', 'memento', 'letter'].includes(b.kind) ? b.kind : 'gift', from: String(b.from || '').slice(0, 60), file: String(b.file || '').slice(0, 120), name: String(b.name || 'A keepsake').slice(0, 80), desc: String(b.desc || '').slice(0, 600), icon: /^[a-z0-9-]{1,30}$/.test(b.icon || '') ? b.icon : 'heart', spicy: !!b.spicy, t: Date.now() };
        if (!(w.keepsakes ||= []).some(x => x.key === k.key)) { w.keepsakes.push(k); persist(); }
        json(res, 200, { ok: true, keepsake: k }); return true; }
      if (p === '/api/inv/tastes' && r.method === 'POST') { const b = await body(); json(res, 200, tastes(String(b.who || ''), String(b.text || ''))); return true; }
      if (p === '/api/inv/buy' && r.method === 'POST') { const b = await body(); json(res, 200, buyItem(scopeOf(b) || 'home:main', b.id, b.qty)); return true; }
      if (p === '/api/battle' && r.method === 'GET') { const u = new URL(r.url, 'http://x'); json(res, 200, battleView(u.searchParams.get('scope') || '')); return true; }
      if (p === '/api/battle/story' && r.method === 'POST') { const b = await body(); json(res, 200, battleStory(scopeOf(b), b.desc, b.ep)); return true; }
      if (p === '/api/battle/storywin' && r.method === 'POST') { const b = await body(); json(res, 200, battleStoryWin(scopeOf(b), b.lvl, b.boss)); return true; }
      if (p === '/api/battle/start' && r.method === 'POST') { const b = await body(); json(res, 200, battleStart(scopeOf(b), b.n)); return true; }
      if (p === '/api/battle/win' && r.method === 'POST') { const b = await body(); json(res, 200, battleWin(scopeOf(b), b.n)); return true; }
      if (p === '/api/battle/prefs' && r.method === 'POST') { const b = await body(), w = W(scopeOf(b)); if ('auto' in b) w.auto = !!b.auto; if (b.speed) w.speed = Math.max(1, Math.min(4, +b.speed)); persist(); json(res, 200, { ok: true }); return true; }
      if (p === '/api/jade/unlocked' && r.method === 'GET') { json(res, 200, unlockedFiles()); return true; }
      if (p === '/api/jade' && r.method === 'DELETE') { const u = new URL(r.url, 'http://x'), sc = u.searchParams.get('scope') || ''; if (/^(story|world):/.test(sc)) dropScope(sc); json(res, 200, { ok: true }); return true; }
      if (p === '/api/jade/bonds' && r.method === 'GET') {   // copies of each girl you own (highest eidolon over every banner scope): bond perks read this
        const out = {}; for (const w of Object.values(DB.wallets)) for (const u of Object.values(w.roster || {})) if (u.file) out[u.file] = { e: Math.max(out[u.file]?.e ?? 0, u.eidolon || 0), owned: true };
        json(res, 200, out); return true; }
      if (p === '/api/jade/earn' && r.method === 'POST') { const b = await body(); json(res, 200, earn(scopeOf(b), b)); return true; }
      if (p === '/api/jade/daily' && r.method === 'POST') { const b = await body(), w = W(scopeOf(b)), today = new Date().toISOString().slice(0, 10);
        if (w.daily === today) { json(res, 200, { jade: w.jade, dup: true }); return true; }
        w.daily = today; w.jade += DAILY; w.inv.books += 3; w.inv.credits += 8000; w.log.push({ t: Date.now(), d: DAILY, why: 'Daily login' }); const drops = dropFor(scopeOf(b), 'daily'); persist(); json(res, 200, { jade: w.jade, got: DAILY, drops }); return true; }
      if (p === '/api/jade/warp' && r.method === 'POST') { const b = await body(); json(res, 200, pull(scopeOf(b), +b.n === 10 ? 10 : 1, b.banner)); return true; }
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
        if (b.allBanners != null) { w.allBanners = !!b.allBanners; did.push(b.allBanners ? 'all banners unlocked' : 'banners follow story progress'); }
        if (b.stage != null) { w.cleared = Math.max(0, Math.min(STAGES, +b.stage || 0)); did.push(`battle stages cleared up to ${w.cleared}`); }
        if (+b.setLevel) for (const r of Object.values(w.roster)) r.lvl = Math.max(1, Math.min(MAXLV, +b.setLevel));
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
  const dropScope = (scope) => { if (DB.wallets[scope]) { delete DB.wallets[scope]; persist(); log(`Economy: removed ${scope}`); } };
  return { handle, dropScope };
};

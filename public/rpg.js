// NIGHTDECK text RPG. The engine owns every number (dice, HP, loot, XP, quests); the AI only narrates.
// Token savers: one-line state in the prompt, combat rounds resolved locally, short narration caps, no extra judge calls.

const isAdventure = () => isAdventureCard(cur);
const CLASSES = {
  warrior: { name: 'Warrior', st: { STR: 15, DEX: 11, INT: 8, CHA: 10 }, hp: 26, atk: 'STR', skill: 'Power Strike', gear: [{ n: 'Longsword', t: 'weapon', v: 3 }, { n: 'Chainmail', t: 'armor', v: 2 }] },
  rogue: { name: 'Rogue', st: { STR: 10, DEX: 15, INT: 11, CHA: 12 }, hp: 20, atk: 'DEX', skill: 'Sneak Attack', gear: [{ n: 'Twin Daggers', t: 'weapon', v: 2 }, { n: 'Leather Armor', t: 'armor', v: 1 }] },
  mage: { name: 'Mage', st: { STR: 8, DEX: 11, INT: 15, CHA: 12 }, hp: 16, atk: 'INT', skill: 'Firebolt', gear: [{ n: 'Oak Staff', t: 'weapon', v: 1 }, { n: 'Silk Robe', t: 'armor', v: 0 }] },
  bard: { name: 'Bard', st: { STR: 9, DEX: 12, INT: 11, CHA: 15 }, hp: 18, atk: 'DEX', skill: 'Charm', gear: [{ n: 'Rapier', t: 'weapon', v: 2 }, { n: 'Fine Coat', t: 'armor', v: 1 }] },
};
const SETTINGS = {
  fantasy: 'A dark-fantasy kingdom of walled cities, haunted forests and old ruins; monsters roam the roads and guilds pay for adventurers.',
  cyber: 'Neo-Tokyo, 2089: neon megacity, corporate wars, street gangs, cyber-implants and rogue AIs.',
  isekai: 'An isekai world of magic academies, dungeons that rise overnight and a guild ranking system; the player was summoned here.',
  pirate: 'The Shattered Seas: island ports, pirate crews, sea monsters and a legendary treasure map.',
  horror: 'A small foggy town in 1920s New England where something ancient stirs beneath the old church.',
};
const RPG_DIFF = {
  story: { name: 'Story', dc: -2, foe: 0.8, loot: 1.3, desc: 'Forgiving: the world is fair but kind, failures are mild.' },
  normal: { name: 'Normal', dc: 0, foe: 1, loot: 1, desc: 'A real world: people have their own agendas, bad ideas fail.' },
  hard: { name: 'Hard', dc: 2, foe: 1.25, loot: 0.7, desc: 'Suspicious people, real costs, enemies hit hard, loot is scarce.' },
  brutal: { name: 'Brutal', dc: 4, foe: 1.5, loot: 0.5, desc: 'Hostile world. Every mistake has consequences. Death is close.' },
};
const DIFF_RULES = {
  story: 'Be fair but generous; let clever ideas work.',
  normal: 'People are neither for nor against the player by default; trust must be earned.',
  hard: 'People are wary of strangers, prices are high, favors cost something, and enemies fight smart (flank, retreat, call for help).',
  brutal: 'The world is harsh and indifferent: most people distrust or exploit the player, betrayal happens, injuries linger, and fights can be lost.',
};
const d = (n) => 1 + Math.floor(Math.random() * n);
const mod = (v) => Math.floor((v - 10) / 2);
const sgn = (n) => (n >= 0 ? '+' : '') + n;

function newHero(cls) {
  const c = CLASSES[cls] || CLASSES.warrior;
  return { cls, lvl: 1, xp: 0, hp: c.hp, maxHp: c.hp, gold: 15, pts: 0, st: { ...c.st },
    inv: [{ ...c.gear[0] }, { ...c.gear[1] }, { n: 'Healing Potion', t: 'potion', v: 8, q: 2 }], eq: { w: c.gear[0].n, a: c.gear[1].n }, quests: [], enemy: null, defending: false, log: [] };
}
const R = () => {
  if (!chatState.rpg) { const g = cur.data.extensions.nightdeck.rpg; chatState.rpg = newHero(g.cls); chatState.rpg.party = (g.companions || []).map(x => chars.find(c => c.file === x)?.name || x); chatState.rpg.diff = g.diff || 'normal'; }
  chatState.rpg.party ||= []; chatState.rpg.rep ||= {}; chatState.rpg.diff ||= 'normal'; return chatState.rpg;
};
const item = (name) => R().inv.find(i => i.n.toLowerCase() === String(name).toLowerCase());
const weapon = () => item(R().eq.w), armor = () => item(R().eq.a);
const AC = () => 10 + mod(R().st.DEX) + (armor()?.v || 0) + (R().defending ? 3 : 0);
const xpNeed = () => R().lvl * 100;
const DF = () => RPG_DIFF[R().diff] || RPG_DIFF.normal;
const repWord = (v) => v <= -50 ? 'hates you' : v <= -20 ? 'hostile' : v < -5 ? 'wary' : v <= 5 ? 'neutral' : v < 20 ? 'friendly' : v < 50 ? 'trusts you' : 'loyal';

// ---------- compact state line for the prompt ----------
function rpgStateLine() {
  const h = R(), c = CLASSES[h.cls];
  const bag = h.inv.filter(i => i.n !== h.eq.w && i.n !== h.eq.a).map(i => i.n + (i.q > 1 ? ' x' + i.q : '')).join(', ') || 'empty';
  const q = h.quests.filter(x => x.s === 'active').map(x => x.t).join('; ') || 'none';
  const e = h.enemy ? `${h.enemy.n} ${h.enemy.hp}/${h.enemy.max} HP` : 'none';
  const reps = Object.entries(h.rep || {}).filter(([, v]) => Math.abs(v) >= 5).slice(-10).map(([k, v]) => `${k} ${v > 0 ? '+' : ''}${v} (${repWord(v)})`).join(', ');
  const loc = typeof hereRegion === 'function' ? hereRegion() : null;
  return (reps ? `[Attitudes toward ${S.user}] ${reps}\n` : '') + (loc ? `[Location] ${loc.name} (${loc.kind}, danger ${['safe', 'low', 'medium', 'high', 'deadly'][loc.danger || 0]}${loc.faction ? ', controlled by ' + loc.faction : ''}): ${(loc.desc || '').slice(0, 160)}\n` : '') + `[Game state] ${S.user}: Lv${h.lvl} ${c.name} HP ${h.hp}/${h.maxHp} XP ${h.xp}/${xpNeed()} ${(typeof curWorld === 'function' && curWorld()?.rules?.currency) || 'Gold'} ${h.gold} | STR${h.st.STR} DEX${h.st.DEX} INT${h.st.INT} CHA${h.st.CHA} | ` +
    `Weapon ${h.eq.w || '-'}${weapon() ? '(+' + weapon().v + ')' : ''} Armor ${h.eq.a || '-'}${armor() ? '(+' + armor().v + ')' : ''} | Bag: ${bag} | Quests: ${q} | Enemy: ${e}`;
}
function rpgSystemPrompt() {
  const g = cur.data.extensions.nightdeck.rpg, st = ensureState();
  const comps = typeof partyMembers === 'function' ? partyMembers() : [];
  return [
    `You are the Game Master of a gritty, fun text RPG. Setting: ${g.setting}`,
    typeof worldBlock === 'function' ? worldBlock() : '',
    comps.length ? `Party companions (adults, play them in character with their own opinions and banter, they can disagree with ${S.user}):\n` + comps.map(m => `- ${m.name}: ${m.card ? (m.card.data.personality || m.card.data.description || '') : [m.sketch?.role, m.sketch?.personality, m.sketch?.look].filter(Boolean).join(', ')}`.replace(/\s+/g, ' ').slice(0, 240)).join('\n') : '',
    `Introduce new people with a NAME when it fits; reuse known people instead of inventing duplicates.`,
    `Write every line of dialogue spoken by a named character on its OWN line, exactly like: Lyra: "Stay behind me." *draws her dagger*. Narration goes in separate lines without a name.`,
    `Write 1-3 short paragraphs, second person, present tense. End on a situation that invites ${S.user}'s next move. Never decide ${S.user}'s actions or words.`,
    `THE WORLD DOES NOT REVOLVE AROUND ${S.user.toUpperCase()}. Everyone has their own goals, fears and loyalties. People refuse, lie, haggle, demand payment or proof, take offense, hold grudges and act behind his back. Factions pursue their plans whether or not he helps. ` +
    `What ${S.user} writes is only an ATTEMPT: if he declares a result ("I convince her", "I kill him in one blow", "I find the key"), never just grant it; show resistance, consequences or ask for a check. Bad, rude or reckless choices fail or backfire. ` +
    `Companions are people, not followers: they argue, refuse orders that clash with their values, and may leave if mistreated. Difficulty ${DF().name}: ${DIFF_RULES[R().diff] || DIFF_RULES.normal}`,
    `The game engine owns all numbers: never invent stats, HP or dice results. Change the game only with tags on the LAST line (no other text after them):`,
    `[[enemy:Name|HP|ATK|DEF]] start a fight (normal foe HP 8-20, ATK 2-5, DEF 10-14; scale with level) · [[loot:Item|weapon/armor/potion/item|value]] · [[gold:+N]] · [[xp:+N]] · [[hp:-N]] (traps, max 8) · [[quest:Title]] · [[done:Title]] · [[check:STAT|DC]] when ${S.user} attempts something risky (DC 10 easy, 13 medium, 16 hard): stop right before the outcome and let the engine roll.`,
    `Be fair and stingy: loot and gold are rare, quests have clear goals, danger is real. During combat only narrate the round result you are given.`,
    `ALWAYS add the matching tag when something happens: a job is accepted → [[quest:…]]; an item is found or bought → [[loot:…]] (+ [[gold:-N]] if paid); a hostile creature attacks → [[enemy:…]]; a risky attempt → [[check:…]]. Example last line: [[quest:Clear the old ruin]] [[loot:Ruin map|item|0]]`,
    rpgStateLine(),
    st.memory?.summary ? `[Story so far] ${st.memory.summary}` : '',
    st.memory?.facts?.length ? `[Facts] ${st.memory.facts.join(' · ')}` : '',
    st.director?.text ? `[Director's note, follow subtly] ${st.director.text}` : '',
  ].filter(Boolean).join('\n');
}

// ---------- tags from the narrator ----------
const TAG = /\[\[(\w+):([^\]]*)\]\]/g;
function rpgApplyTags(text) {
  const h = R(), notes = []; let check = null;
  for (const [, k, raw] of text.matchAll(TAG)) {
    const a = raw.split('|').map(s => s.trim()), num = (x, lo, hi) => Math.max(lo, Math.min(hi, parseInt(x, 10) || 0));
    if (k === 'enemy' && !h.enemy && a[0]) { const L = h.lvl; h.enemy = { n: a[0].slice(0, 40), hp: Math.round(num(a[1], 4, 10 + L * 8) * DF().foe), atk: Math.round(num(a[2], 1, 4 + L) * Math.sqrt(DF().foe)), def: num(a[3], 8, 13 + L) + Math.round(DF().dc / 2) }; h.enemy.max = h.enemy.hp; notes.push(`⚔ ${h.enemy.n} attacks!`); }
    else if (k === 'loot' && a[0]) { const t = ['weapon', 'armor', 'potion', 'item'].includes(a[1]) ? a[1] : 'item'; const v = num(a[2], 0, t === 'potion' ? 20 : 2 + h.lvl); const ex = item(a[0]);
      if (ex) ex.q = (ex.q || 1) + 1; else h.inv.push({ n: a[0].slice(0, 40), t, v, q: 1 }); notes.push(`🎒 +${a[0]}`); }
    else if (k === 'gold') { let g = num(a[0], -999, 30 * h.lvl); if (g > 0) g = Math.max(1, Math.round(g * DF().loot)); h.gold = Math.max(0, h.gold + g); if (g) notes.push(`🪙 ${sgn(g)} gold`); }
    else if (k === 'xp') { const x = num(a[0], 0, 40 * h.lvl); gainXp(x, notes); }
    else if (k === 'hp') { const v = num(a[0], -8, 20); h.hp = Math.max(0, Math.min(h.maxHp, h.hp + v)); if (v) notes.push(`❤ ${sgn(v)} HP`); if (h.hp === 0) knockedOut(notes); }
    else if (k === 'quest' && a[0] && !h.quests.some(q => q.t.toLowerCase() === a[0].toLowerCase())) { h.quests.push({ t: a[0].slice(0, 80), s: 'active' }); notes.push(`📜 New quest: ${a[0]}`); }
    else if (k === 'done') { const q = h.quests.find(q => q.s === 'active' && q.t.toLowerCase().includes(a[0].toLowerCase().slice(0, 20))); if (q) { q.s = 'done'; notes.push(`✅ Quest complete: ${q.t}`); gainXp(50 * h.lvl, notes); } }
    else if (k === 'check' && !check) check = { stat: (a[0] || 'DEX').toUpperCase().slice(0, 3), dc: Math.max(5, num(a[1], 5, 25) + DF().dc) };
  }
  return { clean: text.replace(TAG, '').replace(/\n{3,}/g, '\n\n').trim(), notes, check };
}
function rpgAttitude(j, notes) {
  const h = R();
  for (const a of (Array.isArray(j.attitude) ? j.attitude : []).slice(0, 4)) {
    const name = String(a?.name || '').trim(), ch = Math.max(-15, Math.min(10, parseInt(a?.change, 10) || 0));
    if (!name || !ch || name.toLowerCase() === S.user.toLowerCase() || name.length > 40) continue;
    const scaled = Math.round(ch > 0 ? ch / Math.max(0.6, DF().foe) : ch * DF().foe);
    h.rep[name] = Math.max(-100, Math.min(100, (h.rep[name] || 0) + scaled));
    notes.push(`${scaled > 0 ? '👍' : '👎'} ${name} ${scaled > 0 ? '+' : ''}${scaled} (${repWord(h.rep[name])})`);
    const pi = (h.party || []).findIndex(p => p.toLowerCase() === name.toLowerCase());
    if (pi >= 0 && h.rep[name] <= -30) { h.party.splice(pi, 1); notes.push(`👋 ${name} has had enough of you and leaves the party`); }
  }
}
function gainXp(x, notes) {
  const h = R(); if (!x) return; h.xp += x; notes.push(`✨ +${x} XP`);
  while (h.xp >= xpNeed()) { h.xp -= xpNeed(); h.lvl++; h.maxHp += 5; h.hp = h.maxHp; h.pts += 1; notes.push(`⬆ LEVEL ${h.lvl}! +5 max HP, +1 stat point`); }
}
function knockedOut(notes) { const h = R(); const lost = Math.floor(h.gold / 2); h.gold -= lost; h.hp = Math.ceil(h.maxHp / 2); h.enemy = null; notes.push(`💀 You were knocked out. You wake up later with ${h.hp} HP and ${lost} gold missing.`); }

// small models forget tags: one tiny extraction call (only the last turn + one-line state, ~400 tokens in, ~50 out)
async function rpgExtract(target) {
  if (TAG.test(target.text)) { TAG.lastIndex = 0; return ''; }   // the narrator already tagged it
  TAG.lastIndex = 0;
  const iu = msgs.lastIndexOf(target), act = [...msgs.slice(0, iu)].reverse().find(m => m.role === 'user' && !m.sys);
  try {
    const j = await jsonLLM('You turn RPG narration into game events. Output one compact JSON object only.',
      `${rpgStateLine()}\nPlayer did: ${(act?.text || '').slice(0, 400)}\nNarration: ${target.text.slice(0, 1600)}\n\n` +
      `Return {"quest_new":"title ONLY if someone gave the player a real job with a clear goal and he accepted it (not haggling, not a single action), else empty","quest_done":"title of a listed quest just completed, else empty",` +
      `"loot":[{"name":"","type":"weapon|armor|potion|item","value":0}] (only items the player actually obtained),"gold":0 (only if coins clearly changed hands this turn: received + / paid -; an offer that was refused or is still being negotiated = 0),"xp":0 (only for clever play, max 30),` +
      `"hp":0 (damage from traps/hazards as negative, NOT combat),"enemy":{"name":"","hp":0,"atk":0,"def":0} or null (only if a hostile creature is attacking right now and Enemy is none),` +
      `"check":{"stat":"STR|DEX|INT|CHA","dc":0} or null (only if the narration stops right before the outcome of a risky player action),` +
      `"new_people":[{"name":"","role":"","look":"few words"}] (named characters who appear for the first time and are NOT in Known people; never the player),` +
      `"attitude":[{"name":"person or faction","change":0}] (how their opinion of the player changed this turn, -15..+10; only clear changes),` +
      `"joins_party":"name if someone clearly agrees to travel with the player now, else empty","leaves_party":"name if a companion leaves, else empty"}`, 260, 0.1);
    window.__rpgJ = j;
    const t = [];
    if (j.quest_new) t.push(`[[quest:${j.quest_new}]]`); if (j.quest_done) t.push(`[[done:${j.quest_done}]]`);
    for (const l of (Array.isArray(j.loot) ? j.loot : []).slice(0, 3)) if (l?.name) t.push(`[[loot:${l.name}|${l.type}|${l.value || 0}]]`);
    if (+j.gold) t.push(`[[gold:${+j.gold}]]`); if (+j.xp) t.push(`[[xp:${+j.xp}]]`); if (+j.hp < 0) t.push(`[[hp:${+j.hp}]]`);
    if (j.enemy?.name && +j.enemy.hp) t.push(`[[enemy:${j.enemy.name}|${j.enemy.hp}|${j.enemy.atk}|${j.enemy.def}]]`);
    if (j.check?.stat && +j.check.dc) t.push(`[[check:${j.check.stat}|${j.check.dc}]]`);
    return t.join(' ');
  } catch (e) { return ''; }
}
async function rpgAfter(target) {
  window.__rpgJ = null;
  if (!target.text.startsWith('🎲') && !msgs[msgs.lastIndexOf(target) - 1]?.sys) target.text += '\n' + await rpgExtract(target);   // combat/check rounds are already resolved by the engine
  const { clean, notes, check } = rpgApplyTags(target.text);
  if (window.__rpgJ) rpgAttitude(window.__rpgJ, notes);
  if (window.__rpgJ && typeof worldLearn === 'function') await worldLearn(window.__rpgJ, notes);
  target.text = clean; if (notes.length) target.rpg = notes;
  saveChat(); renderMsgs(); renderHud();
  if (check) setTimeout(() => rollCheck(check.stat, check.dc), 400);
}

// ---------- dice: checks & combat (resolved locally) ----------
function systemLine(text) { msgs.push({ role: 'user', text, sys: true }); }
async function rollCheck(stat, dc) {
  const h = R(), roll = d(20), m = mod(h.st[stat] ?? 10), tot = roll + m, ok = roll === 20 || (roll !== 1 && tot >= dc);
  systemLine(`🎲 ${stat} check: ${roll}${sgn(m)} = ${tot} vs DC ${dc} → ${roll === 20 ? 'CRITICAL SUCCESS' : roll === 1 ? 'CRITICAL FAIL' : ok ? 'SUCCESS' : 'FAIL'}`);
  renderMsgs(); await narrateShort();
}
// the player's words are attempts: risky actions get a real roll BEFORE the narrator writes (no extra AI call)
const ACTIONS = [
  ['CHA', 'persuasion/deception', /\b(convinc|persuad|lie|lying|bluff|trick|deceiv|charm|seduc|flirt|intimidat|threaten|haggl|bribe|negotiat|talk (him|her|them) into|believes? me|pretend|disguis)/i],
  ['DEX', 'stealth/agility', /\b(sneak|steal|pickpocket|pick the lock|lockpick|hide|slip past|climb|jump|leap|dodge|swipe|grab it|snatch|tiptoe|evade)/i],
  ['STR', 'force', /\b(force|smash|break (down|open|through)|kick (down|open)|lift|shove|push (through|past)|grapple|wrestle|pin (him|her)|overpower|bend the bars)/i],
  ['INT', 'knowledge/insight', /\b(decipher|deduc|recall|identify|investigat|examine closely|search for|figure out|analy[sz]e|read the (runes|map|tome)|hack|disarm the trap)/i],
];
const OVERREACH = /\b(completely|easily|instantly|immediately|without (any|checking|question|resistance|a fight)|no problem|of course|perfectly|effortlessly|one (hit|blow|strike)|falls? for it|believes? (me|us|everything))\b/i;
function autoCheck(text) {
  const h = R(); if (h.enemy) return false;
  const hit = ACTIONS.find(([, , re]) => re.test(text)); if (!hit) return false;
  const [stat, label] = hit, dc = Math.max(8, 12 + DF().dc + (OVERREACH.test(text) ? 3 : 0));
  const roll = d(20), m = mod(h.st[stat] ?? 10), tot = roll + m, ok = roll === 20 || (roll !== 1 && tot >= dc);
  systemLine(`🎲 ${stat} (${label}) check: ${roll}${sgn(m)} = ${tot} vs DC ${dc} → ${roll === 20 ? 'CRITICAL SUCCESS' : roll === 1 ? 'CRITICAL FAIL' : ok ? 'SUCCESS' : 'FAIL'}${ok ? '' : ': it does not work out the way he wanted, there are consequences'}`);
  return true;
}
async function narrateShort() { window.MAX_OVERRIDE = 160; try { await streamReply(); } finally { window.MAX_OVERRIDE = null; } }
async function combat(action) {
  const h = R(), e = h.enemy; if (!e || busy) return;
  const c = CLASSES[h.cls], out = []; h.defending = false;
  const attack = (bonusHit = 0, bonusDmg = 0, stat = c.atk, dice = 6, label = 'attack') => {
    const roll = d(20), hit = roll + mod(h.st[stat]) + bonusHit, crit = roll === 20;
    if (roll !== 1 && (crit || hit >= e.def)) { let dmg = Math.max(1, d(dice) + mod(h.st[stat]) + (weapon()?.v || 0) + bonusDmg); if (crit) dmg *= 2; e.hp = Math.max(0, e.hp - dmg); out.push(`${label}: ${roll}${sgn(hit - roll)}=${hit} vs DEF ${e.def} → ${crit ? 'CRIT! ' : ''}hits for ${dmg} (${e.n} ${e.hp}/${e.max})`); }
    else out.push(`${label}: ${roll}${sgn(hit - roll)}=${hit} vs DEF ${e.def} → miss`);
  };
  if (action === 'attack') attack();
  else if (action === 'skill') {
    if (h.cls === 'warrior') attack(-2, 4, 'STR', 8, 'Power Strike');
    else if (h.cls === 'rogue') { const r1 = d(20), r2 = d(20); attack(Math.max(r1, r2) - Math.min(r1, r2) > 0 ? 2 : 0, 3, 'DEX', 6, 'Sneak Attack'); }
    else if (h.cls === 'mage') attack(1, 0, 'INT', 12, 'Firebolt');
    else { const roll = d(20) + mod(h.st.CHA); if (roll >= 12 + h.lvl) { out.push(`Charm: ${roll} vs ${12 + h.lvl} → ${e.n} loses the will to fight`); e.hp = 0; e.charmed = true; } else out.push(`Charm: ${roll} vs ${12 + h.lvl} → fails`); }
  } else if (action === 'defend') { h.defending = true; out.push('You raise your guard (+3 AC this round)'); }
  else if (action === 'potion') { const p = h.inv.find(i => i.t === 'potion'); if (!p) return toast('No potions'); const v = p.v || 8; h.hp = Math.min(h.maxHp, h.hp + v); p.q = (p.q || 1) - 1; if (p.q <= 0) h.inv.splice(h.inv.indexOf(p), 1); out.push(`You drink ${p.n}: +${v} HP (${h.hp}/${h.maxHp})`); }
  else if (action === 'flee') { const roll = d(20) + mod(h.st.DEX); if (roll >= 12) { out.push(`Flee: ${roll} vs 12 → you escape`); h.enemy = null; } else out.push(`Flee: ${roll} vs 12 → blocked`); }
  if (h.enemy && e.hp <= 0) {
    const xp = e.max * 2, gold = e.charmed ? 0 : d(4 + h.lvl * 3); const notes = [];
    out.push(`${e.n} is defeated${e.charmed ? ' (gives up)' : ''}.`); h.gold += gold; if (gold) out.push(`+${gold} gold`); gainXp(xp, notes); out.push(...notes); h.enemy = null;
  } else if (h.enemy) {   // enemy turn
    const roll = d(20), hit = roll + e.atk, ac = AC();
    if (roll !== 1 && (roll === 20 || hit >= ac)) { const dmg = Math.max(1, d(e.atk + 3) + (roll === 20 ? e.atk : 0)); h.hp = Math.max(0, h.hp - dmg); out.push(`${e.n}: ${roll}+${e.atk}=${hit} vs AC ${ac} → hits you for ${dmg} (HP ${h.hp}/${h.maxHp})`); }
    else out.push(`${e.n}: ${roll}+${e.atk}=${hit} vs AC ${ac} → misses`);
    if (h.hp === 0) { const n = []; knockedOut(n); out.push(...n); }
  }
  systemLine('⚔ ' + out.join(' · ')); renderHud(); saveChat(); renderMsgs();
  if (S.rpgNarrate !== false) await narrateShort();
}

// ---------- HUD + sheets ----------
function renderHud() {
  const el = $('#rpgHud'); if (!el) return;
  if (!isAdventure()) { el.hidden = true; return; }
  const h = R(), e = h.enemy; el.hidden = false;
  el.innerHTML = `<div class="hudrow"><b>Lv${h.lvl} ${CLASSES[h.cls].name}</b>
      <span class="hbar hp" title="HP"><i style="width:${100 * h.hp / h.maxHp}%"></i><em>❤ ${h.hp}/${h.maxHp}</em></span>
      <span class="hbar xp" title="XP"><i style="width:${100 * h.xp / xpNeed()}%"></i><em>✨ ${h.xp}/${xpNeed()}</em></span>
      <span>🪙 ${h.gold}</span>
      <button class="ghost sm" data-rs="bag">🎒</button><button class="ghost sm" data-rs="quests">📜${h.quests.filter(q => q.s === 'active').length || ''}</button><button class="ghost sm" data-rs="stats">🧍${h.pts ? ' +' + h.pts : ''}</button>${curWorldId() && curWorld()?.regions?.length ? `<button class="ghost sm" data-rs="map" title="Map & travel">🗺</button>${hereRegion()?.shop ? '<button class="ghost sm" data-rs="shop" title="Shop">🛒</button>' : ''}` : ''}${curWorldId() ? `<button class="ghost sm" data-rs="people" title="People & party">👥${h.party?.length ? ' ' + h.party.length : ''}</button><button class="ghost sm" data-rs="world" title="World">🌍</button>` : ''}</div>
    ${e ? `<div class="hudrow fight"><b>⚔ ${esc(e.n)}</b><span class="hbar foe"><i style="width:${100 * e.hp / e.max}%"></i><em>${e.hp}/${e.max}</em></span>
      <button class="primary sm" data-cb="attack">Attack</button><button class="ghost sm" data-cb="skill">✨ ${CLASSES[h.cls].skill}</button>
      <button class="ghost sm" data-cb="potion">🧪 Potion</button><button class="ghost sm" data-cb="defend">🛡 Defend</button><button class="ghost sm" data-cb="flee">🏃 Flee</button></div>` : ''}`;
  el.querySelectorAll('[data-cb]').forEach(b => b.onclick = () => combat(b.dataset.cb));
  el.querySelectorAll('[data-rs]').forEach(b => b.onclick = () => b.dataset.rs === 'map' ? openTravel() : b.dataset.rs === 'shop' ? openShop() : b.dataset.rs === 'people' ? openRoster() : b.dataset.rs === 'world' ? openWorldBuilder(curWorldId(), () => openRoster()) : rpgSheet(b.dataset.rs));
}
function rpgSheet(kind) {
  const h = R();
  if (kind === 'bag') sheet(`<h3>🎒 Inventory · 🪙 ${h.gold}</h3><div class="stylelist">${h.inv.map((i, k) => `<div class="stylerow"><div><b>${esc(i.n)}${i.q > 1 ? ' ×' + i.q : ''}</b><p class="hint">${i.t}${i.v ? ' · ' + (i.t === 'potion' ? '+' + i.v + ' HP' : '+' + i.v) : ''}${h.eq.w === i.n || h.eq.a === i.n ? ' · equipped' : ''}</p></div>
      <div class="sr">${i.t === 'potion' ? `<button class="ghost sm" data-iu="${k}">Use</button>` : ''}${(i.t === 'weapon' || i.t === 'armor') && h.eq.w !== i.n && h.eq.a !== i.n ? `<button class="ghost sm" data-ie="${k}">Equip</button>` : ''}<button class="ghost sm" data-id="${k}">Drop</button></div></div>`).join('')}</div>`);
  else if (kind === 'quests') sheet(`<h3>📜 Quests</h3>${h.quests.length ? `<div class="timeline">${h.quests.map(q => `<div><b>${q.s === 'done' ? '✅' : '⏳'} ${esc(q.t)}</b><small>${q.s}</small></div>`).join('')}</div>` : '<p class="hint">No quests yet. Talk to people, explore, ask around.</p>'}`);
  else sheet(`<h3>🧍 ${esc(S.user)} · Lv${h.lvl} ${CLASSES[h.cls].name}</h3><p class="hint">AC ${AC()} · ${h.pts ? `<b>${h.pts} point(s) to spend</b>` : 'Level up to earn stat points'}</p>
      <label class="glabel">Difficulty<select id="rpgDiff">${Object.entries(RPG_DIFF).map(([k, v]) => `<option value="${k}" ${k === h.diff ? 'selected' : ''}>${v.name}: ${v.desc}</option>`).join('')}</select></label>
      ${Object.keys(h.rep).length ? `<p class="hint" style="margin:8px 0 4px">Reputation</p><div class="timeline">${Object.entries(h.rep).sort((a, b) => b[1] - a[1]).map(([k, v]) => `<div><b>${esc(k)}</b><small>${v > 0 ? '+' : ''}${v} · ${repWord(v)}</small></div>`).join('')}</div>` : ''}
      <div class="stylelist">${Object.entries(h.st).map(([k, v]) => `<div class="stylerow"><div><b>${k} ${v}</b><p class="hint">modifier ${sgn(mod(v))}</p></div><div class="sr">${h.pts ? `<button class="ghost sm" data-sp="${k}">+1</button>` : ''}</div></div>`).join('')}</div>`);
  const re = () => { saveChat(); renderHud(); rpgSheet(kind); };
  document.querySelectorAll('[data-iu]').forEach(b => b.onclick = () => { if (h.enemy) { closeSheet(); return combat('potion'); } const p = h.inv[+b.dataset.iu]; h.hp = Math.min(h.maxHp, h.hp + (p.v || 8)); p.q = (p.q || 1) - 1; if (p.q <= 0) h.inv.splice(+b.dataset.iu, 1); re(); });
  document.querySelectorAll('[data-ie]').forEach(b => b.onclick = () => { const i = h.inv[+b.dataset.ie]; if (i.t === 'weapon') h.eq.w = i.n; else h.eq.a = i.n; re(); });
  document.querySelectorAll('[data-id]').forEach(b => b.onclick = () => { const i = h.inv[+b.dataset.id]; if (h.eq.w === i.n) h.eq.w = null; if (h.eq.a === i.n) h.eq.a = null; h.inv.splice(+b.dataset.id, 1); re(); });
  const rd = $('#rpgDiff'); if (rd) rd.onchange = () => { h.diff = rd.value; saveChat(); toast('Difficulty: ' + DF().name); };
  document.querySelectorAll('[data-sp]').forEach(b => b.onclick = () => { h.st[b.dataset.sp]++; h.pts--; if (b.dataset.sp === 'STR') { h.maxHp += 2; h.hp += 2; } re(); });
}

if (S.rpgNarrate === undefined) S.rpgNarrate = true;

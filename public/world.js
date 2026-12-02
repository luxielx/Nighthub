// NIGHTDECK World Builder: worlds for the text RPG, with people that can become full characters at any time.

let WORLDS = [];
const WCACHE = {};
const GENRES = { 'Dark fantasy': 'grim medieval kingdoms, monsters, old gods', 'High fantasy': 'elves, magic academies, dragons, heroic quests', 'Cyberpunk': 'neon megacity, corporations, implants, street gangs',
  'Isekai': 'summoned into a game-like world with guilds, ranks and dungeons', 'Wuxia / xianxia': 'martial sects, cultivation, jade mountains, blood feuds', 'Post-apocalypse': 'ruined cities, scavengers, mutants, factions fighting over water',
  'Pirates': 'island ports, crews, sea monsters, buried treasure', 'Cosmic horror': 'fog, cults, forbidden books, sanity at stake', 'Space opera': 'starships, alien empires, smugglers, ancient relics' };
const newId = () => 'w' + Date.now().toString(36);
async function listWorlds() { try { WORLDS = await fetch('/api/worlds').then(r => r.json()); } catch (e) { WORLDS = []; } return WORLDS; }
async function getWorld(id) { if (!id) return null; if (WCACHE[id]) return WCACHE[id]; try { const w = await fetch('/api/worlds/' + id).then(r => r.ok ? r.json() : null); if (w) WCACHE[id] = w; return w; } catch (e) { return null; } }
async function putWorld(w) { w.id ||= newId(); WCACHE[w.id] = w; await fetch('/api/worlds/' + w.id, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(w) }); return w; }
const curWorldId = () => cur?.data?.extensions?.nightdeck?.rpg?.world || null;
const curWorld = () => WCACHE[curWorldId()] || null;
const npcCard = (n) => n?.file ? chars.find(c => c.file === n.file) : null;

// ---------- AI: world & people ----------
// built in 3 small steps: one big JSON reply gets cut off or broken, small ones are reliable
// local models sometimes slip: a missing comma, a stray quote, a trailing comma, a cut-off end. Fix the usual suspects before giving up.
function looseJSON(t) {
  let x = String(t).replace(/```(json)?/g, '').replace(/[“”]/g, '"').replace(/[‘’]/g, "'");
  const i = x.indexOf('{'); if (i < 0) throw new Error('no JSON'); x = x.slice(i);
  const tryP = (y) => { try { return JSON.parse(y); } catch (e) { return null; } };
  let j = tryP(x.slice(0, x.lastIndexOf('}') + 1)); if (j) return j;
  // escape quotes that sit inside a string value: a quote not followed by , } ] :
  let out = '', inStr = false;
  for (let k = 0; k < x.length; k++) { const ch = x[k];
    if (ch === '\\' && inStr) { out += ch + (x[k + 1] || ''); k++; continue; }
    if (ch === '"') { if (!inStr) { inStr = true; out += ch; continue; }
      const nx = x.slice(k + 1).match(/^\s*(.)/); if (!nx || /[,}\]:]/.test(nx[1])) { inStr = false; out += ch; } else out += "'"; continue; }
    if (inStr && ch === '\n') { out += ' '; continue; }
    out += ch; }
  out = out.replace(/}\s*{/g, '},{').replace(/"\s*\n\s*"/g, '","').replace(/,\s*([}\]])/g, '$1');
  j = tryP(out.slice(0, out.lastIndexOf('}') + 1)); if (j) return j;
  // cut off mid-list: one linear scan remembers the open brackets at every closing bracket, then try the last few cut points
  { const st = [], snaps = []; let inS = false, esc = false;
    for (let k = 0; k < out.length; k++) { const ch = out[k];
      if (inS) { if (esc) esc = false; else if (ch === '\\') esc = true; else if (ch === '"') inS = false; continue; }
      if (ch === '"') { inS = true; continue; }
      if (ch === '{' || ch === '[') st.push(ch); else if (ch === '}' || ch === ']') { st.pop(); snaps.push([k, st.slice()]); } }
    for (let q = snaps.length - 1, n = 0; q >= 0 && n < 60; q--, n++) { const [k, stk] = snaps[q]; if (out[k] !== '}') continue;
      j = tryP(out.slice(0, k + 1) + [...stk].reverse().map(c => c === '{' ? '}' : ']').join('')); if (j) return j; } }
  throw new Error('broken JSON from the model');
}
async function strictJSON(system, user, max, temp, check, tries = 3) {
  let last;
  for (let i = 0; i < tries; i++) {
    try { const t = await llmOnce(system, user + (i ? '\n\nIMPORTANT: your last answer was not valid JSON. Answer with the raw JSON object only, starting with { and ending with }. No markdown, no headings, no prose.' : '\n\nAnswer with the raw JSON object only (start with {).'), max, i ? Math.max(0.6, temp - 0.15 * i) : temp); window.__lastRaw = t; const j = looseJSON(t); if (check(j)) return j; last = new Error('incomplete answer'); }
    catch (e) { last = e; }
  }
  throw last;
}
// variety: every world gets a few random ingredients so the model leaves its comfort zone (Eldoria, Lyra, Shadowfall…)
const INSPIRE = {
  flavour: ['Heian-era Japan', 'Edo-period Japan', 'Tang dynasty China', 'Ming dynasty China', 'Joseon Korea', 'Three Kingdoms China', 'Khmer temple empire', 'Mongol steppe', 'Silk Road oasis cities', 'Ryukyu island kingdom',
    'Majapahit maritime empire', 'Ainu northern forests', 'Tibetan high plateau', 'Mekong river delta', 'Meiji-era modernisation', '1920s Shanghai', 'Byzantine court intrigue', 'Venetian merchant republic', 'Norse fjords',
    'Ottoman bazaars', 'Persian garden cities', 'Aztec lake city', 'Polynesian voyagers', 'Saharan caravan routes', 'Victorian fog and factories', 'Bronze-age Mesopotamia', 'Mughal court', 'Siberian taiga', 'Andean cloud kingdoms'],
  twist: ['the gods are dead and someone wears their faces', 'the sun has not set in forty years', 'memories can be bottled and sold', 'the dead keep working their old jobs', 'every spoken oath is physically binding',
    'the sea rises a little every day', 'magic costs the caster a memory', 'a plague slowly turns people into crystal', 'the capital floats and is slowly sinking', 'the monsters were once citizens',
    'the emperor is a child puppet', 'true names give power, so everyone hides theirs', 'the great forest is one living mind', 'music is outlawed', 'rain burns, so life moves under roofs', 'two moons are drifting toward each other',
    'debts are tattooed on the skin', 'dreams are a shared place people can visit', 'spirits must be paid rent', 'the old empire is still run by its ghosts', 'a contract with a demon founded the nation', 'every child is born bonded to a beast'],
  conflict: ['a succession war between siblings', 'famine while the rich hoard grain', 'an invasion from beyond the border', 'a religious schism turning violent', 'an uprising of the bonded class', 'a stolen relic that must not be opened',
    'a merchant monopoly strangling the towns', 'a sealed evil whose seal is cracking', 'the ruler murdered and the killer unknown', 'a quarantine around a plague city', 'a gold rush drawing the desperate', 'a secret society purging its own'],
  feature: ['cities built on the backs of giant beasts', 'terraced cliffs above a bottomless rift', 'deserts of black glass', 'a river that flows uphill', 'bamboo forests that whisper names', 'canal cities on stilts',
    'the ruins of a fallen sky empire', 'hot-spring mountain villages', 'a night market that never closes', 'islands that drift with the seasons', 'mines dug into the body of a dead god', 'an endless salt flat with mirages that bite',
    'a wall that splits the land in two', 'lighthouses that hold back the dark', 'shrine gates that open to other places'],
};
const pick = (a, n = 1) => [...a].sort(() => Math.random() - 0.5).slice(0, n);
const CLICHE = 'Avoid generic AI fantasy names (Eldoria, Aetheria, Shadowfall, Ironhold, Elara, Lyra, Kael, Seraphina, Thorne, Vex, Aria, Kaelen, Zephyr, Nyx, anything "Shadow-" or "-haven"). Names must sound like they come from the cultural flavour. Be specific and concrete: smells, food, customs, prices, slang. No vague epic words. The world is ORIGINAL: real cultures are only inspiration, never use real countries, provinces or cities (no Beijing, Kyoto, China, Japan). Every person is an adult (18+); never include children or teenagers.';
// adults only, always: drop anyone described as a minor
const MINOR_RE = /\b(child|children|kid|kids|toddler|infant|baby|teen|teenage|teenager|minor|schoolgirl|schoolboy|little (girl|boy)|young (girl|boy)|loli|shota|orphan (girl|boy)|daughter of \d|aged? ?(1[0-7]|[1-9])\b)|\b(girl|boy|lad|lass|child) of (1[0-7]|[1-9])\b|\((1[0-7]|[1-9])\)|\b(1[0-7]|[1-9])[- ]?(years?|yo|y\.o\.)[- ]?old\b/i;
const isMinor = (n) => MINOR_RE.test([n.role, n.look, n.personality, n.name, n.age && +n.age < 18 ? 'minor' : ''].filter(Boolean).join(' '));
const LORE_KINDS = ['history', 'custom', 'belief', 'law', 'creature', 'artifact', 'mystery', 'food', 'festival', 'slang', 'place', 'other'];
// ---------- art direction: one set of rules every picture of a world (and its stories) follows ----------
const ART_FIELDS = [['style', 'Style', 'e.g. modern anime, cel shading, clean lineart'], ['palette', 'Palette', 'e.g. neon magenta and cyan against deep navy'], ['lighting', 'Lighting', 'e.g. night city glow, rim light, wet reflections'],
  ['finish', 'Finish', 'e.g. sharp detailed, film grain, soft bloom'], ['characters', 'Character design', 'e.g. agency exorcists wear black suits with red talisman cords'], ['places', 'Places', 'e.g. dense signage, shrine gates between skyscrapers'], ['avoid', 'Avoid', 'e.g. pastel, chibi, medieval armor, daylight']];
async function aiArt(w, base = null) {
  const flat = (v) => Array.isArray(v) ? v.join(', ') : v && typeof v === 'object' ? Object.entries(v).map(([k, x]) => `${k}: ${flat(x)}`).join('; ') : String(v || '');
  const j = await strictJSON((typeof modelGuide === 'function' ? modelGuide(w?.artStyle?.model || S.style).trim() + '\n' : '') + 'You are the art director of an anime production. You write short Danbooru-style VISUAL tags for an SDXL anime image model (how it looks: medium, rendering, colors, light). Never world nouns or story words. One JSON object only. Never use double quotes inside strings.',
    `World: ${w.name}. ${w.tagline || ''}\nTone: ${w.tone || ''}\nGenre: ${w.genre || ''}\n${w.premise ? 'Idea: ' + w.premise + '\n' : ''}Lore: ${(w.lore || '').slice(0, 500)}\n${base ? 'Keep consistent with: ' + JSON.stringify(base) + '\n' : ''}\n` +
    `Write the art bible every picture of this world follows. Each value is ONE string of comma separated tags. Example of the right kind of tags (do not copy, fit this world):\n` +
    `{"style":"anime screencap, cel shading, clean lineart, detailed background","palette":"pastel pink, sky blue, white, gold accents","lighting":"soft daylight, rim light, bloom","finish":"highly detailed, sharp focus, vivid colors","characters":"shrine maiden outfits, flowing sleeves, hair ornaments","places":"floating islands, torii gates, cloud sea, wooden airships","avoid":"photorealistic, 3d, chibi, muted colors, modern city"}\n` +
    `Return {"style":"","palette":"","lighting":"","finish":"","characters":"","places":"","avoid":""}`, 450, 0.6, j => j.style && j.palette);
  const out = {}; for (const [k] of ART_FIELDS) out[k] = flat(j[k]).replace(/_/g, ' ').replace(/\s*,\s*/g, ', ').slice(0, 300);
  if (!/anime|cel|lineart|illustration|screencap|painting|shading/i.test(out.style)) out.style = 'anime screencap, cel shading, clean lineart, detailed background, ' + out.style;   // world nouns are not a style
  if (!out.avoid) out.avoid = 'photorealistic, 3d render, chibi, blurry, muted colors';
  return out;
}
const artPos = (a, kind = 'any') => a ? [a.style, a.palette, a.lighting, a.finish, kind === 'person' ? a.characters : kind === 'place' ? a.places : ''].filter(Boolean).join(', ') : '';
async function aiWorld(premise, genre, onStep, keep = null) {
  const sys = 'You are an award-winning worldbuilder for a mature text RPG. All characters are adults. Output ONE valid JSON object only, no other text. Never use double quotes inside strings. ' + CLICHE + ' All place names are invented, never real towns, provinces or countries.';
  const ins = { flavour: pick(INSPIRE.flavour)[0], twist: pick(INSPIRE.twist)[0], conflict: pick(INSPIRE.conflict)[0], feature: pick(INSPIRE.feature)[0] };
  const own = String(premise || '').trim().length > 25 && !keep;   // the player described the setting: random ingredients must not compete with it
  const seed = own ? `The player's idea defines the setting, culture and place names. Follow it closely. Optional spice, use only if it fits: ${ins.twist}.`
    : `Ingredients to blend in (bend these to fit, drop any that clash):\n- cultural flavour: ${ins.flavour}\n- strange truth: ${ins.twist}\n- central conflict: ${ins.conflict}\n- landmark feature: ${ins.feature}`;
  if (own) ins.flavour = '(from your idea)';
  const g0 = `Genre: ${genre || 'any'}${GENRES[genre] ? ' (' + GENRES[genre] + ')' : ''}\nPlayer's idea: ${premise || '(surprise me)'}\n${seed}`;
  const S5 = (n, t) => onStep?.(`${n}/5 · ${t}…`);
  S5(1, keep ? 'Rules and the central conflict' : 'Concept, lore and conflict');
  const tail = `"magic":"one or two sentences: how magic works, its cost, who may use it (or none)","tech":"one sentence: technology level","currency":"name of the money, plus small coin name",` +
    `"conflict":"two sentences: the central conflict right now and who is on each side","clock":["what happens soon if nobody acts","what happens later","the catastrophe at the end"],"naming":"naming style in 5-10 words"`;
  const a = keep ? { ...keep, ...(await strictJSON(sys, `World: ${keep.name}. ${keep.tagline || ''}\nLore: ${keep.lore}\n${seed}\n\nReturn {"tone":"3-5 words",${tail}}`, 700, 0.8, j => j.conflict && (j.tech || j.magic)).catch(() => ({}))), tone: keep.tone || undefined }
    : await strictJSON(sys, `${g0}\n\nReturn {"name":"world name","tagline":"one punchy line","tone":"3-5 words","lore":"130-180 words: how the world came to be, what makes daily life here unlike anywhere else, what is going wrong right now",${tail}}`, 1000, 0.95, j => j.name && j.lore && j.conflict);
  const ctx = `World: ${a.name}. ${a.tagline || ''}\nTone: ${a.tone || ''}\nNaming: ${a.naming || ins.flavour}\nLore: ${a.lore}\nMagic: ${a.magic || '-'} Tech: ${a.tech || '-'}\nConflict: ${a.conflict || ''}`;
  const art = await aiArt({ name: a.name, tagline: a.tagline, tone: a.tone, lore: a.lore, genre, premise }).catch(() => null);
  S5(2, 'Regions');
  const b = await strictJSON(sys, `${ctx}\n\nReturn {"regions":[{"name":"","kind":"city|town|village|castle|forest|mountains|wilderness|ruins|dungeon|coast|sea|swamp|desert|tundra|underground|sky","danger":0,` +
    `"desc":"two vivid sentences: what you see, hear and smell, who lives there","landmark":"one notable place inside it","rumor":"a rumor locals whisper (a quest hook)","secret":"the hidden truth about this place"}]}\n` +
    `Give 6-8 regions. Danger 0 safe .. 4 deadly; include 2 safe hubs, some middling, at least one deadly. Every region must feel different (climate, people, mood).`, 1700, 0.9, j => Array.isArray(j.regions) && j.regions.length >= 4);
  const regs = b.regions.filter(r => r?.name);
  const thin = regs.filter(r => !r.rumor || !r.secret || !r.landmark);
  if (thin.length) { onStep?.('2/5 · Region details…');
    const f = await strictJSON(sys, `${ctx}\n\nFor each region below, return {"regions":[{"name":"exact name","landmark":"one notable place inside it","rumor":"a rumor locals whisper (a quest hook)","secret":"the hidden truth"}]}\nRegions: ${thin.map(r => `${r.name} (${r.kind}: ${r.desc || ''})`).join('; ')}`,
      1200, 0.85, j => Array.isArray(j.regions) && j.regions.length).catch(() => ({ regions: [] }));
    for (const x of f.regions || []) { const r = regs.find(r => r.name.toLowerCase() === String(x?.name || '').toLowerCase()); if (r) { r.landmark ||= x.landmark || ''; r.rumor ||= x.rumor || ''; r.secret ||= x.secret || ''; } } }
  S5(3, 'Factions');
  const c = await strictJSON(sys, `${ctx}\nRegions: ${regs.map(r => r.name).join(', ')}\n\nReturn {"factions":[{"name":"","desc":"goal and methods, one or two sentences","leader":"full name","base":"one of the regions",` +
    `"secret":"something they hide","wants_player":"what they would ask of an outsider","rival":"name of the faction they oppose"}]}\nGive 3-5 factions with clashing goals. No faction is purely good; each has a reasonable point and a dark side.`, 1200, 0.9, j => Array.isArray(j.factions) && j.factions.length >= 2);
  const facs = c.factions.filter(f => f?.name);
  S5(4, 'Lorebook');
  const loreAsk = (what, n) => strictJSON(sys, `${ctx}\nRegions: ${regs.map(r => r.name).join(', ')}\nFactions: ${facs.map(f => f.name).join(', ')}\n\n` +
    `Write lorebook entries the game master looks up when a keyword appears. Each entry is encyclopedic and standalone (no instructions). Do NOT write about the regions or factions above.\n` +
    `Return {"lorebook":[{"title":"","kind":"${LORE_KINDS.join('|')}","keys":["2-4 trigger words people would actually say"],"text":"2-3 concrete sentences"}]}\nGive ${n} entries: ${what}.`, 1100, 0.9, j => Array.isArray(j.lorebook) && j.lorebook.length >= 2);
  const d1 = await loreAsk('2 history (a past war or founding), 2 creatures (each with a weakness), 1 artifact, 1 unsolved mystery', 6);
  const d2 = await loreAsk('1 custom or taboo, 1 belief or religion, 1 law or punishment, 1 food or drink, 1 festival, 1 piece of local slang', 6).catch(() => ({ lorebook: [] }));
  const d = { lorebook: [...(d1.lorebook || []), ...(d2.lorebook || [])] };
  S5(5, 'People and the opening');
  const e = await strictJSON(sys, `${ctx}\nRegions: ${regs.map(r => r.name).join(', ')}\nFactions: ${facs.map(f => `${f.name} (leader ${f.leader || '?'})`).join(', ')}\n\n` +
    `Return {"npcs":[{"name":"","gender":"female|male","role":"","look":"8-14 words","personality":"8-14 words incl. a flaw","want":"what they want","secret":"what they hide","faction":"a faction or none","home":"one of the regions"}],` +
    `"start":{"region":"one of the safe regions","hook":"two or three sentences: an urgent situation the player is dropped into, with a choice"}}\n` +
    `Give 6-7 memorable people: mostly women (at least five; a few men are fine as rivals or villains), varied ages (all adults), some faction leaders, some ordinary folk, at least one who will oppose the player and one who could become an ally.`, 1600, 0.95, j => Array.isArray(j.npcs) && j.npcs.length >= 3);
  const women = (e.npcs || []).filter(n => /^f|wom|girl/i.test(String(n.gender || ''))).length;
  if (women < 5) try {   // small models ignore "mostly women": ask once more for the missing ones
    const more = await strictJSON(sys, `${ctx}\nRegions: ${regs.map(r => r.name).join(', ')}\nFactions: ${facs.map(f => f.name).join(', ')}\nAlready: ${(e.npcs || []).map(n => n.name).join(', ')}\n\n` +
      `Add ${5 - women} more memorable WOMEN (all adults) with different roles and factions. Return {"npcs":[{"name":"","gender":"female","role":"","look":"8-14 words","personality":"8-14 words incl. a flaw","want":"","secret":"","faction":"a faction or none","home":"one of the regions"}]}`, 1100, 0.9, j => Array.isArray(j.npcs) && j.npcs.length);
    e.npcs = [...(e.npcs || []), ...more.npcs.filter(n => n?.name && !/^m/i.test(String(n.gender || '')) && !/\b(he|him|his)\b/i.test(`${n.role} ${n.personality} ${n.look}`)).map(n => ({ ...n, gender: n.gender || 'female' }))];   // only the women it asked for
  } catch (er) {}
  const lb = (d.lorebook || []).filter(x => x?.title && x?.text).map(x => ({ title: String(x.title), kind: LORE_KINDS.includes(x.kind) ? x.kind : 'other',
    keys: (Array.isArray(x.keys) ? x.keys : String(x.keys || '').split(',')).map(k => String(k).trim().toLowerCase()).filter(k => k.length > 2).slice(0, 5), text: String(x.text) }));
  const clock = Array.isArray(a.clock) ? a.clock.map(String).filter(Boolean).slice(0, 4) : [];
  return { art, name: a.name, tagline: a.tagline, tone: a.tone, lore: a.lore, naming: a.naming || '', conflict: a.conflict || '', clock, inspired: ins,
    rules: { magic: a.magic || '', tech: a.tech || '', currency: a.currency || 'gold' },
    regions: regs.map(r => ({ name: r.name, kind: REGION_KINDS_OK(r.kind), danger: Math.max(0, Math.min(4, +r.danger || 0)), desc: r.desc || '', landmark: r.landmark || '', rumor: r.rumor || '', secret: r.secret || '',
      faction: (facs.find(f => f.base === r.name) || {}).name || '' })),
    factions: facs.map(f => ({ name: f.name, desc: f.desc || '', leader: f.leader || '', secret: f.secret || '', wants_player: f.wants_player || '', rival: f.rival || '' })),
    lorebook: lb.filter(x => !facs.some(f => f.name.toLowerCase() === x.title.toLowerCase()) && !regs.some(r => r.name.toLowerCase() === x.title.toLowerCase())),
    npcs: e.npcs.filter((n, i, a) => n?.name && !isMinor(n) && a.findIndex(x => String(x?.name).toLowerCase() === String(n.name).toLowerCase()) === i), start: { ...(e.start || {}), region: (regs.find(r => r.name === e.start?.region) || regs.find(r => e.start?.region && (r.name.includes(e.start.region) || e.start.region.includes(r.name))) || regs.find(r => (+r.danger || 0) <= 1) || regs[0] || {}).name || '' } };
}
// fields a generated world adds on top of the basics (used by every place that saves one)
const worldExtras = (g) => ({ art: g.art || null, naming: g.naming || '', conflict: g.conflict || '', clock: g.clock || [], lorebook: g.lorebook || [], rules: g.rules || {} });
const REGION_KINDS_OK = (k) => ['city', 'town', 'village', 'castle', 'forest', 'mountains', 'wilderness', 'ruins', 'dungeon', 'coast', 'sea', 'swamp', 'desert', 'tundra', 'underground', 'sky'].includes(String(k).toLowerCase()) ? String(k).toLowerCase() : undefined;
async function aiPerson(w, sketch) {
  return jsonLLM('You create detailed RPG characters. All characters are adults (18+). Output one JSON object only.',
    `World: ${w.name}. ${w.tagline || ''} Tone: ${w.tone || ''}\nLore: ${(w.lore || '').slice(0, 500)}\n${w.conflict ? 'Conflict: ' + w.conflict + '\n' : ''}${w.naming ? 'Naming style: ' + w.naming + '\n' : ''}Character sketch: ${sketch.name}, ${sketch.role || ''}. Look: ${sketch.look || '?'}. Personality: ${sketch.personality || '?'}${sketch.faction ? '. Faction: ' + sketch.faction : ''}${sketch.want ? '. Wants: ' + sketch.want : ''}${sketch.secret ? '. Secret: ' + sketch.secret : ''}\n\n` +
    `Return {"name":"","gender":"female|male|other","age":"number 18+","appearance":"2-3 sentences","personality":"2-3 sentences incl. flaws and what wins her/him over",` +
    `"speech":"how they talk, one sentence","background":"3-4 sentences tied to the world, with a secret or a want","image_tags":"15-25 Danbooru tags for their look: 1girl/1boy, hair, eyes, body, outfit",` +
    `"look":{${BODY_FIELDS},"hair":"color, length, style","eyes":"","skin":"","face":"","outfit":"concrete pieces","accessories":""},` +
    `"first_mes":"their opening line when meeting the player: *action* and \\"dialogue\\", 2-3 sentences"}\nWomen differ in body and vibe (petite and cute, tall, curvy, mature…). Unless the sketch says otherwise she is: ${BODY_HINT()}.`, 700, 0.85);
}
async function makeFullCharacter(w, npc, withPortrait, onStep) {
  onStep?.('Writing character…');
  const p = await aiPerson(w, npc);
  const age = Math.max(18, parseInt(p.age, 10) || 25);
  const data = { name: p.name || npc.name, description: `${p.appearance || ''}\n\n${p.background || ''}`.trim(), personality: `${p.personality || ''}\nSpeech: ${p.speech || ''}`.trim(),
    scenario: `${w.name}: ${w.tagline || ''}`, first_mes: p.first_mes || `*${npc.name} looks you over.*`, mes_example: '', tags: ['npc', w.name], creator_notes: `Created in the world "${w.name}"`,
    extensions: { nightdeck: { world: w.id, role: npc.role || '', age, image_tags: String(p.image_tags || npc.look || '').replace(/_/g, ' '), look: p.look && typeof p.look === 'object' && !/^m/i.test(p.gender || '') ? { age, ...p.look } : undefined } } };
  let avatar = null;
  if (withPortrait) {
    onStep?.('Painting portrait…');
    const styleId = styleById(S.style).id, tags = [lookTags(data.extensions.nightdeck.look), data.extensions.nightdeck.image_tags].filter(Boolean).join(', ');
    const res = await runImages({ pos: `${stylePos(styleId)}, solo, ${typeof portraitClean === 'function' ? portraitClean(tags) : tags}, (close-up, portrait, head and shoulders, face focus:1.2), looking at viewer, detailed eyes, simple background`, neg: styleNeg(styleId), w: 832, h: 1216, count: 1, style: styleId }, () => {});
    avatar = res[0]?.url || null;
  }
  onStep?.('Saving…');
  const r = await fetch('/api/cards/save', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ data, avatar, file: npc.file || null, overwrite: !!npc.file }) }).then(r => r.json());
  if (r.error) throw new Error(r.error);
  Object.assign(npc, { name: data.name, file: r.file, sketch: false, look: npc.look || (p.appearance || '').slice(0, 80) });
  await putWorld(w); await loadChars();
  return r.file;
}

// ---------- prompt block (compact) ----------
function recentText(n = 4) { try { return msgs.slice(-n).map(m => m.text || '').join('\n').toLowerCase(); } catch (e) { return ''; } }
const hit = (txt, words) => words.some(k => k && k.length > 2 && new RegExp('\\b' + k.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b').test(txt));
function worldBlock() {
  const w = curWorld(); if (!w) return '';
  const party = new Set((R().party || []).map(x => x.toLowerCase()));
  const txt = recentText(), here = (typeof hereRegion === 'function' ? hereRegion()?.name : '') || '';
  const people = (w.npcs || []).slice(-14).map(n => `${n.name} (${[n.role, n.look].filter(Boolean).join(', ')})${party.has(n.name.toLowerCase()) ? ' [in party]' : ''}`).join('; ');
  const ru = w.rules || {}, clock = w.clock || [], stage = clock.length ? clock[Math.max(0, clockStage())] : '';
  // lorebook: only what the scene is about right now (keeps the prompt small)
  const lore = []; let budget = 1600; const add = (s) => { if (budget - s.length < 0) return; lore.push(s); budget -= s.length; };
  for (const r of w.regions || []) if (r.name === here || hit(txt, [r.name.toLowerCase()])) add(`• ${r.name}${r.name === here ? ' (you are here)' : ''}: ${r.desc || ''}${r.landmark ? ' Landmark: ' + r.landmark + '.' : ''}${r.rumor ? ' Rumor: ' + r.rumor : ''}${r.secret ? ' [GM secret, reveal only if earned: ' + r.secret + ']' : ''}`);
  for (const f of w.factions || []) if (hit(txt, [f.name.toLowerCase(), (f.leader || '').toLowerCase()])) add(`• ${f.name}: ${f.desc || ''}${f.leader ? ' Leader: ' + f.leader + '.' : ''}${f.wants_player ? ' Wants from outsiders: ' + f.wants_player : ''}${f.secret ? ' [GM secret: ' + f.secret + ']' : ''}`);
  for (const n of w.npcs || []) if ((n.want || n.secret) && hit(txt, [n.name.toLowerCase(), n.name.split(' ')[0].toLowerCase()])) add(`• ${n.name}: ${n.personality || ''}${n.want ? ' Wants: ' + n.want + '.' : ''}${n.secret ? ' [GM secret: ' + n.secret + ']' : ''}`);
  for (const e of w.lorebook || []) if (hit(txt, [e.title.toLowerCase(), ...(e.keys || [])])) add(`• ${e.title}: ${e.text}`);
  return `[World: ${w.name}] ${w.tagline || ''} Tone: ${w.tone || '-'}\nLore: ${(w.lore || '').slice(0, 600)}\n` +
    (ru.magic || ru.tech ? `Rules: magic: ${ru.magic || '-'}; technology: ${ru.tech || '-'}; currency: ${ru.currency || 'gold'}\n` : '') +
    (w.conflict ? `Conflict: ${w.conflict}${stage ? ' Right now: ' + stage : ''}\n` : '') +
    (w.naming ? `Name new people and places in this style: ${w.naming}\n` : '') +
    `Regions: ${(w.regions || []).map(r => r.name).join(', ')} | Factions: ${(w.factions || []).map(f => `${f.name} (${(f.desc || '').slice(0, 60)})`).join('; ')}\n` +
    (people ? `Known people (reuse them, keep them consistent): ${people}\n` : '') +
    (lore.length ? `Relevant lore (use it, don't recite it; secrets only come out through play):\n${lore.join('\n')}` : '');
}
function partyMembers() {   // [{name, card|null, sketch}]
  const w = curWorld();
  return (R().party || []).map(name => { const card = chars.find(c => c.name.toLowerCase() === name.toLowerCase()); const sk = (w?.npcs || []).find(n => n.name.toLowerCase() === name.toLowerCase()); return { name, card: card || npcCard(sk), sketch: sk }; });
}

// ---------- on the go: people introduced by the story ----------
async function worldLearn(j, notes) {
  const w = curWorld(); if (!w) return;
  let changed = false;
  for (const p of (Array.isArray(j.new_people) ? j.new_people : []).slice(0, 3)) {
    const name = String(p?.name || '').trim(); if (name.length < 2 || name.length > 40 || /^(you|player|the |a |an )/i.test(name) || name.toLowerCase() === S.user.toLowerCase()) continue;
    if ((w.npcs || []).some(n => n.name.toLowerCase() === name.toLowerCase()) || isMinor(p)) continue;
    (w.npcs ||= []).push({ name, role: String(p.role || '').slice(0, 40), look: String(p.look || '').slice(0, 80), sketch: true, met: Date.now() }); changed = true;
    notes.push(`👤 New character: ${name}${p.role ? ' (' + p.role + ')' : ''}`);
  }
  const join = String(j.joins_party || '').trim();
  if (join && !(R().party || []).some(x => x.toLowerCase() === join.toLowerCase()) && (w.npcs || []).some(n => n.name.toLowerCase() === join.toLowerCase())) { (R().party ||= []).push(join); notes.push(`🤝 ${join} joins your party`); }
  const leave = String(j.leaves_party || '').trim();
  if (leave && (R().party || []).some(x => x.toLowerCase() === leave.toLowerCase())) { R().party = R().party.filter(x => x.toLowerCase() !== leave.toLowerCase()); notes.push(`👋 ${leave} leaves your party`); }
  if (changed) await putWorld(w);
}

// ---------- roster (👥) ----------
async function openRoster() {
  const w = curWorld();
  if (!w) return sheet('<h3>👥 People</h3><p class="hint">This adventure has no world file. Start a new adventure from a world to track people.</p>');
  const party = new Set((R().party || []).map(x => x.toLowerCase()));
  const row = (n, i) => { const c = npcCard(n), inP = party.has(n.name.toLowerCase());
    return `<div class="stylerow ${inP ? 'on' : ''}"><div class="npcrow">${c?.avatar ? `<img src="${c.avatar}" data-zoom>` : `<div class="ini">${esc(n.name[0])}</div>`}<div><b>${esc(n.name)}</b> <small>${esc(n.role || '')}</small><p class="hint">${esc(n.look || '')}${n.sketch ? ' · sketch' : ' · full character'}</p></div></div>
      <div class="sr"><div class="row wrap end">
        ${n.sketch ? `<button class="primary sm" data-full="${i}">✨ Make full character</button>` : `<button class="ghost sm" data-chat="${i}">💬 Chat 1-on-1</button>${!c?.avatar ? `<button class="ghost sm" data-port="${i}">🎨 Portrait</button>` : ''}`}
        <button class="ghost sm" data-party="${i}">${inP ? 'Leave party' : '🤝 Recruit'}</button></div><small class="hint" id="npcst${i}"></small></div></div>`; };
  sheet(`<h3>👥 People of ${esc(w.name)}</h3><p class="hint">Everyone the story has introduced. Sketches are quick notes; make them full characters (card + portrait) to give them depth, or chat with them 1-on-1.</p>
    <div class="stylelist">${(w.npcs || []).map(row).join('') || '<p class="hint">Nobody yet.</p>'}</div>
    <div class="row"><input id="npcNew" placeholder="Add someone: name, role (e.g. Mira, blacksmith's daughter)" style="flex:1"><button class="ghost" id="npcAdd">＋ Add</button></div>`);
  const busyBtn = (b, t) => { b.disabled = true; b.textContent = t; };
  document.querySelectorAll('[data-full]').forEach(b => b.onclick = async () => { const i = +b.dataset.full; busyBtn(b, 'Working…');
    try { await makeFullCharacter(w, w.npcs[i], true, (t) => { const s = $('#npcst' + i); if (s) s.textContent = t; }); toast(`✓ ${w.npcs[i].name} is now a full character`); openRoster(); } catch (e) { toast('⚠️ ' + e.message); b.disabled = false; b.textContent = '✨ Make full character'; } });
  document.querySelectorAll('[data-port]').forEach(b => b.onclick = async () => { const i = +b.dataset.port; busyBtn(b, 'Painting…');
    try { await makeFullCharacter(w, w.npcs[i], true, (t) => { const s = $('#npcst' + i); if (s) s.textContent = t; }); openRoster(); } catch (e) { toast('⚠️ ' + e.message); } });
  document.querySelectorAll('[data-party]').forEach(b => b.onclick = () => { const n = w.npcs[+b.dataset.party]; const h = R(); h.party ||= [];
    if (party.has(n.name.toLowerCase())) h.party = h.party.filter(x => x.toLowerCase() !== n.name.toLowerCase());
    else { if (h.party.length >= 3) return toast('Party is full (3 companions)'); h.party.push(n.name); chatState.director = { text: `${n.name} agrees to travel with ${S.user} from now on. Show it briefly.`, keep: false }; }
    saveChat(); renderHud(); openRoster(); });
  document.querySelectorAll('[data-chat]').forEach(b => b.onclick = () => { const c = npcCard(w.npcs[+b.dataset.chat]); if (c) { closeSheet(); openChar(c); } });
  $('#npcAdd').onclick = async () => { const v = $('#npcNew').value.trim(); if (!v) return; const [name, ...role] = v.split(','); (w.npcs ||= []).push({ name: name.trim(), role: role.join(',').trim(), look: '', sketch: true }); await putWorld(w); openRoster(); };
  document.querySelectorAll('#sheet [data-zoom]').forEach(x => x.onclick = () => zoom(x.src, 'IMG'));
}

// ---------- World Builder ----------
function linesToList(t) { return t.split('\n').map(l => l.trim()).filter(Boolean).map(l => { const k = l.indexOf(':'); return k > 0 ? { name: l.slice(0, k).trim(), desc: l.slice(k + 1).trim() } : { name: l, desc: '' }; }); }
const listToLines = (a) => (a || []).map(x => `${x.name}: ${x.desc || ''}`).join('\n');
async function openWorldBuilder(id = null, then = null) {
  const w = id ? await getWorld(id) : { name: '', tagline: '', tone: '', lore: '', regions: [], factions: [], npcs: [], start: { place: '', hook: '' } };
  sheet(`<h3>🌍 ${id ? 'Edit world' : 'Build a world'}</h3>
    <div class="chips">${Object.keys(GENRES).map(g => `<button class="chip" data-genre="${esc(g)}">${esc(g)}</button>`).join('')}</div>
    <label class="glabel">Your idea <small>(a few words is enough, or leave empty for a surprise)</small><textarea id="wbIdea" rows="2" placeholder="e.g. A floating city where magic is rationed and I'm a smuggler of spell-crystals"></textarea></label>
    <div class="row"><button class="primary" id="wbGen">✨ ${id ? 'Regenerate with AI' : 'Generate world'}</button><span class="hint" id="wbSt"></span></div>
    <div id="wbForm" ${id ? '' : 'hidden'}>
      <label class="glabel">Name<input id="wbName"></label>
      <label class="glabel">Tagline<input id="wbTag"></label>
      <label class="glabel">Tone<input id="wbTone"></label>
      <label class="glabel">Lore<textarea id="wbLore" rows="5"></textarea></label>
      <label class="glabel">Regions <small>(one per line: Name: description)</small><textarea id="wbReg" rows="4"></textarea></label>
      <label class="glabel">Factions <small>(one per line: Name: goal and methods)</small><textarea id="wbFac" rows="3"></textarea></label>
      <label class="glabel">Starting place<input id="wbPlace"></label>
      <label class="glabel">Opening hook<textarea id="wbHook" rows="2"></textarea></label>
      <p class="hint" style="margin:8px 0 4px">Key people <small>(more appear automatically as the story goes)</small></p>
      <div id="wbNpcs" class="stylelist"></div>
      <label class="switch"><input type="checkbox" id="wbFull"><span></span> Make them full characters with portraits now (about 1 minute each)</label>
    </div>
    <div class="row end"><button class="ghost" id="wbCancel">Cancel</button><button class="primary" id="wbSave" ${id ? '' : 'disabled'}>💾 Save world</button></div>`);
  let genre = '';
  const fill = () => {
    $('#wbName').value = w.name || ''; $('#wbTag').value = w.tagline || ''; $('#wbTone').value = w.tone || ''; $('#wbLore').value = w.lore || '';
    $('#wbReg').value = listToLines(w.regions); $('#wbFac').value = listToLines(w.factions); $('#wbPlace').value = w.start?.place || ''; $('#wbHook').value = w.start?.hook || '';
    $('#wbNpcs').innerHTML = (w.npcs || []).map((n, i) => `<div class="stylerow"><div style="flex:1"><input data-nn="${i}" value="${esc(n.name)}" style="width:40%"> <input data-nr="${i}" value="${esc(n.role || '')}" placeholder="role" style="width:55%">
      <input data-nl="${i}" value="${esc(n.look || '')}" placeholder="look" style="width:97%;margin-top:4px"></div><div class="sr">${n.sketch === false ? '<span class="pill ok">full</span>' : ''}<button class="ghost sm" data-nx="${i}">✕</button></div></div>`).join('')
      + '<button class="ghost sm" id="wbAddNpc">＋ Add person</button>';
    document.querySelectorAll('[data-nx]').forEach(b => b.onclick = () => { read(); w.npcs.splice(+b.dataset.nx, 1); fill(); });
    $('#wbAddNpc').onclick = () => { read(); w.npcs.push({ name: 'New person', role: '', look: '', sketch: true }); fill(); };
    $('#wbForm').hidden = false; $('#wbSave').disabled = false;
  };
  const read = () => {
    if ($('#wbForm').hidden) return;
    Object.assign(w, { name: $('#wbName').value.trim(), tagline: $('#wbTag').value.trim(), tone: $('#wbTone').value.trim(), lore: $('#wbLore').value.trim(),
      regions: linesToList($('#wbReg').value), factions: linesToList($('#wbFac').value), start: { place: $('#wbPlace').value.trim(), hook: $('#wbHook').value.trim() } });
    (w.npcs || []).forEach((n, i) => { const g = (a) => document.querySelector(`[data-${a}="${i}"]`)?.value?.trim(); n.name = g('nn') || n.name; n.role = g('nr') ?? n.role; n.look = g('nl') ?? n.look; });
  };
  if (id) fill();
  document.querySelectorAll('[data-genre]').forEach(b => b.onclick = () => { genre = b.dataset.genre; document.querySelectorAll('[data-genre]').forEach(x => x.classList.toggle('on', x === b)); });
  $('#wbGen').onclick = async () => {
    const b = $('#wbGen'); b.disabled = true; $('#wbSt').textContent = 'Dreaming up a world… (~20 s)';
    try { const g = await aiWorld($('#wbIdea').value.trim(), genre);
      Object.assign(w, worldExtras(g), { name: g.name || 'Unnamed world', tagline: g.tagline || '', tone: g.tone || '', lore: g.lore || '', regions: g.regions || [], factions: g.factions || [], start: g.start || {},
        npcs: [...(w.npcs || []).filter(n => n.sketch === false), ...(g.npcs || []).map(n => ({ ...n, sketch: true }))], genre });
      fill(); $('#wbSt').textContent = 'Edit anything you like, then save.'; }
    catch (e) { $('#wbSt').textContent = '⚠️ ' + e.message + ' · try again'; }
    b.disabled = false;
  };
  $('#wbCancel').onclick = closeSheet;
  $('#wbSave').onclick = async () => {
    read(); if (!w.name) return toast('Give the world a name');
    const b = $('#wbSave'); b.disabled = true; b.textContent = 'Saving…'; await putWorld(w);
    if ($('#wbFull').checked) {
      const todo = w.npcs.filter(n => n.sketch !== false);
      for (let i = 0; i < todo.length; i++) { $('#wbSt').textContent = ''; b.textContent = `Creating ${todo[i].name} (${i + 1}/${todo.length})…`; try { await makeFullCharacter(w, todo[i], true); } catch (e) { toast(`⚠️ ${todo[i].name}: ${e.message}`); } }
    }
    toast(`🌍 ${w.name} saved`); closeSheet(); await listWorlds(); if (then) then(w.id); else openAdventureSheet(w.id);
  };
}

// ---------- "Who are you?" (used by new adventures and the Story Studio) ----------
// stats from the player's own words (code), when the model does not set them
function statsFromWords(t) {
  t = String(t).toLowerCase(); const st = { STR: 10, DEX: 10, INT: 10, CHA: 10 }, hit = (re) => (t.match(re) || []).length;
  st.DEX += 2 * hit(/agil|speed|fast|quick|nimble|stealth|assassin|dodge|blade|sword|katana|dagger/g);
  st.INT += 2 * hit(/magic|arcane|spell|mana|sorcer|forbidden|cosmic|space|time|rune|scholar|genius|smart/g);
  st.STR += 2 * hit(/strong|strength|brute|tank|heavy|axe|hammer|muscle|giant/g);
  st.CHA += 2 * hit(/charm|charis|talkative|leader|persua|popular|flirt|smooth/g) - 3 * hit(/cold|emotionless|not talk|quiet|silent|loner|unsocial|aloof/g);
  if (/high.?level|s.?rank|strongest|legend|veteran|elite/.test(t)) { st.DEX += 1; st.INT += 1; }
  return st;   // normRole clamps to 8-16 and the point budget
}
async function aiRoles(w, who, n) {   // used by the role picker and AFK mode
  const j = await strictJSON('You design player characters for a mature text RPG. The player is an adult. One JSON object only. Never use double quotes inside strings.',
      `World: ${w.name}. ${w.tagline || ''}\nLore: ${(w.lore || '').slice(0, 600)}\nMagic: ${w.rules?.magic || '-'} Tech: ${w.rules?.tech || '-'}\nConflict: ${w.conflict || '-'}\nFactions: ${(w.factions || []).map(f => f.name).join(', ')}\nStart: ${w.start?.region || ''}. ${w.start?.hook || ''}\n` +
      (who ? `The player describes his character: ${who}\nTurn exactly that into ${n === 1 ? 'one character' : n + ' variations'}. Keep EVERY detail he wrote (rank, attitude, habits, reputation, fighting style, powers, secrets) in the fitting fields below; only fill gaps, never soften or drop anything.\nRules: his rank and power stay exactly as strong as he says (never demote him or invent a downfall, injury or hiatus he did not mention). Whatever he calls secret or hidden goes in \"secret\" with the same meaning (do not invent a different secret). Stats follow his description (agility or speed -> DEX high, magic -> INT high, strength -> STR high, cold, quiet or unsocial -> CHA low).\n` : `Suggest ${n} very different roles a newcomer could play in THIS world (not generic warrior/rogue/mage; use the world's own jobs, sects, trades and outcasts).\n`) +
      `Return {"roles":[{"name":"what people call him: a job or title, 2-4 words, e.g. Freelance Exorcist, Disgraced Knight (not a poetic phrase)","concept":"2-3 sentences: who he is, a past, a reason to be in this story","personality":"how he acts, talks and treats people","reputation":"how others see him, who knows him and who does not","abilities":"fighting style, weapon, powers","secret":"what he hides, or empty","main":"STR|DEX|INT|CHA","stats":{"STR":10,"DEX":10,"INT":10,"CHA":10},` +
      `"move":{"name":"signature move name","kind":"strike|precise|blast|sway","stat":"STR|DEX|INT","desc":"what it looks like, few words"},"weapon":{"name":"","bonus":1},"armor":{"name":"","bonus":0},"items":["1-2 personal items"]}]}\n` +
      `Stats 8-16 each, total ${STAT_BUDGET}. Kinds: strike = heavy blow, precise = quick or hidden attack, blast = magic/tech/explosive, sway = words and charm. Weapon bonus 1-3, armor 0-2.`, n === 1 ? 900 : 1600, 0.85, j => Array.isArray(j.roles) && j.roles.length);
  return j.roles.map(r => { const st = r.stats || {}, flat = new Set(STATS4.map(k => +st[k] || 10)).size <= 1;
    return normRole({ ...r, stats: who && flat ? statsFromWords(who) : st, words: who || '' }); });   // the AI left stats flat: read them from his words
}
function rolePicker(px, getWorld, initial = null) {
  let role = initial ? normRole({ ...initial, stats: initial.st, weapon: initial.gear?.[0], armor: initial.gear?.[1], move: { ...initial.move, name: initial.move?.n } }) : null, ideas = role ? [role] : [];
  const $p = (id) => $('#' + px + id);
  const html = `<label class="glabel">Who are you?<textarea id="${px}Who" rows="2" placeholder="Describe yourself in your own words, e.g. an exiled sect disciple who fights with a chain-whip and owes money to the wrong people. Or leave it empty and ask for ideas."></textarea></label>
    <div class="row wrap"><button class="ghost sm" id="${px}Ideas">✨ Suggest roles for this world</button><button class="ghost sm" id="${px}Build">🧍 Build from my words</button><span class="hint" id="${px}RSt"></span></div>
    <div id="${px}Roles" class="stylelist"></div><div id="${px}RoleEd"></div>`;
  const status = (t) => { const e = $p('RSt'); if (e) e.textContent = t; };
  const showIdeas = () => { $p('Roles').innerHTML = ideas.map((r, i) => `<div class="stylerow ${role === r ? 'on' : ''}" data-${px}ri="${i}" style="cursor:pointer"><div><b>${esc(r.name)}</b> <small>✨ ${esc(r.move.n)}</small><p class="hint">${esc(r.concept)}</p></div></div>`).join('');
    document.querySelectorAll(`[data-${px}ri]`).forEach(x => x.onclick = () => { role = ideas[+x.getAttribute(`data-${px}ri`)]; showIdeas(); editor(); }); };
  const editor = () => { const el = $p('RoleEd'); if (!role) { el.innerHTML = ''; return; }
    const v = (k) => $p('_' + k);
    el.innerHTML = `<div class="panel" style="margin-top:8px"><h2>// YOU <small>edit anything</small></h2>
      <label class="glabel">Role<input id="${px}_name" value="${esc(role.name)}"></label>
      <label class="glabel">Who you are<textarea id="${px}_concept" rows="3">${esc(role.concept)}</textarea></label>
      <label class="glabel">Personality<textarea id="${px}_pers" rows="2" placeholder="how you act and talk">${esc(role.personality || '')}</textarea></label>
      <label class="glabel">Reputation<textarea id="${px}_rep" rows="2" placeholder="who knows you, how they see you">${esc(role.reputation || '')}</textarea></label>
      <label class="glabel">Fighting style and powers<textarea id="${px}_abil" rows="2">${esc(role.abilities || '')}</textarea></label>
      <label class="glabel">Secret <small class="hint">hidden from everyone until you use it</small><textarea id="${px}_sec" rows="2">${esc(role.secret || '')}</textarea></label>
      <label class="glabel">Your own words <small class="hint">always given to the writers as you wrote them</small><textarea id="${px}_words" rows="3">${esc(role.words || '')}</textarea></label>
      <div class="row wrap">${STATS4.map(k => `<label class="glabel" style="flex:1;min-width:60px">${k}<input id="${px}_s${k}" type="number" min="8" max="16" value="${role.st[k]}"></label>`).join('')}</div>
      <p class="hint" id="${px}_left"></p>
      <div class="row wrap"><label class="glabel" style="flex:2;min-width:140px">Signature move<input id="${px}_mv" value="${esc(role.move.n)}"></label>
        <label class="glabel" style="flex:2;min-width:140px">Works like<select id="${px}_kind">${Object.entries(MOVE_KINDS).map(([k, t]) => `<option value="${k}" ${k === role.move.kind ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
        <label class="glabel" style="flex:1;min-width:70px">Uses<select id="${px}_stat">${['STR', 'DEX', 'INT'].map(k => `<option ${k === role.move.stat ? 'selected' : ''}>${k}</option>`).join('')}</select></label></div>
      <div class="row wrap"><label class="glabel" style="flex:2;min-width:140px">Weapon<input id="${px}_w" value="${esc(role.gear[0].n)}"></label><label class="glabel" style="flex:1;min-width:60px">+<input id="${px}_wv" type="number" min="1" max="3" value="${role.gear[0].v}"></label>
        <label class="glabel" style="flex:2;min-width:140px">Armor / clothes<input id="${px}_a" value="${esc(role.gear[1].n)}"></label><label class="glabel" style="flex:1;min-width:60px">+<input id="${px}_av" type="number" min="0" max="2" value="${role.gear[1].v}"></label></div>
      <label class="glabel">Personal items<input id="${px}_items" value="${esc(role.items.join(', '))}" placeholder="up to 2, comma separated"></label></div>`;
    const upd = () => { const l = STAT_BUDGET - STATS4.reduce((a, k) => a + (+v('s' + k).value || 0), 0); v('left').textContent = `${l >= 0 ? l + ' point(s) left' : -l + ' point(s) over the limit, the extra will be trimmed'} · stats 8-16, ${STAT_BUDGET} total · HP ${roleHp({ STR: +v('sSTR').value })}`; };
    STATS4.forEach(k => v('s' + k).oninput = upd); upd(); };
  const read = () => { if (!role || !$p('_name')) return role; const v = (k) => $p('_' + k), st = {}; STATS4.forEach(k => st[k] = +v('s' + k).value);
    return normRole({ name: v('name').value.trim(), concept: v('concept').value.trim(), stats: st, main: role.atk, move: { name: v('mv').value.trim(), kind: v('kind').value, stat: v('stat').value, desc: role.move.desc },
      weapon: { name: v('w').value.trim(), bonus: +v('wv').value }, armor: { name: v('a').value.trim(), bonus: +v('av').value }, items: v('items').value.split(',').map(x => x.trim()),
      personality: v('pers').value.trim(), reputation: v('rep').value.trim(), abilities: v('abil').value.trim(), secret: v('sec').value.trim(), words: v('words').value.trim() }); };
  const gen = async (n) => { const w = getWorld(); if (!w) { toast('Pick a world first'); return []; }
    const who = $p('Who').value.trim(); status(who ? 'Building your character…' : 'Thinking of roles that fit this world…');
    const j = { roles: await aiRoles(w, who, n) };
    status(''); return j.roles; };
  const bind = () => {
    $p('Ideas').onclick = async () => { const b = $p('Ideas'); b.disabled = true; try { ideas = await gen(3); role = ideas[0] || null; showIdeas(); editor(); } catch (e) { status('⚠️ ' + e.message); } b.disabled = false; };
    $p('Build').onclick = async () => { if (!$p('Who').value.trim()) return toast('Write a few words about your character first'); const b = $p('Build'); b.disabled = true;
      try { ideas = await gen(1); role = ideas[0] || null; showIdeas(); editor(); } catch (e) { status('⚠️ ' + e.message); } b.disabled = false; };
    if (role) { showIdeas(); editor(); }
  };
  const get = async () => { if (!role) { ideas = await gen(1); role = ideas[0]; if (!role) throw new Error('could not create your character'); showIdeas(); editor(); } return read(); };
  return { html, bind, get, read, status, has: () => !!role };
}

// ---------- New adventure (choose a world) ----------
async function openAdventureSheet(worldId = null) {
  await listWorlds();
  const w = worldId ? await getWorld(worldId) : null;
  const solo = chars.filter(c => !isGroup(c) && !isAdventureCard(c));
  const people = w ? (w.npcs || []).filter(n => n.file && typeof JADE !== 'undefined' && JADE.unlocked.has(n.file)) : [];   // only characters you have warped can join
  const sel = new Set();
  const RP = rolePicker('adv', () => w);
  sheet(`<h3>⚔ New adventure</h3>
    <label class="glabel">World<select id="advWorld"><option value="">— pick a world —</option>${WORLDS.map(x => `<option value="${x.id}" ${x.id === worldId ? 'selected' : ''}>${esc(x.name)} · ${x.npcs} people</option>`).join('')}<option value="__new">🌍 Build a new world…</option><option value="__quick">⚡ Quick start (no world file)</option></select></label>
    ${w ? `<p class="hint"><b>${esc(w.tagline || '')}</b> ${esc((w.lore || '').slice(0, 220))}… <a href="#" id="advEditW">edit world</a></p>` : ''}
    <label class="glabel">Difficulty<select id="advDiff">${Object.entries(RPG_DIFF).map(([k, v]) => `<option value="${k}" ${k === (w?.rules?.diff || 'normal') ? 'selected' : ''}>${v.name}: ${v.desc}</option>`).join('')}</select></label>
    ${RP.html}
    <p class="hint" style="margin-bottom:4px">Start with companions (optional, up to 2) — more can join during the story</p>
    <div class="gpick">${people.map(n => { const c = npcCard(n); return `<button class="gpc" data-ap="${esc(n.name)}">${c ? avatarHtml(c) : `<div class="ini">${esc(n.name[0])}</div>`}<b>${esc(n.name)}</b><small>${esc(n.role || '')}</small></button>`; }).join('')}
      ${solo.filter(c => !c.data?.extensions?.nightdeck?.world).map(c => `<button class="gpc" data-ap="${esc(c.name)}">${avatarHtml(c)}<b>${esc(c.name)}</b><small>guest</small></button>`).join('')}</div>
    <div class="row end"><button class="ghost" id="advCancel">Cancel</button><button class="primary" id="advGo" ${w || !WORLDS.length ? '' : ''}>Start adventure</button></div>`);
  $('#advWorld').onchange = () => { const v = $('#advWorld').value; if (v === '__new') openWorldBuilder(null); else if (v === '__quick' || !v) { if (v === '__quick') quickAdventure(); } else openAdventureSheet(v); };
  const ew = $('#advEditW'); if (ew) ew.onclick = (e) => { e.preventDefault(); openWorldBuilder(w.id); };
  document.querySelectorAll('[data-ap]').forEach(b => b.onclick = () => { const f = b.dataset.ap; if (sel.has(f)) sel.delete(f); else if (sel.size < 2) sel.add(f); b.classList.toggle('on', sel.has(f)); });
  $('#advCancel').onclick = closeSheet;
  RP.bind();
  $('#advGo').onclick = async () => {
    if (!w) return toast('Pick or build a world first');
    const b = $('#advGo'); b.disabled = true;
    b.textContent = 'Creating your character…'; let me; try { me = await RP.get(); } catch (e) { b.disabled = false; b.textContent = 'Start adventure'; return RP.status('⚠️ ' + e.message); }
    const diff = $('#advDiff').value, party = [...sel]; b.textContent = 'Writing the opening…';
    const startMin = 7 * 60 + Math.floor(Math.random() * 600), seasonOff = Math.floor(Math.random() * 120), when = `${hhmm(startMin)}, ${period(startMin)[1]}, ${SEASONS[Math.floor(seasonOff / 30) % 4]}`;
    // guests from outside the world join the roster as known people
    for (const name of party) if (!(w.npcs || []).some(n => n.name === name)) { const c = chars.find(x => x.name === name); (w.npcs ||= []).push({ name, role: 'companion from afar', look: (c?.data?.extensions?.nightdeck?.image_tags || '').slice(0, 80), file: c?.file, sketch: false }); }
    await putWorld(w);
    let opening = '';
    try { opening = await llmOnce('You are the Game Master of a text RPG. Write vivid, concise openings in second person, present tense.',
      `World: ${w.name}. ${w.tagline}\nLore: ${(w.lore || '').slice(0, 500)}\nStart: ${w.start?.region || w.start?.place || ''}. ${w.start?.hook || ''}\nTime: ${when}.\nPlayer: ${S.user}, ${me.name}. ${typeof roleText === 'function' ? roleText(me) : me.concept}${party.length ? ' Companions: ' + party.join(', ') + '.' : ''}\nWrite the opening scene in 2 short paragraphs and end with a hook and a choice. No tags.`, 300, 0.9); } catch (e) {}
    const file = 'Adventure_' + Date.now().toString(36) + '.json';
    const card = { spec: 'chara_card_v2', spec_version: '2.0', data: { name: `${w.name} · ${me.name}`, description: w.tagline || w.name, personality: '', scenario: w.lore || '', first_mes: opening.trim() || `*${w.start?.hook || 'Your adventure begins.'}*`, tags: ['adventure', 'rpg'],
      extensions: { nightdeck: { rpg: { world: w.id, setting: `${w.name}: ${w.tagline}`, role: me, diff, companions: party, startMin, seasonOff } } } } };
    await fetch('/api/characters?file=' + encodeURIComponent(file), { method: 'POST', body: JSON.stringify(card) });
    closeSheet(); await loadChars(); const c = chars.find(x => x.file === file); if (c) openChar(c);
  };
}
function quickAdventure() {   // old one-click setup with preset settings
  sheet(`<h3>⚡ Quick adventure</h3><label class="glabel">World<select id="qaSet">${Object.entries(SETTINGS).map(([k, v]) => `<option value="${k}">${esc(v.slice(0, 70))}…</option>`).join('')}</select></label>
    <p class="hint">Builds a full world from the preset, then lets you choose who you are.</p>
    <div class="row end"><button class="ghost" id="qaCancel">Cancel</button><button class="primary" id="qaGo">Start</button></div>`);
  $('#qaCancel').onclick = closeSheet;
  $('#qaGo').onclick = async () => {   // build a world file from the preset so people get tracked too
    const b = $('#qaGo'); b.disabled = true; b.textContent = 'Building…';
    try { const g = await aiWorld(SETTINGS[$('#qaSet').value], ''); const w = await putWorld({ ...worldExtras(g), name: g.name, tagline: g.tagline, tone: g.tone, lore: g.lore, rules: g.rules, regions: g.regions || [], factions: g.factions || [], start: g.start || {}, npcs: (g.npcs || []).map(n => ({ ...n, sketch: true })) });
      await listWorlds(); openAdventureSheet(w.id); }
    catch (e) { toast('⚠️ ' + e.message); b.disabled = false; b.textContent = 'Start'; }
  };
}

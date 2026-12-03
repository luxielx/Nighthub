// NIGHTDECK Story Room: a background "writers' room" that turns a story baseline into a full, checked story bible,
// then paints its assets. Runs on the server (survives the phone sleeping), saves after every step (resumes after a crash),
// waits while the player is chatting, and reports spoiler-free progress.
//
// Roles (all the same local model, one narrow job per call):
//   Writer (creative)  ->  Critic (strict, checklist + scores)  ->  Writer revises  ... until it passes or 3 rounds
// Stages: concept -> outline -> cast -> foes -> episodes (one by one) -> table read -> assets
const fs = require('fs');
const path = require('path');

module.exports = function storyRoom(ctx) {
  const { ROOT, CFG, req, ensure, svc, addJob, jobs, saveCard, log, sleep, safe, CHARS } = ctx;
  const DIR = path.join(ROOT, 'data', 'stories'); fs.mkdirSync(DIR, { recursive: true });
  const WDIR = path.join(ROOT, 'data', 'worlds');
  const file = (id) => path.join(DIR, safe(id) + '.json');
  const load = (id) => { try { return JSON.parse(fs.readFileSync(file(id), 'utf8')); } catch (e) { return null; } };
  const DELETED = new Set();   // a story deleted while its job was still running must not be written back
  const save = (s) => { if (DELETED.has(s.id)) return; s.updated = Date.now(); fs.writeFileSync(file(s.id), JSON.stringify(s)); };
  const loadWorld = (id) => { try { return JSON.parse(fs.readFileSync(path.join(WDIR, safe(id) + '.json'), 'utf8')); } catch (e) { return null; } };

  // ---------------- the model ----------------
  let lastUserLLM = 0;                       // set by the /kobold proxy: the player is chatting
  const userBusy = () => Date.now() - lastUserLLM < 50e3;
  const chatWait = () => `Waiting for your chat to go quiet (resumes in ~${Math.max(5, Math.ceil((50e3 - (Date.now() - lastUserLLM)) / 1000))} s)`;
  let lastEnd = 0, inCall = false;   // inCall: a writers' room step is running on the model right now (your request goes right after it)
  async function llm(system, user, max = 800, temp = 0.8) {
    const role = system === CRITIC ? 'critic' : 'writer';
    if (role === 'critic') max += 2500;   // a reasoning critic thinks before it answers
    for (;;) {   // retried when you start chatting mid-way: the answer would come from the wrong model
      for (;;) {
        if (cur?.stop) throw Object.assign(new Error('paused'), { pause: true });
        if (cur?.yieldTo && cur.yieldTo !== cur.id) throw Object.assign(new Error('yield'), { pause: true, yield: true });
        const imagesBusy = [...jobs.values()].some(j => !j.finishedAt && !j.storyRoom);
        if (ctx.queuePaused?.()) { setLabel(cur, '⏸ Paused (whole queue)'); await sleep(3000); continue; }
        if (ctx.lqAhead?.()) { setLabel(cur, 'Waiting: AI work you moved up goes first'); await sleep(2000); continue; }
        const swapWait = userBusy() && ctx.brainIs && !ctx.brainIs(role);   // only wait out your chat when this step needs a different model (saves swapping back and forth)
        if (!swapWait && !imagesBusy) break;
        setLabel(cur, swapWait ? chatWait() : 'Waiting: a picture is being made'); await sleep(swapWait ? 3000 : 5000);
      }
      if (ctx.silent?.()) { setLabel(cur, `🌙 Silent mode: next step in ${ctx.silent().gap} s`); if (ctx.silent().vram && svc.kobold.state === 'running' && !userBusy()) await ctx.stop('kobold', 'silent mode').catch(() => {}); await ctx.silentGap(); if (cur?.stop || ctx.queuePaused?.()) continue; }
      if (ctx.storyBrain) await ctx.storyBrain(role);   // writer and critic are different models when you picked them (only while you are not chatting)
      if (!(await ensure('kobold', 'story room'))) {   // usually the GPU is still busy letting go of pictures: wait and try again before giving up
        startFails = (startFails || 0) + 1;
        if (startFails > 5) { startFails = 0; throw new Error('The chat AI could not start'); }
        setLabel(cur, `Waiting for the GPU to free up (try ${startFails} of 5)`); log(`Writers' room: chat AI did not start, retrying in 60 s (${startFails}/5)`);
        await sleep(60e3); continue;
      }
      startFails = 0;
      if (ctx.lqAhead?.() || (ctx.brainIs && !ctx.brainIs(role))) continue;   // your request got in line meanwhile: it goes first
      const wait = lastEnd + (CFG.gpuSafe !== false ? 2500 : 600) - Date.now(); if (wait > 0) await sleep(wait);
      let out;
      inCall = true;
      try {
        const r = await req(CFG.kobold.port, '/v1/chat/completions', { method: 'POST', timeout: 600e3,
          body: { messages: [{ role: 'system', content: system }, { role: 'user', content: user }], max_tokens: max, temperature: temp } });
        if (r.status >= 400) throw new Error('chat AI error ' + r.status);
        out = String(r.json?.choices?.[0]?.message?.content || '').replace(/<think>[\s\S]*?<\/think>/g, '').replace(/<think>[\s\S]*$/, '').trim();
      } catch (e) { if (ctx.brainIs && !ctx.brainIs(role)) continue; throw e; }   // the model was swapped under it: redo it
      finally { lastEnd = Date.now(); inCall = false; }
      if (ctx.brainIs && !ctx.brainIs(role)) { log(`Writers' room: model changed during the ${role} step, redoing it`); continue; }
      return out;
    }
  }
  function looseJSON(t) {   // same repair as the browser: stray quotes, missing commas, cut-off endings
    let x = String(t).replace(/```(json)?/g, '').replace(/[“”]/g, '"').replace(/[‘’]/g, "'");
    const i = x.indexOf('{'); if (i < 0) throw new Error('no JSON'); x = x.slice(i);
    const tryP = (y) => { try { return JSON.parse(y); } catch (e) { return null; } };
    let j = tryP(x.slice(0, x.lastIndexOf('}') + 1)); if (j) return j;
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
    throw new Error('broken JSON');
  }
  async function askJSON(system, user, max, temp, check, tries = 3) {
    let last;
    for (let i = 0; i < tries; i++) {
      try { const j = looseJSON(await llm(system, user, max, i ? Math.max(0.5, temp - 0.15 * i) : temp)); if (check(j)) return j; last = new Error('incomplete answer'); }
      catch (e) { if (e.pause) throw e; last = e; if (/JSON/.test(e.message)) max = Math.min(4000, Math.round(max * 1.6)); }
      if (last?.message === 'incomplete answer') max = Math.min(4000, Math.round(max * 1.4));   // a cut-off answer can also parse but miss fields   // cut off: give the next try more room
    }
    throw last;
  }

  // ---------------- shared prompt pieces ----------------
  const NOQ = 'Output ONE valid JSON object only, no other text. Never use double quotes inside strings.';
  const ADULTS = 'Every character is an adult (18+); never include children or teenagers.';
  const CLICHE = 'Avoid generic AI names (Eldoria, Aetheria, Shadowfall, Elara, Lyra, Kael, Seraphina, Thorne, Vex, Aria, Zephyr, Nyx) and stock phrases (a shiver down the spine, eyes like pools, a dance of shadows, little did they know, the air was thick with tension).';
  const WRITER = `You are the head writer of an anime-style interactive story (think a gripping Korean webnovel or a seasonal anime). The player is the protagonist and has full freedom; the plot is a plan the world steers toward, never a script that forces the player. In the plan NEVER decide what the protagonist does, says, feels or chooses: describe situations, pressures, other people's actions and the dilemmas he faces. ${ADULTS} ${CLICHE} ${NOQ}`;
  const CRITIC = `You are a strict story editor. You are hard to impress: scores of 5 are rare. You must point at concrete problems and give concrete fixes. Judge: does it make sense, is it interesting, does the player have real choices, is it consistent. Quote the exact words that show each problem. Calibrate: 5 = nothing to improve; any real issue caps that criterion at 3; vague praise is worthless. ${NOQ}`;
  const MINOR_RE = /\b(child|children|kid|kids|toddler|infant|baby|teen|teenage|teenager|minor|schoolgirl|schoolboy|little (girl|boy)|loli|shota)\b|\b(1[0-7]|[1-9])[- ]?(years?|yo)[- ]?old\b/i;
  const BAD_NAMES = /\b(Eldoria|Aetheria|Shadowfall|Elara|Lyra|Kael|Seraphina|Thorne|Vex|Aria|Zephyr|Nyx|Kaelen)\b/;

  function worldBrief(w) {
    if (!w) return 'World: (none)';
    const ru = w.rules || {};
    return `WORLD: ${w.name}. ${w.tagline || ''}\nTone: ${w.tone || '-'} | Naming: ${w.naming || '-'}\nLore: ${(w.lore || '').slice(0, 700)}\n` +
      `Magic: ${ru.magic || '-'} | Tech: ${ru.tech || '-'} | Money: ${ru.currency || 'gold'}\nConflict: ${w.conflict || '-'}\n` +
      `Regions: ${(w.regions || []).map(r => `${r.name} (${r.kind}, danger ${r.danger || 0})`).join('; ')}\n` +
      `Factions: ${(w.factions || []).map(f => `${f.name}: ${(f.desc || '').slice(0, 80)}`).join(' | ')}\n` +
      `Known people: ${(w.npcs || []).slice(0, 12).map(n => `${n.name} (${n.role || ''})`).join(', ')}`;
  }
  const hero = (s) => { const p = s.protagonist || {}, r = p.role || {};   // everything the player said about himself; the writers must keep it
    return `PROTAGONIST (the player; respect every detail, never contradict it, never decide his actions): ${p.name || 'the player'}, ${r.name || ''}. ${r.concept || ''}` +
      `${r.personality ? ' Personality: ' + r.personality + '.' : ''}${r.reputation ? ' Reputation: ' + r.reputation + '.' : ''}${r.abilities ? ' Fighting style and powers: ' + r.abilities + '.' : ''}` +
      `${r.secret ? ' Secret (hidden from everyone, a reveal for later episodes): ' + r.secret + '.' : ''}${r.words ? ' In his own words: ' + r.words : ''}${p.past ? ' Past: ' + p.past : ''}`; };
  // the player's own distinctive words (powers, reputation...): a cast member who shares several of them is a copy of him
  const HSTOP = new Set('about after again against being their there these those which while would could should other people never always level hunter hunters woman women girls young older still often sometimes really their because rather enjoy taking known knows newbie lower doesnt money focus issue party meet anyone interesting style using magic fighting space time'.split(' '));
  const heroWords = (s) => { const r = s.protagonist?.role || {}; return [...new Set(`${r.name || ''} ${r.concept || ''} ${r.reputation || ''} ${r.abilities || ''} ${r.words || ''}`.toLowerCase().match(/[a-z][a-z-]{4,}/g) || [])].filter(w => !HSTOP.has(w)); };
  const heroLike = (s, text) => { const hw = heroWords(s); if (hw.length < 3) return []; const t = String(text || '').toLowerCase(); return hw.filter(w => new RegExp('\\b' + w.replace(/-/g, '\\-') + '\\b').test(t)); };
  const baseBrief = (s) => `STORY BASELINE (approved by the player, keep it):\nTitle: ${s.title}\nLogline: ${s.logline}\nPremise: ${s.premise}\nCentral question: ${s.question || '-'}\nTone: ${s.tone || '-'}\n` +
    `Acts: ${(s.acts || []).map((a, i) => `${i + 1}. ${a}`).join(' ')}\nMain cast idea: ${(s.cast || []).map(c => `${c.name} (${c.role}): ${c.hook}`).join('; ')}\nLength: ${s.episodes} episodes`;
  const conceptBrief = (b) => b.concept ? `CONCEPT: ${b.concept.logline || ''} Theme: ${b.concept.theme || ''}. Antagonist: ${b.concept.antagonist?.name || '-'} wants ${b.concept.antagonist?.want || '-'}. ` +
    `Mysteries: ${(b.concept.mysteries || []).map(m => `${m.secret} (reveal ~ep ${m.reveal_ep})`).join('; ')}. Endings: ${(b.concept.endings || []).map(e => e.name).join(' / ')}. Voice: ${b.concept.voice || ''}` : '';
  const outlineBrief = (b, upto = 99) => (b.outline || []).filter(e => e.n <= upto).map(e => `Ep${e.n} "${e.title}" [${e.location || '?'}]: ${e.summary}`).join('\n');

  // ---------------- progress (spoiler-free) ----------------
  let cur = null;                // the running job { id, stop }
  const STAGES = ['concept', 'outline', 'cast', 'foes', 'episodes', 'tableread', 'artdir', 'assets', 'done'];
  const STAGE_NAME = { concept: 'Concept', outline: 'Season outline', cast: 'Cast', foes: 'Enemies & bosses', episodes: 'Episodes', tableread: 'Table read', artdir: 'Art direction', assets: 'Art', done: 'Done' };
  function setLabel(job, label) { if (!job) return; const s = load(job.id); if (!s) return; s.progress = { ...(s.progress || {}), label }; save(s); }
  function note(s, msg, score) { s.log = [...(s.log || []).slice(-80), { t: Date.now(), msg, score }]; s.progress = { ...(s.progress || {}), label: msg }; save(s); }
  function pct(s) {
    const st = s.job?.stage || 'concept', i = STAGES.indexOf(st), N = s.episodes || 6;
    const w = { concept: 3, outline: 5, cast: 14, foes: 3, episodes: 40, tableread: 4, artdir: 1, assets: 30 };
    let p = 0; for (const k of STAGES.slice(0, i)) p += w[k] || 0;
    if (st === 'episodes') p += 46 * ((s.bible?.episodes || []).filter(e => e?.approved).length / N);
    if (st === 'assets') { const a = s.assets?.queue || []; p += 25 * (a.length ? a.filter(x => x.done).length / a.length : 0); }
    if (st === 'cast') p += 10 * ((s.bible?.cast || []).filter(c => c.approved).length / Math.max(1, (s.bible?.cast || []).length || 6));
    return Math.min(100, Math.round(p));
  }

  // ---------------- critic loop ----------------
  // draft(): returns object · review(obj): {scores, issues} · revise(obj, issues): returns object
  // the critic only sends a draft back for problems that really hurt it, and stops when rewrites stop helping
  async function loop(s, what, draft, review, revise, extraChecks = () => []) {
    let obj = await draft(); let best = null, prev = null;
    for (let round = 1; round <= 3; round++) {
      const codeIssues = extraChecks(obj);
      let r = null;
      for (let t = 0; t < 2 && !r; t++) {   // an unreadable critic answer is asked again, never scored as 3.5
        try { const x = await review(obj); if (Object.values(x?.scores || {}).some(v => parseFloat(v) >= 1)) r = x; } catch (e) { if (e.pause) throw e; }
      }
      if (!r) { note(s, `${what}: the critic could not give a usable review, keeping the draft`); return { obj: best?.obj || obj, score: best?.avg ?? null }; }
      const sc = Object.values(r.scores || {}).map(v => parseFloat(v)).filter(n => n >= 1 && n <= 5);
      const avg = sc.reduce((a, b) => a + b, 0) / sc.length, min = Math.min(...sc);
      const all = [...codeIssues.map(x => ({ problem: x, severity: 'major' })), ...(Array.isArray(r.issues) ? r.issues : [])].filter(x => x && (x.problem || typeof x === 'string'));
      const major = all.filter(x => typeof x === 'string' || !/minor/i.test(x.severity || 'major')).slice(0, 5);
      if (!best || avg > best.avg) best = { obj, avg };
      note(s, `${what}: critic round ${round} · ${avg.toFixed(1)}/5${major.length ? ` · ${major.length} real problem${major.length > 1 ? 's' : ''}` : ' · only small notes'}`, +avg.toFixed(2));
      // pass: nothing major left (small critics rarely score above 4, so a 3.5+ with no real problems is good), or clearly strong
      if (!codeIssues.length && ((!major.length && avg >= 3.3 && min >= 2) || (avg >= 4.2 && min >= 3.5))) return { obj, score: avg };
      if (round > 1 && prev != null && avg <= prev + 0.15 && !codeIssues.length) { note(s, `${what}: rewriting is not improving it, keeping the best version`); return { obj: best.obj, score: best.avg }; }
      if (round === 3) break;
      prev = avg; note(s, `${what}: writer fixing ${major.length} problem${major.length > 1 ? 's' : ''}`);
      try { obj = await revise(obj, major) || obj; } catch (e) { if (e.pause) throw e; }
    }
    return { obj: best.obj, score: best.avg };
  }
  const issueText = (issues) => issues.map((x, i) => typeof x === 'string' ? `${i + 1}. ${x}` : `${i + 1}. [${x.where || 'general'}] ${x.problem}${x.fix ? ' → fix: ' + x.fix : ''}`).join('\n');
  const RUBRIC = (keys) => `Return {"scores":{${keys.map(k => `"${k}":1-5`).join(',')}},"issues":[{"where":"","problem":"","fix":"","severity":"major|minor"}]}. Scores are whole numbers 1-5 (3 = fine, 4 = good, 5 = excellent). List 0-4 issues, most important first. "major" only for problems that really hurt it (contradictions, broken logic, dull or missing stakes, ignores the brief); style nitpicks are "minor". An empty list is fine when it works.`;

  // ---------------- stages ----------------
  async function stConcept(s, w) {
    const ctxt = `${worldBrief(w)}\n\n${hero(s)}\n\n${baseBrief(s)}`;
    const shape = `{"logline":"","theme":"","question":"","voice":"3 short style rules for the narration, which is always second person present tense (you)","antagonist":{"name":"","want":"","method":"","why_sympathetic":""},` +
      `"hero_ties":"how the protagonist's past is woven into the plot","mysteries":[{"secret":"","reveal_ep":1}],"endings":[{"name":"","condition":"what the player must do or choose","outcome":""}],"stakes":"what is lost if the hero fails"}`;
    const { obj } = await loop(s, 'Concept',
      () => askJSON(WRITER, `${ctxt}\n\nDevelop the baseline into a strong story concept. 2-3 mysteries, 2-3 endings that depend on the player's choices. Return ${shape}`, 1100, 0.9, j => j.logline && j.antagonist),
      (o) => askJSON(CRITIC, `${ctxt}\n\nCONCEPT DRAFT:\n${JSON.stringify(o)}\n\nCheck: strong hook, originality, clear stakes, uses the world and the protagonist's past, sympathetic antagonist, endings that really depend on choices. ${RUBRIC(['hook', 'originality', 'stakes', 'world_fit', 'hero_fit'])}`, 700, 0.3, j => j.scores),
      (o, iss) => askJSON(WRITER, `${ctxt}\n\nCONCEPT DRAFT:\n${JSON.stringify(o)}\n\nEDITOR NOTES:\n${issueText(iss)}\n\nRewrite the concept fixing every note. Return the same JSON shape ${shape}`, 1100, 0.85, j => j.logline && j.antagonist),
      (o) => BAD_NAMES.test(JSON.stringify(o)) ? [{ where: 'names', problem: 'uses an overused AI name', fix: 'rename in the style of the world' }] : []);
    s.bible.concept = obj;
  }
  async function stOutline(s, w) {
    const N = s.episodes, ctxt = `${worldBrief(w)}\n\n${hero(s)}\n\n${baseBrief(s)}\n\n${conceptBrief(s.bible)}`;
    const shape = `{"episodes":[{"n":1,"title":"","act":1,"location":"a region of the world","summary":"2 sentences","purpose":"what changes","reveal":"what we learn or none","choice":"the dilemma the protagonist faces, with its options (do not decide it)","cliffhanger":"1 line"}]}`;
    const more = async (eps) => {   // keep asking until the season has all its episodes
      for (let tries = 0; eps.length < N && tries < Math.ceil(N / 4) + 4; tries++) {
        const a = eps.length + 1, b = Math.min(N, a + 4);
        const j = await askJSON(WRITER, `${ctxt}\n\n${eps.length ? 'EPISODES SO FAR:\n' + eps.map(e => `Ep${e.n} "${e.title}": ${e.summary}`).join('\n') + '\n\n' : ''}` +
          `Outline episodes ${a} to ${b} of ${N} (exactly ${b - a + 1} episodes). Act 1 sets up and ends on a turn, act 2 escalates and ends on a dark low point, act 3 resolves toward the endings. Vary the locations. ` +
          `Every episode puts a real dilemma in front of the protagonist (two or more options; do not pick for him). Return ${shape}`,
          Math.min(2800, Math.max(900, 520 * (b - a + 1))), 0.9, j => Array.isArray(j.episodes) && j.episodes.length >= 1);
        j.episodes.filter(e => e?.title || e?.summary).slice(0, b - a + 1).forEach(e => eps.push({ ...e, n: eps.length + 1 }));
      }
      return eps;
    };
    const draft = async () => ({ episodes: await more([]) });
    const { obj } = await loop(s, 'Season outline', draft,
      (o) => askJSON(CRITIC, `${ctxt}\n\nOUTLINE:\n${o.episodes.map(e => `Ep${e.n} [act ${e.act}, ${e.location}] "${e.title}": ${e.summary} Choice: ${e.choice}. Reveal: ${e.reveal}. Cliff: ${e.cliffhanger}`).join('\n')}\n\n` +
        `Check: pacing and escalation, each mystery is set up before its reveal, every episode has a real dilemma (not a decision already made for the protagonist), the plan never decides the protagonist's actions, no repeated episode shapes, endings reachable, cliffhangers make you want the next one. Put the episode number in "where". ${RUBRIC(['pacing', 'escalation', 'payoffs', 'agency', 'variety'])}`, 900, 0.3, j => j.scores),
      async (o, iss) => {   // targeted: rewrite only the episodes the editor named, or all when the note is general
        if (o.episodes.length < N) { o.episodes = await more(o.episodes); return o; }
        const named = new Set(iss.flatMap(x => String(x.where || '').match(/\d+/g) || []).map(Number));
        const ids = named.size ? [...named].filter(n => n >= 1 && n <= N) : o.episodes.map(e => e.n);
        for (let i = 0; i < ids.length; i += 6) {
          const part = ids.slice(i, i + 6);
          const j = await askJSON(WRITER, `${ctxt}\n\nFULL OUTLINE:\n${o.episodes.map(e => `Ep${e.n} "${e.title}": ${e.summary}`).join('\n')}\n\nEDITOR NOTES:\n${issueText(iss)}\n\n` +
            `Rewrite ONLY episodes ${part.join(', ')} to fix the notes, keeping the rest of the season consistent. Return ${shape}`, Math.min(1800, 280 * part.length), 0.85, j => Array.isArray(j.episodes) && j.episodes.length);
          j.episodes.forEach((e, k) => { const n = +e.n || part[k]; const at = o.episodes.findIndex(x => x.n === n); if (at >= 0) o.episodes[at] = { ...o.episodes[at], ...e, n }; });
        }
        return o;
      },
      (o) => o.episodes.length < N ? [{ where: 'outline', problem: `only ${o.episodes.length} of ${N} episodes`, fix: 'complete the season' }] : []);
    s.bible.outline = obj.episodes.slice(0, N);
  }
  const ELEMENTS_DEFAULT = [{ name: 'Flame', icon: '🔥' }, { name: 'Tide', icon: '🌊' }, { name: 'Gale', icon: '🍃' }, { name: 'Stone', icon: '⛰' }, { name: 'Radiance', icon: '✨' }, { name: 'Umbra', icon: '🌑' }];
  const KIT = `"kit":{"element":"one of the world's elements","row":"front|back","class":"striker|guardian|support|mage|sniper","spd":1-10,"hp":1-10,"atk":1-10,"def":1-10,` +
    `"skills":[{"name":"","kind":"damage|aoe|heal|buff|debuff|shield","cd":2-5,"power":1-5,"desc":"what it looks like"}],"passive":{"name":"","desc":"one condition and one effect"}}`;
  async function stCast(s, w) {
    const ctxt = `${worldBrief(w)}\n\n${hero(s)}\n\n${conceptBrief(s.bible)}\n\nOUTLINE:\n${outlineBrief(s.bible)}`;
    s.bible.elements ||= await askJSON(WRITER, `${worldBrief(w)}\n\nName this world's 6 combat elements, flavoured by the world. Four form a cycle (each beats the next), the last two oppose each other. Return {"elements":[{"name":"","icon":"one emoji"}]}`, 300, 0.8,
      j => Array.isArray(j.elements) && j.elements.length >= 6).then(j => j.elements.slice(0, 6)).catch(e => { if (e.pause) throw e; return ELEMENTS_DEFAULT; });
    save(s);
    if (!s.bible.cast?.length) {   // who is in this story
      const j = await askJSON(WRITER, `${ctxt}\n\nBaseline cast: ${(s.cast || []).map(c => c.name + ' (' + c.role + ')').join(', ')}\n\nList every recurring character this season needs (6-10), including the antagonist and the baseline cast, but NOT the protagonist. No two characters may share a name. ` +
        `Mostly women (at least two thirds; the player recruits only women), a few men are fine as rivals or villains, varied ages (all adults). Mark importance: main (big arc, many scenes), supporting, minor. Return {"cast":[{"name":"","gender":"female|male","role":"","importance":"main|supporting|minor","episodes":[1,2],"look":"8-14 words","want":"","secret":""}]}`,
        900, 0.8, j => Array.isArray(j.cast) && j.cast.length >= 3);
      const me = String(s.protagonist?.name || '').toLowerCase(), seen = [];
      const dup = (n) => { const t = n.toLowerCase().split(/\s+/); return seen.some(x => x === t.join(' ') || (t.length === 1 && x.split(/\s+/).includes(t[0])) || (x.split(/\s+/).length === 1 && t.includes(x))); };
      s.bible.cast = j.cast.filter(c => { if (!c?.name || MINOR_RE.test(`${c.role}`) || c.name.toLowerCase() === me || /protagonist|the player/i.test(c.role || '') || dup(c.name)) return false; if (heroLike(s, `${c.role} ${c.hook || ''} ${c.appearance || ''}`).length >= 3) { note(s, `Cast: dropped ${c.name}, a copy of your hero`); return false; } seen.push(c.name.toLowerCase()); return true; }).slice(0, 10);
      save(s);
    }
    const shape = `{"name":"","role":"","age":25,"gender":"","appearance":"2 vivid sentences","image_tags":"15-22 concrete danbooru tags, comma separated: ONE hair color + style, eye color, body, outfit pieces, accessories. No abstract ideas, no pose, no prefixes","look":{${BODY_FIELDS},"hair":"color, length, style","eyes":"","skin":"","face":"face shape, marks","outfit":"concrete pieces","accessories":""},"personality":"incl. a real flaw and a contradiction","speech":"how they talk + one example line",` +
      `"want":"","fear":"","secret":"","arc":"how they change across the 3 acts","relation":"to the protagonist at the start","first_line":"what they say when first met","voice":"voice for TTS in 6-10 words","faction":"",${KIT}}`;
    const els = s.bible.elements.map(e => e.name).join(', ');
    for (const [ci, c] of s.bible.cast.entries()) {
      if (c.approved) continue;
      if (/^m(ale)?$|^man$/i.test(String(c.gender || '').trim())) {   // men keep their part in the story but get no card, portrait or deep profile
        Object.assign(c, { light: true, approved: true, personality: c.personality || '', image_tags: '' }); note(s, `Character ${ci + 1} of ${s.bible.cast.length}: supporting man, kept light`); save(s); continue; }
      const others = s.bible.cast.filter(x => x !== c && x.personality).map(x => `${x.name}: ${String(x.personality).slice(0, 60)}`).join(' | ');
      const { obj, score } = await loop(s, `Character ${ci + 1} of ${s.bible.cast.length}`,
        () => askJSON(WRITER, `${ctxt}\n\nOTHER CHARACTERS (stay distinct from them): ${others || '-'}\nElements: ${els}\n\nWrite the full profile of ${c.name}, ${c.role} (${c.importance}). Women in the cast differ in body and vibe (petite and cute, tall, curvy, mature…); unless the story needs otherwise she is: ${BODY_HINT()}. Return ${shape}`, 1900, 0.9, j => j.name && j.personality && j.kit),
        (o) => askJSON(CRITIC, `${ctxt}\n\nOTHER CHARACTERS: ${others || '-'}\n\nPROFILE:\n${JSON.stringify(o)}\n\nCheck: memorable and distinct voice, fits the outline and world, flaw is real, secret matters to the plot, kit matches who they are, adult, gender matches the role and look, image_tags are concrete visual tags with no contradictions (one hair color, one outfit). ${RUBRIC(['distinct', 'depth', 'plot_fit', 'kit_fit'])}`, 600, 0.3, j => j.scores),
        (o, iss) => askJSON(WRITER, `${ctxt}\n\nPROFILE:\n${JSON.stringify(o)}\n\nEDITOR NOTES:\n${issueText(iss)}\n\nRewrite the profile fixing the notes. Same JSON shape ${shape}`, 1900, 0.85, j => j.name && j.personality && j.kit),
        (o) => [...(MINOR_RE.test(`${o.role} ${o.appearance} ${o.image_tags}`) || (+o.age && +o.age < 18) ? [{ where: 'age', problem: 'must be an adult', fix: 'make them 18+' }] : []),
          ...(BAD_NAMES.test(o.name || '') ? [{ where: 'name', problem: 'overused AI name', fix: 'rename' }] : []),
          ...(/^f|wom|girl/i.test(String(c.gender || '')) && !/^f|wom|girl/i.test(String(o.gender || 'female')) ? [{ where: 'gender', problem: `the outline makes ${c.name} a woman`, fix: 'keep her a woman: gender female, her look and tags female' }] : []),
          ...(/^f|wom|girl/i.test(String(c.gender || '')) && /\b1boy\b|\bmale\b|\bman\b/i.test(String(o.image_tags || '')) ? [{ where: 'image_tags', problem: 'tags describe a man', fix: 'tags for a woman (1girl)' }] : []),
          ...((() => { const hit = heroLike(s, `${o.role} ${o.appearance} ${o.personality} ${JSON.stringify(o.kit || '')}`); return hit.length >= 3 ? [{ where: 'role', problem: `too close to the protagonist (shares: ${hit.slice(0, 5).join(', ')})`, fix: 'make her clearly her own person: different powers, reputation and fighting style' }] : []; })())]);
      Object.assign(c, obj, { name: c.name, importance: c.importance, episodes: c.episodes, age: Math.max(18, +obj.age || 25), approved: true, score });
      if (/^m(ale)?$|^man$/i.test(String(c.gender || '').trim())) { Object.assign(c, { light: true, image_tags: '' }); note(s, `${c.name} came out as a man: kept in the story, no card`); }
      if (c.look && typeof c.look === 'object') c.look.age = Math.max(20, +c.age || 25);
      c.image_tags = cleanTags([lookTags(c.look), c.image_tags].filter(Boolean).join(', '), c.gender);
      save(s);
    }
  }
  async function stFoes(s, w) {
    const ctxt = `${worldBrief(w)}\n\n${conceptBrief(s.bible)}\n\nOUTLINE:\n${outlineBrief(s.bible)}`;
    const lore = (w?.lorebook || []).filter(e => e.kind === 'creature').map(e => `${e.title}: ${e.text}`).join('\n');
    const j = await askJSON(WRITER, `${ctxt}\n\nWorld creatures:\n${lore || '-'}\nElements: ${s.bible.elements.map(e => e.name).join(', ')}\n\n` +
      `Design the enemies of this season: 4-6 regular enemy types (soldiers, beasts, monsters) and one boss per act (the last is the antagonist or their champion). ` +
      `Return {"foes":[{"name":"","type":"regular|boss","act":1,"episode":0,"look":"one sentence","image_tags":"10-20 danbooru tags","tactic":"how it fights",${KIT}}]}`, 1800, 0.85, j => Array.isArray(j.foes) && j.foes.length >= 2);
    s.bible.foes = j.foes.filter(f => f?.name).map(f => ({ ...f, image_tags: cleanTags(f.image_tags || f.look, '') }));
    note(s, `Enemies designed: ${s.bible.foes.length}`);
  }
  async function stEpisodes(s, w) {
    const N = s.episodes; s.bible.episodes ||= [];
    const cast = s.bible.cast.map(c => `${c.name} (${c.role}; wants ${String(c.want || '').slice(0, 50)}; secret: ${String(c.secret || '').slice(0, 60)})`).join('\n');
    const shape = `{"n":1,"title":"","opening":"2-3 sentences that set the scene for the title card","location":"region",` +
      `"beats":[{"step":"what should happen (a situation, not a forced action)","done_when":"how the narrator knows it happened","who":"characters involved"}],` +
      `"must_happen":["plot points this episode cannot end without"],"optional":["side moments the player may find"],` +
      `"pressure":["1 subtle hint if the player wanders off","2 a character pushes the plot","3 an event brings the plot to the player"],` +
      `"choice":{"moment":"when it appears","question":"","options":[{"label":"","consequence":""}]},` +
      `"key_scenes":[{"scene":"a dramatic moment worth an illustration","who":["names"],"art":"15-25 danbooru tags for the picture"}],"boss":"name or none","cliffhanger":"","recap":"1-2 sentences, what happened (for memory)"}`;
    for (let n = 1; n <= N; n++) {
      if (s.bible.episodes[n - 1]?.approved) continue;
      const o = s.bible.outline[n - 1] || { n, title: 'Episode ' + n };
      const prev = s.bible.episodes.slice(Math.max(0, n - 4), n - 1).filter(Boolean).map(e => `Ep${e.n} "${e.title}": ${e.recap} Cliff: ${e.cliffhanger}`).join('\n');
      const ctxt = `${worldBrief(w)}\n\n${hero(s)}\n\n${conceptBrief(s.bible)}\n\nSEASON OUTLINE:\n${outlineBrief(s.bible)}\n\nCAST:\n${cast}\n\nRECENT EPISODES (as written):\n${prev || '(this is the first)'}`;
      const { obj, score } = await loop(s, `Episode ${n}`,
        () => askJSON(WRITER, `${ctxt}\n\nWrite episode ${n}: "${o.title}" (${o.location}). Outline: ${o.summary} Choice: ${o.choice}. Reveal: ${o.reveal}. Cliffhanger: ${o.cliffhanger}\n` +
          `3-5 beats, each reachable in several ways (the player is free). The opening hooks immediately. 1-2 key scenes. Return ${shape}`, 2400, 0.9, j => Array.isArray(j.beats) && j.beats.length >= 2 && j.cliffhanger),
        (e) => askJSON(CRITIC, `${ctxt}\n\nEPISODE ${n} DRAFT:\n${JSON.stringify(e)}\n\nCheck: continuity with the recent episodes and cast secrets, it makes sense, it is interesting, beats are situations (never the protagonist's decided actions) that can be reached in more than one way (agency), the choice really matters, the cliffhanger lands. ${RUBRIC(['continuity', 'sense', 'interest', 'agency', 'cliffhanger'])}`, 800, 0.3, j => j.scores),
        (e, iss) => askJSON(WRITER, `${ctxt}\n\nEPISODE ${n} DRAFT:\n${JSON.stringify(e)}\n\nEDITOR NOTES:\n${issueText(iss)}\n\nRewrite the episode fixing every note. Same JSON shape ${shape}`, 2400, 0.85, j => Array.isArray(j.beats) && j.beats.length >= 2),
        (e) => [...(MINOR_RE.test(JSON.stringify(e)) ? [{ where: 'characters', problem: 'a minor appears', fix: 'only adults' }] : []),
          ...((e.beats || []).length > 6 ? [{ where: 'beats', problem: 'too many beats', fix: 'merge into 3-5' }] : [])]);
      s.bible.episodes[n - 1] = { ...obj, n, title: obj.title || o.title, approved: true, score };
      note(s, `Episode ${n} of ${N} approved`, +score.toFixed(2));
    }
  }
  async function stTableRead(s, w) {
    const comp = s.bible.episodes.map(e => `Ep${e.n} "${e.title}" @${e.location}: ${e.recap} | choice: ${e.choice?.question || '-'} | cliff: ${e.cliffhanger}`).join('\n');
    const r = await askJSON(CRITIC, `${conceptBrief(s.bible)}\n\nCAST: ${s.bible.cast.map(c => `${c.name} (${c.role}, secret: ${String(c.secret).slice(0, 60)})`).join('; ')}\n\nTHE WHOLE SEASON:\n${comp}\n\n` +
      `Table read of the full season. Find the biggest problems across episodes: plot holes, forgotten setups, a secret never revealed, a character who vanishes, repetitive episodes, a weak finale. ` +
      `Put the episode number in "where". ${RUBRIC(['coherence', 'payoffs', 'momentum', 'finale'])}`, 900, 0.3, j => j.scores).catch(e => { if (e.pause) throw e; return { scores: {}, issues: [] }; });
    const sc = Object.values(r.scores || {}).map(Number).filter(Boolean); s.bible.review = { scores: r.scores, avg: sc.length ? sc.reduce((a, b) => a + b, 0) / sc.length : null };
    note(s, `Table read: ${s.bible.review.avg ? s.bible.review.avg.toFixed(1) + '/5' : 'done'} · ${(r.issues || []).length} fixes`, s.bible.review.avg);
    const byEp = {};
    for (const x of (r.issues || []).slice(0, 5)) for (const n of (String(x.where || '').match(/\d+/g) || []).map(Number)) if (n >= 1 && n <= s.episodes) (byEp[n] ||= []).push(x);
    for (const [n, iss] of Object.entries(byEp)) {
      const e = s.bible.episodes[n - 1];
      note(s, `Table read: fixing episode ${n}`);
      const fixed = await askJSON(WRITER, `${conceptBrief(s.bible)}\n\nTHE WHOLE SEASON:\n${comp}\n\nEPISODE ${n}:\n${JSON.stringify(e)}\n\nEDITOR NOTES:\n${issueText(iss)}\n\nRewrite episode ${n} to fix the notes without breaking other episodes. Same JSON shape.`, 2400, 0.8,
        j => Array.isArray(j.beats) && j.beats.length >= 2).catch(err => { if (err.pause) throw err; return null; });
      if (fixed) s.bible.episodes[n - 1] = { ...e, ...fixed, n: +n, approved: true };
      save(s);
    }
  }

  // ---------------- clean image tags (AI writers produce junk prefixes, arrays, contradictions, abstract ideas) ----------------
  const ABSTRACT = /\b(power|purity|aura of|energy|destiny|fate|soul|spirit_?ual|ambition|ambitious|experienced|mature|mysterious|corporate|admin|look|style|vibe|feel|presence|wisdom|sacred|ritual|ancient|symbol|contract|equipment|papers?|building|signs?|circle)\b/i;
  const HAIR = /\b(black|white|silver|blonde|blond|red|pink|blue|green|purple|brown|grey|gray|orange)[ _]hair\b/i;
  // her look profile -> prompt (same rules as public/look.js): always an adult woman, height/build/bust spelled out
const noun = (v, n, re) => { v = String(v || '').trim(); return !v ? '' : re.test(v) ? v : v + ' ' + n; };
// body types vary: petite and cute, average, tall, curvy, mature… (all adult women). A random archetype is suggested only when the card says nothing.
const BODY_ARCH = [
  ['petite', 'petite, slender', 'small', 'cute'], ['petite', 'petite, slim', 'medium', 'cute'], ['short', 'small frame, soft', 'small', 'gentle'],
  ['average', 'slim', 'medium', 'cool'], ['average', 'athletic, toned', 'small', 'sporty'], ['average', 'slender', 'medium', 'elegant'], ['average', 'soft, plump', 'large', 'gentle'],
  ['average', 'curvy', 'large', 'sultry'], ['tall', 'slender', 'medium', 'elegant'], ['tall', 'athletic, muscular', 'medium', 'tomboyish'],
  ['tall', 'curvy, wide hips', 'large', 'mature'], ['average', 'voluptuous', 'huge', 'mature'],
];
const randomBody = () => { const [height, build, bust, vibe] = BODY_ARCH[Math.floor(Math.random() * BODY_ARCH.length)]; return { height, build, bust, vibe }; };
const BODY_HINT = () => { const b = randomBody(); return `${b.height} height, ${b.build} build, ${b.bust} bust, ${b.vibe} vibe`; };
const BODY_FIELDS = '"height":"petite|short|average|tall","build":"petite|slender|slim|athletic|toned|soft|plump|curvy|voluptuous|muscular (one or two words)","bust":"small|medium|large|huge","vibe":"cute|gentle|cool|elegant|sporty|tomboyish|sultry|mature"';
const VIBE_TAG = { cute: 'cute', gentle: 'gentle smile', cool: 'cool beauty', elegant: 'elegant', sporty: 'sporty', tomboyish: 'tomboy', sultry: 'seductive', mature: 'mature female' };
const stripForcedAge = (t) => String(t || '').split(',').map(x => x.trim()).filter(x => x && !/^(mature female|mature woman|petite adult woman)$/i.test(x)).join(', ');
// "Black, long, ponytail" -> "black hair, long hair, ponytail"; drops vague words a picture model can't draw
const VAGUE = /^(perpetually|very|slightly|warm|intense|gentle|kind|cold|tired|emotionless|sharp|calculating|deep-set|delicate|soft|some|few|but|when|and|with|no visible marks?|passionate|professional)\b/i;
function partTags(v, n, has) {
  return String(v || '').split(/,|;|\band\b/).map(x => x.trim().toLowerCase()).filter(Boolean).map(x => {
    if (has.test(x)) return x.split(/\s+/).length <= 4 ? x : '';
    if (x.split(/\s+/).length > 2 || VAGUE.test(x)) return '';
    return `${x} ${n}`;
  }).filter(Boolean).join(', ');
}
const faceTags = (v) => String(v || '').split(/,|;/).map(x => x.trim().toLowerCase()).filter(x => /scar|mole|freckle|tattoo|mark|glasses|makeup|blush|fang|beauty mark/.test(x) && x.split(/\s+/).length <= 5).join(', ');
function lookTags(L) {
  if (!L || typeof L !== 'object') return '';
  const age = +L.age || 0, h = String(L.height || '').toLowerCase(), bust = String(L.bust || '').toLowerCase().replace(/\s*(breasts?|bust)\s*$/, '');
  return ['adult woman', VIBE_TAG[String(L.vibe || '').toLowerCase()] || '', age >= 30 && !/cute/i.test(L.vibe || '') ? 'mature female' : '', /tall/.test(h) ? 'tall female' : /petite/.test(h) ? 'petite' : /short/.test(h) ? 'short' : '',
    L.build, bust ? `${bust} breasts` : '', partTags(L.hair, 'hair', /hair|ponytail|bun|braid|twintails|bangs|bob|pigtails|drill|updo|bald/), partTags(L.eyes, 'eyes', /eye/), partTags(L.skin, 'skin', /skin|scar|freckle|mole|tattoo|makeup|tan$/), faceTags(L.face), L.outfit, L.accessories, String(L.extra || '').length < 70 ? L.extra : '']
    .flatMap(x => String(x || '').split(',')).map(x => x.trim()).filter((x, i, a) => x && a.indexOf(x) === i).join(', ').replace(/_/g, ' ');
}
const BARE = /^(black|white|red|crimson|scarlet|blue|navy|green|brown|blonde|golden|silver|grey|gray|purple|violet|pink|orange|amber|teal|auburn|long|short|medium|shoulder-length|waist-length|messy|wavy|straight|curly|oval|round|angular|heart-shaped|pale|fair|tan|dark|light|delicate|soft features|sharp features|perpetually tired eyes|emotionless eyes|deep-set eyes)$/i;
function cleanTags(t, gender) {
    let a = (Array.isArray(t) ? t : String(t || '').replace(/[\[\]{}"]/g, '').split(/[,\n]+|\s{2,}/)).map(x => String(x).trim()).filter(Boolean);
    if (a.length === 1 && a[0].includes(' ')) a = a[0].split(/\s+/);            // space separated tag soup
    a = a.map(x => x.replace(/^[A-Z]{1,2}_/, '').replace(/_/g, ' ').replace(/[()]/g, '').replace(/:\d(\.\d+)?/g, '').trim().toLowerCase()).filter(x => x && x.length < 40 && !ABSTRACT.test(x));
    a = a.filter(x => !BARE.test(x));
    const out = [], seen = new Set(); let hair = null;
    for (const x of a) { if (seen.has(x)) continue; const h = x.match(HAIR); if (h) { if (hair && hair !== h[1]) continue; hair = h[1]; } seen.add(x); out.push(x); }
    const g = String(gender || '').toLowerCase(), lead = /^f|wom|girl/.test(g) ? '1girl' : /^m|man|boy/.test(g) ? '1boy' : '';
    return [lead, ...out.filter(x => !/^\d(girl|boy)s?$/.test(x))].filter(Boolean).slice(0, 22).join(', ');
  }

  // ---------------- art direction: the rules every picture follows ----------------
  // how the picked picture model wants its prompts (researched from each model's own page; see STYLES in server.js)
  const modelGuide = (s) => { const st = (ctx.STYLES || []).find(x => x.id === (s.artStyle?.model || s.art?.style)); return st?.guide ? `\nPICTURE MODEL: ${st.model}. ${st.guide}` : ''; };
  const sig = (s, name) => { const v = s.bible?.art?.signatures?.[name]; const a = (Array.isArray(v) ? v : String(v || '').split(',')).map(x => String(x).trim()).filter(x => x && x.split(/\s+/).length <= 5 && !/presence|build|stance|demeanor|graphics|visible|signs/i.test(x)); return a.length ? a.join(', ') + ', ' : ''; };
  async function stArtDir(s, w) {
    if (!s.artStyle && w?.artStyle?.tags) { s.artStyle = w.artStyle; save(s); }
    const base = w?.art || null, main = (s.bible.cast || []).filter(c => c.importance !== 'minor');
    const ctxt = `${worldBrief(w)}\nStory: ${s.title}. ${s.bible.concept?.logline || s.logline}\nTone: ${s.tone || ''}\nWorld art rules: ${base ? JSON.stringify(base) : '(none yet)'}\n` +
      `Characters: ${main.map(c => `${c.name} (${c.role}): ${String(c.image_tags || '').slice(0, 120)}`).join(' | ')}`;
    const shape = `{"style":"5-10 short tags (1-3 words each)","palette":"3-6 color tags","lighting":"3-6 short tags","finish":"3-6 short tags","characters":"shared design rules for people (short tags)","places":"environment rules (short tags)","avoid":"6-12 short negative tags","signatures":{"Name":"3-6 short tags: signature colors, outfit piece, accessory"}} as comma-separated strings, not lists`;
    let obj; try { ({ obj } = await loop(s, 'Art direction',
      () => askJSON(`You are the art director of an anime production. You write concrete Danbooru-style tags for an SDXL anime model. ${NOQ}${modelGuide(s)}`, `${ctxt}\n\nWrite the story's art bible${s.artStyle?.tags ? ` in the art style "${s.artStyle.name || 'chosen'}" (${s.artStyle.tags}): palette, light and signatures must suit that style` : ''}: keep the world's rules, sharpen them for this story's mood, and give every listed character a distinct signature look so they are recognisable at a glance. Return ${shape}`, 900, 0.7, j => j.style && j.palette),
      (o) => askJSON(CRITIC, `${ctxt}\n\nART BIBLE:\n${JSON.stringify(o)}\n\nCheck: consistent with the world rules, a clear cohesive look, every character visually distinct, the avoid list protects the look, tags an anime image model understands. ${RUBRIC(['cohesion', 'distinct', 'usable'])}`, 500, 0.3, j => j.scores),
      (o, iss) => askJSON(`You are the art director of an anime production. ${NOQ}${modelGuide(s)}`, `${ctxt}\n\nART BIBLE:\n${JSON.stringify(o)}\n\nNOTES:\n${issueText(iss)}\n\nFix the notes. Return ${shape}`, 900, 0.65, j => j.style && j.palette))); } catch (e) { if (e.pause) throw e; obj = { ...(base || {}), signatures: {} }; note(s, 'Art direction: using the world rules'); }
    s.bible.art = { ...obj, signatures: obj.signatures && typeof obj.signatures === 'object' ? obj.signatures : {} };
    for (const k of Object.keys(s.bible.art)) { const v = s.bible.art[k]; if (Array.isArray(v)) s.bible.art[k] = v.map(String).join(', '); if (typeof s.bible.art[k] === 'string') s.bible.art[k] = s.bible.art[k].replace(/_/g, ' ').slice(0, 300); }
    for (const [n, v] of Object.entries(s.bible.art.signatures || {})) if (Array.isArray(v)) s.bible.art.signatures[n] = v.map(String).join(', ');
  }

  // ---------------- assets ----------------
  const STYLE_FALLBACK = { pos: 'masterpiece, best quality, anime screencap, anime coloring', neg: 'lowres, bad anatomy, bad hands, text, watermark, worst quality' };
  // the art bible as a picture model reads it: short tags only, no sentences, nothing that asks for several people or scenes
  const artList = (v) => (Array.isArray(v) ? v : String(v || '').split(',')).map(x => String(x).replace(/_/g, ' ').trim()).filter(Boolean);
  const SCENE_ONLY = /\b(scenes?|sequences?|for |when |characters|silhouettes|distinct|recognition|composition|expressions|street|pavement|dungeon|night|urban|setting|environment\w*|landscape|city|motion blur|weather|background)\b/i;
  // a face portrait is about HER: no props she holds, no lower body (it is head and shoulders), no world scenery or 'aesthetic' words
  const PORTRAIT_DROP = /\b(aesthetic|aura|vibe|atmosphere|cart|vendor|stall|staff|wand|sword|katana|knife|dagger|gun|pistol|rifle|weapon|blade|spear|bow and arrow|shield|bag|backpack|briefcase|holding|wielding|carrying|boots?|shoes?|sneakers|heels|sandals|pants|trousers|jeans|cargo|skirt|shorts|socks|stockings|thighhighs|pantyhose|legs?|ankles?|feet|knees?|background|scenery|street|city|room|forest|laboratory|lab|office|tavern|castle|building|vehicle|motorcycle|car)\b/i;
  const PORTRAIT_STYLE_DROP = /\b(neon|detailed background|background|bloom|particles|splash art|key visual|dynamic (composition|pose|angle)|scenery|landscape|depth of field|motion blur|wide shot|full body|cowboy shot)\b/i;
  function splitTagsS(t) { const out = []; let cur = '', d = 0; for (const ch of String(t || '')) { if ('([{'.includes(ch)) d++; else if (')]}'.includes(ch)) d = Math.max(0, d - 1); if (ch === ',' && d === 0) { if (cur.trim()) out.push(cur.trim()); cur = ''; } else cur += ch; } if (cur.trim()) out.push(cur.trim()); return out; }
  const portraitTags = (t) => splitTagsS(t).filter(x => !PORTRAIT_DROP.test(x)).join(', ');
  function artRules(AS, A, kind) {
    if (kind === 'face') return splitTagsS(artRules(AS, A, 'person')).filter(x => !PORTRAIT_STYLE_DROP.test(x)).slice(0, 8).join(', ');
    const short = (v, n, person) => artList(v).filter(x => x.split(/\s+/).length <= 4 && !(person && SCENE_ONLY.test(x))).slice(0, n);
    const person = kind === 'person';
    const out = [...artList(AS?.tags).filter(x => !(person && SCENE_ONLY.test(x))), ...short(A.style, 5, person), ...short(A.palette, person ? 2 : 4, person), ...short(A.lighting, person ? 1 : 3, person), ...short(A.finish, 2, person), ...(person ? [] : short(A.places, 4, false))];
    const seen = new Set(); return out.filter(x => { const k = x.toLowerCase().replace(/\s*art style$/, ''); if (seen.has(k)) return false; seen.add(k); return true; }).join(', ');
  }
  const avoidTags = (v, kind) => { const a = artList(v).filter(x => x.split(/\s+/).length <= 3 && !(kind !== 'place' && /background|lighting|light|landscape|outdoor/i.test(x))); return a.length ? ', ' + a.join(', ') : ''; };
  // ----- picture quality: hi-res pass + settings per kind of shot (shared by chat pictures and story art) -----
  // shot: 'place' | 'close' | 'full' | 'person'. Hi-res: draw, upscale 1.5x (anime upscaler when installed), then a light redraw for real detail.
  function shotOf(pos) { return /no humans|scenery/.test(pos) ? 'place' : /close-up|portrait|face focus|head and shoulders|upper body|selfie/.test(pos) ? 'close' : /full body|from head to feet|wide shot/.test(pos) ? 'full' : 'person'; }
  // a portrait / selfie of just her: normal, even light on a fully visible face (no dramatic light that hides or tints it); scenes keep their mood
const HARSH_LIGHT = /\b(cinematic lighting|dramatic lighting|dramatic light|rim ?light(ing)?|back ?light(ing)?|backlit|neon lights?|neon glow|lens flare|chiaroscuro|low[- ]key|silhouette|colou?red (lighting|light)|volumetric lighting|god rays|light rays|harsh shadows?|dark lighting|moody lighting|spotlight|split lighting|ar display glow)\b/i;
function portraitLight(wf, shot) {
  const p = wf['6']?.inputs, n = wf['7']?.inputs; if (!p || !n || shot === 'place') return;
  if (!/\b(solo|1girl|1woman|a woman|adult woman)\b/i.test(p.text)) return;
  if (shot !== 'close' || /\b(2girls|3girls|multiple girls|couple|1boy|group)\b/i.test(p.text)) {   // scenes with her: keep their mood, but her face stays clear and readable
    p.text = p.text.split(',').map(t => t.trim()).filter(t => t && !/\b(silhouette|back ?light(ing)?|backlit|lens flare|chiaroscuro|low[- ]key|dark lighting|face in shadow)\b/i.test(t)).join(', ') + ', (clear face, well-lit face, detailed face:1.15)';
    n.text += ', (face in shadow, dark face, silhouette, backlighting, blurry face, obscured face:1.2)'; return; }
  p.text = p.text.split(',').map(t => t.trim()).filter(t => t && !HARSH_LIGHT.test(t)).join(', ') + ', (soft even lighting, natural light, well-lit face:1.2), (full face visible, face in focus, looking at viewer:1.1), centered composition';
  n.text += ', (face in shadow, dark face, backlighting, silhouette, harsh shadows, strong colored lighting, lens flare, cropped face, face out of frame, head out of frame, hair over eyes, face covered:1.25)';
}
function tuneShot(wf, shot) {   // scenery needs fewer steps; close-ups a touch lower CFG (softer skin); full body a few more steps (hands, feet)
    const k = wf['3']?.inputs; if (!k) return;
    if (shot === 'place' && k.steps > 12) k.steps = Math.max(18, Math.round(k.steps * 0.8));
    else if (shot === 'close' && k.cfg > 4) k.cfg = +(k.cfg - 0.5).toFixed(1);
    else if (shot === 'full') k.steps = Math.min(40, k.steps + Math.max(1, Math.round(k.steps * 0.15)));
  }
  function hiresPass(wf, upscaler) {
    const k = wf['3'].inputs, lat = wf['5']?.inputs; if (!lat || lat.width * lat.height > 1300000) return;   // already big
    upscaler = false;   // the 4x anime upscaler on a full picture takes minutes on this GPU: a lanczos 1.5x + light redraw gives the detail at a fraction of the time
  if (upscaler) { wf['41'] = { class_type: 'UpscaleModelLoader', inputs: { model_name: 'RealESRGAN_x4plus_anime_6B.pth' } }; wf['40'] = { class_type: 'ImageUpscaleWithModel', inputs: { upscale_model: ['41', 0], image: ['8', 0] } };
      wf['42'] = { class_type: 'ImageScaleBy', inputs: { image: ['40', 0], upscale_method: 'lanczos', scale_by: 0.375 } }; }
    else wf['42'] = { class_type: 'ImageScaleBy', inputs: { image: ['8', 0], upscale_method: 'lanczos', scale_by: 1.5 } };
    wf['43'] = { class_type: 'VAEEncode', inputs: { pixels: ['42', 0], vae: ['4', 2] } };
    wf['44'] = { class_type: 'KSampler', inputs: { seed: Math.floor(Math.random() * 1e15), steps: k.steps <= 12 ? Math.max(4, Math.round(k.steps * 0.6)) : Math.max(12, Math.round(k.steps * 0.55)), cfg: k.cfg, sampler_name: k.sampler_name, scheduler: k.scheduler, denoise: 0.4, model: k.model, positive: k.positive, negative: k.negative, latent_image: ['43', 0] } };
    wf['45'] = { class_type: 'VAEDecode', inputs: { samples: ['44', 0], vae: ['4', 2] } };
    for (const id of ['30', '34', '9']) { const n = wf[id]?.inputs; if (!n) continue; for (const key of ['image', 'images']) if (Array.isArray(n[key]) && n[key][0] === '8') n[key] = ['45', 0]; }   // the face fix and the saved picture use the sharp version
  }
  // ----- picture add-ons wired into every SDXL picture: detail LoRA, speed LoRA (DMD2), style / pose from a picture, fixed VAE, negative embeddings -----
  // ready(id) = add-on installed. x = { speed, styleRef, pose } (uploaded ComfyUI image names). Settings come from each add-on's own page.
  const ILL_FAMILY = (st) => !st.realism;   // the anime models are Illustrious / NoobAI / Animagine; the rest are plain SDXL
  function applyFx(wf, st, x, ready) {
    const ref = (n) => JSON.stringify(n) === '["4",0]';
    let M = ['4', 0];
    if ((x.detail ?? st.fx?.detail ?? true) && ready('detail')) { wf['52'] = { class_type: 'LoraLoaderModelOnly', inputs: { model: M, lora_name: ILL_FAMILY(st) ? 'detailer-il.safetensors' : 'add-detail-xl.safetensors', strength_model: x.detailW ?? st.fx?.detailW ?? (ILL_FAMILY(st) ? 0.5 : 1) } }; M = ['52', 0]; }   // Detail Tweaker XL works in [-3, 3]
    const speed = x.speed && ready('speed') && (st.steps || 28) > 12;
    if (speed) { wf['50'] = { class_type: 'LoraLoaderModelOnly', inputs: { model: M, lora_name: 'dmd2_sdxl_4step_lora_fp16.safetensors', strength_model: 1 } }; M = ['50', 0]; }
    for (const [id, n] of Object.entries(wf)) if (id !== '50' && id !== '52' && n.inputs && ref(n.inputs.model)) n.inputs.model = M;   // (not the LoRA nodes themselves)
    if (speed) for (const id of ['3', '32']) { const k = wf[id]?.inputs; if (!k) continue; Object.assign(k, { sampler_name: 'lcm', scheduler: 'normal', cfg: 1.5, steps: id === '3' ? 8 : 6 }); }   // DMD2: LCM, 8 steps, CFG 1.4-1.8
    if (x.styleRef && ready('styleref')) {   // copy the look of a picture (IP-Adapter Plus, "style transfer")
      wf['55'] = { class_type: 'IPAdapterModelLoader', inputs: { ipadapter_file: 'ip-adapter-plus_sdxl_vit-h.safetensors' } };
      wf['56'] = { class_type: 'CLIPVisionLoader', inputs: { clip_name: 'CLIP-ViT-H-14-laion2B-s32B-b79K.safetensors' } };
      wf['57'] = { class_type: 'LoadImage', inputs: { image: x.styleRef } };
      const base = wf['3'].inputs.model;
      wf['58'] = { class_type: 'IPAdapterAdvanced', inputs: { model: base, ipadapter: ['55', 0], image: ['57', 0], clip_vision: ['56', 0], weight: x.styleWeight ?? 0.8, weight_type: 'style transfer', combine_embeds: 'concat', start_at: 0, end_at: 1, embeds_scaling: 'V only' } };
      for (const id of ['3', '32']) if (wf[id] && JSON.stringify(wf[id].inputs.model) === JSON.stringify(base)) wf[id].inputs.model = ['58', 0];
    }
    if (x.pose && ready('pose')) {   // copy the pose of a picture (DWPose skeleton + ControlNet Union ProMax, openpose mode)
      wf['60'] = { class_type: 'LoadImage', inputs: { image: x.pose } };
      wf['61'] = { class_type: 'DWPreprocessor', inputs: { image: ['60', 0], detect_hand: 'enable', detect_body: 'enable', detect_face: 'enable', resolution: 1024, bbox_detector: 'yolox_l.onnx', pose_estimator: 'dw-ll_ucoco_384_bs5.torchscript.pt' } };
      wf['62'] = { class_type: 'ControlNetLoader', inputs: { control_net_name: 'controlnet-union-sdxl-promax.safetensors' } };
      wf['63'] = { class_type: 'SetUnionControlNetType', inputs: { control_net: ['62', 0], type: 'openpose' } };
      wf['64'] = { class_type: 'ControlNetApplyAdvanced', inputs: { positive: wf['3'].inputs.positive, negative: wf['3'].inputs.negative, control_net: ['63', 0], image: ['61', 0], strength: x.poseW ?? 0.85, start_percent: 0, end_percent: 0.8, vae: ['4', 2] } };
      wf['3'].inputs.positive = ['64', 0]; wf['3'].inputs.negative = ['64', 1];
    }
    if ((x.negemb ?? st.fx?.negemb ?? true) && ready('negemb') && wf['7']) wf['7'].inputs.text = `embedding:${ILL_FAMILY(st) ? 'aidxlv05_neg' : 'negativeXL_D'}, ` + wf['7'].inputs.text;   // negative embeddings: anime / photo
    return speed;
  }
  function userTune(wf, x = {}) {   // your own numbers from the picture dialog: blank = the model's recommendation
    const k = wf['3']?.inputs; if (!k || !x) return;
    if (+x.steps > 0) k.steps = Math.min(80, Math.round(+x.steps));
    if (+x.cfg > 0) k.cfg = Math.min(20, +x.cfg);
    if (x.sampler) k.sampler_name = x.sampler; if (x.scheduler) k.scheduler = x.scheduler;
    if (x.seed !== undefined && x.seed !== null && String(x.seed).trim() !== '' && !isNaN(+x.seed)) k.seed = Math.abs(Math.floor(+x.seed)) % 1e15;
    const f = wf['32']?.inputs; if (f) { if (x.sampler) f.sampler_name = x.sampler; if (x.scheduler) f.scheduler = x.scheduler; if (+x.cfg > 0) f.cfg = k.cfg; if (+x.fixDenoise > 0) f.denoise = Math.min(0.8, +x.fixDenoise); }
    if (x.faceFix === false && wf['34']) { for (const id of ['30', '31', '32', '33', '34']) delete wf[id]; wf['9'].inputs.images = ['8', 0]; }
    if (wf['23'] && +x.faceWeight > 0) wf['23'].inputs.weight = Math.min(1.2, +x.faceWeight);
  }
  function applyVae(wf, ready) {   // the fixed SDXL VAE: no black / NaN pictures in half precision, less VRAM (AMD)
    if (!ready('vaefix')) return;
    wf['51'] = { class_type: 'VAELoader', inputs: { vae_name: 'sdxl_vae_fp16_fix.safetensors' } };
    for (const n of Object.values(wf)) for (const k of ['vae']) if (n.inputs && JSON.stringify(n.inputs[k]) === '["4",2]') n.inputs[k] = ['51', 0];
  }
  function sdxl(s, pos, w, h, face, opt = {}) {
    const OV = curAsset?.artStyle?.model ? curAsset.artStyle : null;   // a redo drawn in another style / model than the story
    const st = (ctx.STYLES || []).find(x => x.id === (OV?.model || s.art?.style)) || (ctx.STYLES || [])[0] || {};
    const A = s.bible?.art || {}, kind = /no humans|scenery/.test(pos) ? 'place' : /close-up, portrait/.test(pos) ? 'face' : 'person';
    const AS = OV ? (OV.tags ? OV : null) : s.artStyle?.tags ? s.artStyle : null;   // the art style picked for this story (or its world): first, so every picture shares it
    const rules = artRules(AS, A, kind);
    const Q = (OV ? st.pos : s.art?.pos || st.pos) || STYLE_FALLBACK.pos;   // Animagine: quality tags last; Illustrious/Noob: first
    const P = (st.id === 'anime') ? `${pos}${rules ? ', ' + rules : ''}, ${Q}, adult` : `${Q}, ${pos}${rules ? ', ' + rules : ''}, adult`, N = `${(OV ? st.neg : s.art?.neg || st.neg) || STYLE_FALLBACK.neg}${avoidTags(A.avoid, kind)}${AS?.neg ? ', ' + AS.neg : ''}, child, loli, shota, aged down, childish body, childish proportions${kind === 'person' ? ', bad hands, deformed hands, extra fingers, fused fingers, (multiple views, character sheet, expression chart, reference sheet, collage, grid, split screen, comic, panels, multiple girls, 2girls, 3girls:1.3)' : ''}`;
    const clip = st.clipSkip > 1 ? ['10', 0] : ['4', 1];
    const wf = { '4': { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: st.file } }, '5': { class_type: 'EmptyLatentImage', inputs: { width: w, height: h, batch_size: 1 } },
      '6': { class_type: 'CLIPTextEncode', inputs: { text: P, clip } }, '7': { class_type: 'CLIPTextEncode', inputs: { text: N, clip } },
      '3': { class_type: 'KSampler', inputs: { seed: Math.floor(Math.random() * 1e15), steps: st.steps || 28, cfg: st.cfg || 5, sampler_name: st.sampler || 'euler_ancestral', scheduler: st.scheduler || 'normal', denoise: 1, model: ['4', 0], positive: ['6', 0], negative: ['7', 0], latent_image: ['5', 0] } },
      '8': { class_type: 'VAEDecode', inputs: { samples: ['3', 0], vae: ['4', 2] } }, '9': { class_type: 'SaveImage', inputs: { filename_prefix: 'nighthub/story', images: ['8', 0] } } };
    if (st.clipSkip > 1) wf['10'] = { class_type: 'CLIPSetLastLayer', inputs: { stop_at_clip_layer: -st.clipSkip, clip: ['4', 1] } };
    if (kind !== 'place' && ctx.addonReady?.('facefix')) {   // face detailer: crop the face, redraw it at full size, paste it back
      const model = () => wf['3'].inputs.model;
      wf['30'] = { class_type: 'NDFaceCrop', inputs: { image: ['8', 0], padding: 1.9, size: 1024 } };
      wf['31'] = { class_type: 'VAEEncode', inputs: { pixels: ['30', 0], vae: ['4', 2] } };
      wf['33'] = { class_type: 'VAEDecode', inputs: { samples: ['32', 0], vae: ['4', 2] } };
      wf['34'] = { class_type: 'NDFacePaste', inputs: { image: ['8', 0], face: ['33', 0], box: ['30', 1], feather: 0.14 } };
      wf['9'].inputs.images = ['34', 0];
      wf.__fix = model;
    }
    if (face && s.art?.face) {
      const noobIP = st.id === 'noob' && ctx.addonReady?.('facenoob');   // NoobAI's own IP-Adapter when installed
      wf['20'] = { class_type: 'IPAdapterModelLoader', inputs: { ipadapter_file: noobIP ? 'noobIPAMARK1_mark1.safetensors' : 'ip-adapter-plus-face_sdxl_vit-h.safetensors' } };
      wf['21'] = { class_type: 'CLIPVisionLoader', inputs: { clip_name: noobIP ? 'CLIP-ViT-bigG-14-laion2B-39B-b160k.safetensors' : 'CLIP-ViT-H-14-laion2B-s32B-b79K.safetensors' } };
      wf['22'] = { class_type: 'LoadImage', inputs: { image: face } };
      wf['23'] = { class_type: 'IPAdapterAdvanced', inputs: { model: ['4', 0], ipadapter: ['20', 0], image: ['22', 0], clip_vision: ['21', 0], weight: 0.45, weight_type: 'linear', combine_embeds: 'concat', start_at: 0, end_at: 0.6, embeds_scaling: 'V only' } };
      wf['3'].inputs.model = ['23', 0];
    }
    if (wf.__fix) { wf['32'] = { class_type: 'KSampler', inputs: { seed: Math.floor(Math.random() * 1e15), steps: 20, cfg: st.cfg || 5, sampler_name: st.sampler || 'euler_ancestral', scheduler: st.scheduler || 'normal', denoise: 0.38, model: wf.__fix(), positive: ['6', 0], negative: ['7', 0], latent_image: ['31', 0] } }; delete wf.__fix; }
    if (opt.faceDetailOnly && wf['23'] && wf['32']) { wf['3'].inputs.model = ['4', 0]; wf['32'].inputs.model = ['23', 0]; wf['32'].inputs.denoise = 0.5; wf['23'].inputs.weight = 0.8; wf['23'].inputs.end_at = 1; }   // full body: face lock only in the face pass
    const ready = (id) => !!ctx.addonReady?.(id);
    const AF = curAsset?.fx || {};   // add-ons picked for this picture's redo (else the model's recommendation)
    const fast = applyFx(wf, st, { speed: AF.speed ?? !!ctx.CFG?.picSpeed, detail: AF.detail, detailW: AF.detailW, negemb: AF.negemb, pose: AF.pose, poseW: AF.poseW, styleRef: AF.styleRef, styleWeight: AF.styleWeight }, ready);
    const shot = shotOf(pos), q = AF.quality || ctx.CFG?.picQuality || 'auto'; if (!fast) tuneShot(wf, shot); portraitLight(wf, shot);
    userTune(wf, AF);
    if (opt.hires !== false && (q === 'high' || (q === 'auto' && shot !== 'place'))) hiresPass(wf, false);
    applyVae(wf, ready, AF.vaefix ?? st.fx?.vaefix ?? true);
    return wf;
  }
  function dedupeTags(text) {   // exact repeats (any case / weight: the stronger one stays), commas inside (weights:1.2) respected
    const out = [], at = new Map(); let cur = '', d = 0; const parts = [];
    for (const ch of String(text || '')) { if ('([{'.includes(ch)) d++; else if (')]}'.includes(ch)) d = Math.max(0, d - 1); if ((ch === ',' || ch === '\n') && d === 0) { if (cur.trim()) parts.push(cur.trim()); cur = ''; } else cur += ch; }
    if (cur.trim()) parts.push(cur.trim());
    const key = (t) => t.toLowerCase().replace(/^\(+|\)+$/g, '').replace(/:[\d.]+$/, '').trim(), w = (t) => { const m = t.match(/:([\d.]+)\)$/); return m ? +m[1] : 1; };
    for (const t of parts) { const k = key(t); if (at.has(k)) { const i = at.get(k); if (w(t) > w(out[i])) out[i] = t; continue; } at.set(k, out.length); out.push(t); }
    return out.join(', ');
  }
  let curAsset = null;   // the picture job being painted (its last prompt is kept so you can edit it before a redo)
  async function paint(s, kind, wf) {
    if (curAsset) {
      if (curAsset.editPos != null && wf['6']) wf['6'].inputs.text = curAsset.editPos;
      if (curAsset.editNeg != null && wf['7']) wf['7'].inputs.text = curAsset.editNeg;
    }
    for (const id of ['6', '7']) if (wf[id]?.inputs?.text) wf[id].inputs.text = dedupeTags(wf[id].inputs.text);
    if (wf['6']?.inputs?.text) wf['6'].inputs.text = splitTagsS(wf['6'].inputs.text).filter(x => !/\b(child|children|kid|loli|shota|toddler|young girl|little girl|underage|aged down|petite child)\b/i.test(x)).join(', ');   // adults only: never in what she should look like   // the same tag twice only wastes the model's attention
    if (curAsset) { curAsset.lastPos = wf['6']?.inputs?.text || ''; curAsset.lastNeg = wf['7']?.inputs?.text || ''; }
    if (cur?.yieldTo && cur.yieldTo !== cur.id) throw Object.assign(new Error('yield'), { pause: true, yield: true });
    while (userBusy()) { setLabel(cur, chatWait()); await sleep(5000); if (cur?.stop) throw Object.assign(new Error('paused'), { pause: true }); }
    if (svc.kobold.state === 'running') await ctx.stop('kobold', 'story-art').catch(() => {});   // hand the GPU to the painter (comes back the moment you chat)
    const job = addJob(kind, wf); job.storyRoom = true; job.story = s.id; job.title = s.title; job.label = curAsset?.label || null;
    while (!job.finishedAt && job.state !== 'done' && job.state !== 'error') { await sleep(1500); if (ctx.queuePaused?.()) setLabel(cur, '⏸ Paused (whole queue)'); if (cur?.stop) { job.cancel = true; throw Object.assign(new Error('paused'), { pause: true }); } }
    if (job.state !== 'done' || !job.outputs?.[0]) throw new Error(job.error || 'image failed');
    return job.outputs[0].url;
  }
  // copy a finished picture into ComfyUI's input folder so it can be a face reference
  async function asFaceRef(url, name) {
    // through ComfyUI's own upload API: the Desktop app keeps its input folder somewhere else than the install folder
    try {
      const buf = await ctx.fetchLocal(url);
      const fd = new FormData(); fd.append('image', new Blob([buf], { type: 'image/png' }), name); fd.append('overwrite', 'true');
      const r = await fetch(`http://127.0.0.1:${CFG.comfy.port}/upload/image`, { method: 'POST', body: fd }).then(r => r.json());
      return r?.name ? (r.subfolder ? r.subfolder + '/' + r.name : r.name) : null;
    } catch (e) { log('Story room: face reference upload failed: ' + e.message); return null; }
  }
  // ----- picture versions: a redo keeps the old picture, so you can switch back or delete the ones you don't like -----
  function assetUrl(s, a) {
    const A = s.assets || {};
    if (a.k === 'cover') return A.cover || null;
    if (a.k === 'portrait') return (s.bible?.cast || []).find(c => c.name === a.who)?.portrait || null;
    if (a.k === 'card') return A.cards?.[a.ep] || null;
    if (a.k === 'location') return A.locations?.[a.loc] || null;
    if (a.k === 'foe') return A.foes?.[a.who] || null;
    if (a.k === 'cg') return a.url || (A.gallery || []).find(g => +g.ep === +a.ep && g.i === a.i)?.url || null;
    return null;
  }
  async function setAssetUrl(s, a, url) {
    const A = s.assets ||= {};
    if (a.k === 'cover') A.cover = url;
    else if (a.k === 'card') (A.cards ||= {})[a.ep] = url;
    else if (a.k === 'location') (A.locations ||= {})[a.loc] = url;
    else if (a.k === 'foe') (A.foes ||= {})[a.who] = url;
    else if (a.k === 'cg') { a.url = url; const g = (A.gallery || []).find(g => +g.ep === +a.ep && g.i === a.i); if (g) g.url = url; }
    else if (a.k === 'portrait') {
      const c = (s.bible?.cast || []).find(c => c.name === a.who); if (!c) throw new Error('She is not in the cast any more');
      c.portrait = url;
      A.faces ||= {}; A.faces[c.name] = await asFaceRef(url, `story_${s.id}_${safe(c.name).replace(/\s+/g, '_')}.png`) || A.faces[c.name];
      // her character card keeps its text (your edits too); only the picture changes
      if (c.file && /\.png$/i.test(c.file) && ctx.cardFromPng) {
        const f = path.join(CHARS, safe(c.file));
        const data = fs.existsSync(f) ? ctx.cardFromPng(fs.readFileSync(f)) : null;
        if (data) c.file = await saveCard({ data, avatar: url, file: c.file, overwrite: true });
      }
    }
  }
  function keepVersion(a, prev) {   // the picture being replaced goes on the version list (newest first)
    if (!prev?.url) return;
    a.versions = [prev, ...(a.versions || []).filter(v => v.url !== prev.url)].slice(0, 30);
  }
  function addSceneArt(s) {
    s.art = { ...(s.art || {}), cg: true }; s.assets ||= {}; s.assets.queue ||= [];
    const have = new Set(s.assets.queue.filter(x => x.k === 'cg').map(x => x.ep + ':' + x.i)); let n = 0;
    (s.bible.episodes || []).forEach(e => (e.key_scenes || []).slice(0, 2).forEach((ks, i) => { if (!have.has(e.n + ':' + i)) { s.assets.queue.push({ k: 'cg', ep: e.n, i, label: `Scene art: episode ${e.n}`, done: false }); n++; } }));
    return n;
  }
  function planAssets(s, w) {
    const q = [], add = (o) => q.push({ ...o, done: false });
    add({ k: 'cover', label: 'Cover art' });
    const drawn = s.bible.cast.filter(c => !c.light);
    drawn.forEach((c, i) => add({ k: 'portrait', who: c.name, label: `Portrait ${i + 1} of ${drawn.length}` }));
    // no full-body art or sprites: nothing used them. Her body stays written in her look profile for any picture that needs it
    s.bible.episodes.forEach(e => add({ k: 'card', ep: e.n, label: `Episode ${e.n} title card` }));
    const locs = [...new Set(s.bible.episodes.map(e => e.location).filter(Boolean))].slice(0, 10);
    locs.forEach((l, i) => add({ k: 'location', loc: l, label: `Location ${i + 1} of ${locs.length}` }));
    (s.bible.foes || []).forEach((f, i) => add({ k: 'foe', who: f.name, label: `${f.type === 'boss' ? 'Boss' : 'Enemy'} art ${i + 1} of ${s.bible.foes.length}` }));
    if (s.art?.cg) s.bible.episodes.forEach(e => (e.key_scenes || []).slice(0, 2).forEach((ks, i) => add({ k: 'cg', ep: e.n, i, label: `Scene art: episode ${e.n}` })));   // optional: off unless picked
    // stickers retired
    // expressions retired: her portrait is used everywhere
    return q;
  }
  async function stAssets(s, w) {
    // a cast member whose profile came out as a man: no card art for him (his queued pictures are dropped)
    for (const c of (s.bible.cast || []).filter(c => !c.light && /^m(ale)?$|^man$/i.test(String(c.gender || '').trim()))) {
      c.light = true; c.image_tags = ''; if (s.assets?.queue) s.assets.queue = s.assets.queue.filter(a => a.who !== c.name || a.done); note(s, `${c.name} is a man: no more pictures for him`); save(s); }
    // older stories: give every drawn woman a look profile (age, height, build, bust...) so redone pictures follow the current rules
    for (const c of (s.bible.cast || []).filter(c => !c.light && !(c.look && typeof c.look === 'object'))) {
      try {
        setLabel(cur, `Appearance profile: ${c.name}`);
        c.look = await askJSON(WRITER, `Character: ${c.name}, ${c.role || ''}, age ${c.age || 25}.\nAppearance: ${c.appearance || ''}\nTags: ${c.image_tags || ''}\n\nWrite her permanent visual profile. She is an adult woman. Keep what her appearance says; if it says nothing about her body use: ${BODY_HINT()}. Return {${BODY_FIELDS},"hair":"color, length, style","eyes":"","skin":"","face":"face shape, marks","outfit":"concrete pieces","accessories":""}`,
          400, 0.4, j => j && (j.hair || j.build));
      } catch (e) { if (e.pause) throw e; c.look = {}; }
      c.look.age = Math.max(20, +c.age || 25);
      c.image_tags = [lookTags(c.look), c.image_tags].filter(Boolean).join(', ');
      save(s);
    }
    for (const c of s.bible.cast || []) c.image_tags = cleanTags(c.look && typeof c.look === 'object' && !c.light ? [lookTags(c.look), stripForcedAge(c.image_tags)].filter(Boolean).join(', ') : c.image_tags, c.gender);   // the look decides her body and age, old baked-in maturity tags go
    for (const f of s.bible.foes || []) f.image_tags = cleanTags(f.image_tags || f.look, '');
    if (!s.artStyle && w?.artStyle?.tags) { s.artStyle = w.artStyle; save(s); }   // a story follows its world's art style unless it picked its own
    s.assets ||= {}; s.assets.queue ||= planAssets(s, w); s.assets.cards ||= {}; s.assets.locations ||= {}; s.assets.foes ||= {}; s.assets.gallery ||= []; s.assets.faces ||= {};
    if (s.assets.queue.some(x => ['sticker', 'expr', 'body', 'sprite'].includes(x.k))) { s.assets.queue = s.assets.queue.filter(x => !['sticker', 'expr', 'body', 'sprite'].includes(x.k)); save(s); }   // stickers, expressions, full bodies and sprites are retired
    if (!s.art?.cg && s.assets.queue.some(x => x.k === 'cg' && !x.done)) { s.assets.queue = s.assets.queue.filter(x => x.k !== 'cg' || x.done); save(s); }   // scene art is optional now
    if (s.assets.queue.some(x => x.k === 'body' || x.k === 'sprite') || (s.bible.cast || []).some(c => c.body || c.sprite)) {   // full body + sprites are retired: scenes and battles use her portrait
      const urls = (s.bible.cast || []).flatMap(c => [c.body, c.sprite]).filter(u => typeof u === 'string' && u.startsWith('/comfy/view'));
      try { if (urls.length && ctx.trashUrls) ctx.trashUrls(urls, 'story_' + s.id + '_bodies'); } catch (e) {}
      s.assets.queue = s.assets.queue.filter(x => x.k !== 'body' && x.k !== 'sprite');
      for (const c of s.bible.cast || []) { delete c.body; delete c.sprite; }
      delete s.assets.bodies; save(s);
    }
    // face references from an earlier run may sit where ComfyUI can't see them: upload them again (resumes after a restart too)
    for (const c of s.bible.cast || []) if (c.portrait && s.assets.faces[c.name]) s.assets.faces[c.name] = await asFaceRef(c.portrait, `story_${s.id}_${safe(c.name).replace(/\s+/g, '_')}.png`) || s.assets.faces[c.name];
    save(s);
    const castBy = (n) => s.bible.cast.find(c => c.name === n), region = (l) => (w?.regions || []).find(r => r.name.toLowerCase() === String(l).toLowerCase() || String(l).toLowerCase().includes(r.name.toLowerCase()));
    const tone = `${s.tone || ''}`.slice(0, 40);
    for (const a of s.assets.queue) { curAsset = a; if (cur?.sceneArt && cur.id === s.id) { cur.sceneArt = false; if (addSceneArt(s)) save(s); }
      if (a.done) continue;
      note(s, a.label);
      const prevPic = (() => { const u = assetUrl(s, a); return u ? { url: u, at: a.paintedAt || null, pos: a.lastPos || '', neg: a.lastNeg || '', style: a.artStyle?.name || '' } : null; })();
      try {
        if (a.k === 'cover') { s.assets.cover = await paint(s, 'image', sdxl(s, `key visual, dramatic, cinematic lighting, ${s.bible.cast.filter(c => c.importance === 'main').slice(0, 2).map(c => c.image_tags).join(', ')}, ${tone}`, 832, 1216)); }
        else if (a.k === 'portrait') {
          const c = castBy(a.who); if (!c) { a.done = true; continue; }
          // 1) her face close-up: card picture, chat avatar and the master face every later picture copies
          const url = await paint(s, 'image', sdxl(s, `solo, 1girl, ${portraitTags(c.image_tags)}, ${portraitTags(sig(s, c.name))}${sig(s, c.name) ? ', ' : ''}(close-up, portrait, head and shoulders, face focus:1.25), looking at viewer, beautiful detailed eyes, detailed face, simple background, white background, soft lighting`, 832, 1216));
          c.portrait = url; s.assets.faces[c.name] = await asFaceRef(url, `story_${s.id}_${safe(c.name).replace(/\s+/g, '_')}.png`);
          // a real character card, so every chat feature (speech rows, voice, expressions) works in play
          const data = { name: c.name, description: `${c.appearance || ''}\n\n${c.role || ''}`.trim(), personality: `${c.personality || ''}\nSpeech: ${c.speech || ''}\nWants: ${c.want || ''}\nFears: ${c.fear || ''}`.trim(),
            scenario: `${s.title}: ${s.logline}`, first_mes: c.first_line || `*${c.name} looks you over.*`, mes_example: '', tags: ['story', s.title],
            creator_notes: `Cast of the story "${s.title}"`, extensions: { nightdeck: { world: s.worldId, story: s.id, role: c.role || '', age: c.age, look: c.look || undefined, image_tags: c.image_tags || '', voice_desc: c.voice || '', kit: c.kit || null } } };
          c.file = await saveCard({ data, avatar: url, file: c.file || null, overwrite: !!c.file });
        }
        else if (a.k === 'card') { const e = s.bible.episodes[a.ep - 1], r = region(e.location);
          s.assets.cards[a.ep] = await paint(s, 'image', sdxl(s, `no humans, scenery, wide shot, ${r ? r.kind + ', ' : ''}${String(e.location || '').toLowerCase()}, ${String(e.opening || '').slice(0, 160)}, cinematic, dramatic sky`, 1216, 832)); }
        else if (a.k === 'location') { const r = region(a.loc);
          s.assets.locations[a.loc] = await paint(s, 'image', sdxl(s, `no humans, scenery, ${r?.kind || ''}, ${String(r?.desc || a.loc).slice(0, 200)}, detailed background, atmospheric`, 1216, 832)); }
        else if (a.k === 'foe') { const f = (s.bible.foes || []).find(x => x.name === a.who);
          s.assets.foes[a.who] = await paint(s, 'image', sdxl(s, `solo, ${f?.image_tags || f?.look || a.who}, full body, battle stance, dynamic pose, dark background${f?.type === 'boss' ? ', imposing, glowing aura' : ''}`, 832, 1216)); }
        else if (a.k === 'cg') { const e = s.bible.episodes[a.ep - 1], ks = e.key_scenes[a.i]; const lead = (ks.who || []).map(castBy).find(Boolean);
          const url = await paint(s, lead && s.assets.faces[lead.name] ? 'imageface' : 'image', sdxl(s, `${ks.art || ks.scene}, ${lead ? lead.image_tags + ', ' + sig(s, lead.name) : ''}cinematic, dramatic lighting`, 1216, 832, lead && s.assets.faces[lead.name]));
          s.assets.gallery = s.assets.gallery.filter(g => !(g.ep === a.ep && (g.i === a.i || g.scene === ks.scene))); s.assets.gallery.push({ ep: a.ep, i: a.i, scene: ks.scene, url, who: (ks.who || []).filter(Boolean) }); a.url = url; }
        if (prevPic && prevPic.url !== assetUrl(s, a)) keepVersion(a, prevPic);
        a.paintedAt = Date.now();
        a.done = true; delete a.redo; delete a.restyle; delete a.editPos; delete a.editNeg;
      } catch (e) { if (e.pause) throw e; a.done = true; a.failed = String(e.message).slice(0, 120); log(`Story room: ${a.label} failed: ${e.message}`); }
      save(s);
    }
  }

  // ---------------- the job runner (one story at a time, others wait in line) ----------------
  const line = [];
  let startFails = 0;
  // new art style for a written story: the art director starts over and every picture is redrawn (cards are updated, not duplicated)
  function restyleApply(s, b) {
    s.artStyle = b.artStyle || null;
    s.art = { ...(s.art || {}), style: b.model || s.art?.style, ...(b.pos != null ? { pos: b.pos } : {}), ...(b.neg != null ? { neg: b.neg } : {}), skip: false };
    if (s.bible) delete s.bible.art;
    // b.only: { kinds: ['cover','portrait','card','location','foe','cg'], who: [girl names] } = redraw just those; nothing given = everything
    const O = b.only && Array.isArray(b.only.kinds) ? b.only : null;
    const pick = (a) => !O || (O.kinds.includes(a.k) && (a.k !== 'portrait' || !Array.isArray(O.who) || O.who.includes(a.who)));
    for (const a of s.assets?.queue || []) if (pick(a)) { a.done = false; a.redo = true; a.restyle = true; delete a.artStyle; delete a.fx; delete a.failed; delete a.editPos; delete a.editNeg; }   // restyle: a redraw, not picture redos
    if (s.assets) { if (!O) s.assets.faces = {}; else for (const a of s.assets.queue || []) if (a.k === 'portrait' && pick(a) && s.assets.faces) delete s.assets.faces[a.who]; s.assets.bodies = {}; }
    s.job = { ...(s.job || {}), stage: STAGES.indexOf(s.job?.stage || 'concept') >= STAGES.indexOf('artdir') ? 'artdir' : s.job?.stage || 'concept' };
    s.repainting = true;
  }
  function runSoon(id) {   // picture redos only need the painter: they go next, and a story being written steps aside after its current step
    if (!cur || cur.id === id) return run(id);
    const i = line.indexOf(id); if (i >= 0) line.splice(i, 1); line.unshift(id);
    const q = load(id); if (q) { q.status = 'queued'; q.progress = { ...(q.progress || {}), label: 'Next: redoing pictures' }; save(q); }
    cur.yieldTo = id; log(`Writers' room: pictures to redo for "${q?.title || id}" go next`);
  }
  async function run(id) {
    if (cur) { if (!line.includes(id) && cur.id !== id) { line.push(id); const q = load(id); if (q && q.status !== 'queued') { q.status = 'queued'; save(q); } } return; }
    cur = { id, stop: false };
    let s = load(id);
    try {
      if (!s) throw new Error('story not found');
      if (s.retryAt && s.retryAt > Date.now()) { s.status = 'queued'; s.progress = { ...(s.progress || {}), label: 'Retrying shortly after an error' }; save(s); await sleep(Math.min(180e3, s.retryAt - Date.now())); }
      const w = loadWorld(s.worldId);
      s.status = 'writing'; s.bible ||= {}; s.job ||= { stage: 'concept' }; s.error = null; save(s);
      log(`Story room: working on "${s.title}" (${s.job.stage})`);
      for (const st of STAGES) {
        if (STAGES.indexOf(st) < STAGES.indexOf(s.job.stage)) continue;
        if (st === 'done') break;
        s.job.stage = st; s.progress = { stage: st, stageName: STAGE_NAME[st], label: STAGE_NAME[st] + '…' }; if (st === 'assets') s.status = 'painting'; save(s);
        const fn = { artdir: stArtDir, concept: stConcept, outline: stOutline, cast: stCast, foes: stFoes, episodes: stEpisodes, tableread: stTableRead, assets: stAssets }[st];
        if ((st === 'assets' || st === 'artdir') && s.art?.skip) continue;
        await fn(s, w); save(s);
        if (st === 'tableread') { s.playable = true; save(s); }
      }
      s.job.stage = 'done'; s.status = 'ready'; s.playable = true; s.progress = { stage: 'done', stageName: 'Done', label: 'Ready to play' }; save(s);
      log(`Story room: "${s.title}" is ready`);
      if (svc.kobold.state === 'paused' && svc.kobold.pausedBy === 'story-art') ensure('kobold', 'story art finished');
    } catch (e) {
      s = load(id) || s;
      if (cur?.restyle) { restyleApply(s, cur.restyle); s.status = 'queued'; s.progress = { ...(s.progress || {}), label: 'Redrawing everything in the new art style' }; if (!line.includes(id)) line.unshift(id); log(`Writers' room: "${s.title}" restarts its art in a new style`); }
      else if (e.yield) { s.status = 'queued'; s.progress = { ...(s.progress || {}), label: 'Waiting: your picture redo goes first' }; if (!line.includes(id)) line.splice(Math.min(1, line.length), 0, id); log(`Writers' room: "${s.title}" steps aside for a picture redo`); }
      else if (e.pause && s.shelve) { delete s.shelve; s.status = s.playable && !(s.assets?.queue || []).some(a => !a.done) ? 'ready' : 'shelved'; s.progress = { ...(s.progress || {}), label: 'Taken out of the queue' }; }
      else if (e.pause) { s.status = 'paused'; s.progress = { ...(s.progress || {}), label: 'Paused' }; }
      else if (s && (s.retries || 0) < 3 && e.message !== 'story not found') {   // overnight: a hiccup (the AI restarting, a cut-off answer) should not end the story
        s.retries = (s.retries || 0) + 1; s.retryAt = Date.now() + 90e3 * s.retries; s.status = 'queued'; s.progress = { ...(s.progress || {}), label: `Retrying (${s.retries}/3) after: ${String(e.message).slice(0, 80)}` };
        if (!line.includes(id)) line.push(id); log(`Story room: "${s.title}" hit "${e.message}", retry ${s.retries}/3 in ${90 * s.retries} s`);
      }
      else { s.status = 'error'; s.error = String(e.message).slice(0, 200); log(`Story room error: ${e.message}`); }
      save(s);
    } finally {
      cur = null; const next = line.shift(); if (next) setTimeout(() => run(next), 1000); else ctx.storyBrain?.(false).catch?.(() => {});
    }
  }
  // resume whatever was interrupted by a restart/crash
  setTimeout(() => {   // the one that was being written goes first, then the queue in the order it was queued
    const all = fs.readdirSync(DIR).filter(f => f.endsWith('.json')).map(f => load(f.replace(/\.json$/, ''))).filter(s => s && ['writing', 'painting', 'queued'].includes(s.status));
    const redo = (s) => s.playable && (s.assets?.queue || []).some(a => a.redo && !a.done) ? 0 : 1;   // picture redos first
    all.sort((a, b) => redo(a) - redo(b) || (a.status === 'queued') - (b.status === 'queued') || (a.updated || 0) - (b.updated || 0)).forEach(s => run(s.id));
  }, 20e3);

  const summary = (s) => ({ id: s.id, title: s.title, logline: s.logline, worldId: s.worldId, episodes: s.episodes, status: s.status, playable: !!s.playable, cover: s.assets?.cover || null,
    progress: { ...(s.progress || {}), pct: pct(s) }, updated: s.updated, created: s.created, error: s.error || null,
    redo: (s.assets?.queue || []).filter(a => a.redo && !a.done && !a.restyle).map(a => a.label || a.k).slice(0, 30), redoN: (s.assets?.queue || []).filter(a => a.redo && !a.done && !a.restyle).length, restyleN: (s.assets?.queue || []).filter(a => a.restyle && !a.done).length });
  const spoilerFree = (s) => ({ ...summary(s), idea: s.idea || '', premise: s.premise, question: s.question, tone: s.tone, acts: s.acts, cast: s.cast, protagonist: s.protagonist, art: s.art, log: (s.log || []).slice(-30),
    review: s.bible?.review || null });

  // ---------------- HTTP ----------------
  async function handle(p, r, res, { json, readBody, serveFile }) {
    if (p === '/api/storyroom' && r.method === 'GET') { json(res, 200, { current: cur ? { id: cur.id, stopping: !!cur.stop } : null, line: [...line] }); return true; }
    if (!p.startsWith('/api/stories')) return false;
    const parts = p.split('/').filter(Boolean), id = safe(parts[2] || ''), act = parts[3] || '';
    const body = async () => JSON.parse((await readBody(r)) || '{}');
    if (!id && r.method === 'GET') { json(res, 200, fs.readdirSync(DIR).filter(f => f.endsWith('.json')).map(f => load(f.slice(0, -5))).filter(Boolean).map(summary).sort((a, b) => (b.updated || 0) - (a.updated || 0))); return true; }
    if (!id && r.method === 'POST') {   // new draft (baseline)
      const b = await body(); const s = { id: 's' + Date.now().toString(36), created: Date.now(), status: 'draft', ...b, bible: null, assets: null, log: [] };
      save(s); json(res, 200, summary(s)); return true;
    }
    const s = load(id); if (!s) { json(res, 404, { error: 'no such story' }); return true; }
    if (!act && r.method === 'GET') { json(res, 200, spoilerFree(s)); return true; }
    if (act === 'bible' && r.method === 'GET') { json(res, 200, { bible: s.bible || {}, assets: s.assets || {}, log: s.log || [] }); return true; }   // "peek": spoilers
    if (act === 'play' && r.method === 'GET') {   // what the game needs to run it (the client keeps it hidden from the player)
      json(res, 200, { id: s.id, title: s.title, worldId: s.worldId, protagonist: s.protagonist, concept: s.bible?.concept || null, outline: s.bible?.outline || [], episodes: s.bible?.episodes || [],
        cast: (s.bible?.cast || []).map(c => ({ name: c.name, role: c.role, file: c.file, look: c.look || null, body: c.body || null, importance: c.importance, kit: c.kit, portrait: c.portrait, sprite: c.sprite || null, gender: c.gender || '', episodes: c.episodes, secret: c.secret, want: c.want })),
        foes: s.bible?.foes || [], elements: s.bible?.elements || [], art: s.bible?.art || null, artStyle: s.artStyle || null, economy: s.economy !== false, assets: s.assets || {} }); return true;
    }
    if (!act && r.method === 'PUT') {   // edit baseline (only while it is a draft)
      const b = await body(); if (s.status !== 'draft' && !b.force) { json(res, 409, { error: 'already written' }); return true; }
      for (const k of ['title', 'logline', 'premise', 'question', 'tone', 'acts', 'cast', 'episodes', 'protagonist', 'art', 'artStyle', 'worldId', 'idea', 'economy']) if (k in b) s[k] = b[k];
      save(s); json(res, 200, summary(s)); return true;
    }
    if (act === 'repaint' && r.method === 'POST') {   // redo the pictures that failed (a finished story stays playable meanwhile)
      const b = await body().catch(() => ({})), Q = s.assets?.queue || [];
      const failed = Array.isArray(b.items) ? b.items.map(i => Q[+i]).filter(Boolean) : Q.filter(a => a.failed);   // chosen pictures, or every failed one
      if (!failed.length) { json(res, 200, { ...summary(s), repaint: 0 }); return true; }
      failed.forEach(a => { a.redo = true; delete a.restyle; });
      for (const [i, fx] of Object.entries(b.fxs || {})) { const a = Q[+i]; if (a && fx && typeof fx === 'object') { a.fx = { speed: !!fx.speed, detail: !!fx.detail, negemb: !!fx.negemb, vaefix: !!fx.vaefix, pose: typeof fx.pose === 'string' ? fx.pose.slice(0, 200) : undefined, styleRef: typeof fx.styleRef === 'string' ? fx.styleRef.slice(0, 200) : undefined };
        const num = (v, lo, hi) => { const n = +v; return v !== '' && v != null && isFinite(n) && n >= lo && n <= hi ? n : undefined; };
        Object.assign(a.fx, { steps: num(fx.steps, 1, 80), cfg: num(fx.cfg, 0.5, 20), seed: num(fx.seed, 0, 1e15), detailW: num(fx.detailW, -3, 3), poseW: num(fx.poseW, 0, 2), styleWeight: num(fx.styleWeight, 0, 2), faceWeight: num(fx.faceWeight, 0, 1.2), fixDenoise: num(fx.fixDenoise, 0, 0.8),
          sampler: /^[a-z0-9_]{2,30}$/.test(fx.sampler || '') ? fx.sampler : undefined, scheduler: /^[a-z0-9_]{2,20}$/.test(fx.scheduler || '') ? fx.scheduler : undefined,
          quality: ['auto', 'high', 'fast'].includes(fx.quality) ? fx.quality : undefined, faceFix: fx.faceFix === false ? false : undefined }); } }   // add-ons picked for this redo
      for (const [i, st] of Object.entries(b.styles || {})) { const a = Q[+i]; if (a && st && typeof st === 'object' && st.model) a.artStyle = { model: String(st.model), preset: st.preset || '', name: String(st.name || '').slice(0, 60), tags: String(st.tags || '').slice(0, 400), neg: String(st.neg || '').slice(0, 300) }; }   // this picture in another style / model
      for (const [i, pr] of Object.entries(b.prompts || {})) { const a = Q[+i]; if (a && pr) { if (typeof pr.pos === 'string' && pr.pos.trim()) a.editPos = pr.pos.slice(0, 4000); if (typeof pr.neg === 'string' && pr.neg.trim()) a.editNeg = pr.neg.slice(0, 4000); } }
      failed.forEach(a => { a.done = false; delete a.failed; });
      s.job ||= {}; s.job.stage = 'assets'; s.repainting = true; s.status = cur ? 'queued' : 'writing'; save(s); runSoon(s.id);
      json(res, 200, { ...summary(s), repaint: failed.length }); return true;
    }
    if (act === 'version' && r.method === 'POST') {   // { qi, url, op: 'use' | 'delete' }: switch a picture back to an older version, or delete one
      const b = await body().catch(() => ({})), Q = s.assets?.queue || [], a = Q[+b.qi];
      if (!a) { json(res, 404, { error: 'No such picture' }); return true; }
      if (cur?.id === s.id || (a.redo && !a.done)) { json(res, 409, { error: 'The writers\' room is painting this story right now: try again when it is done' }); return true; }
      const curUrl = assetUrl(s, a), now = { url: curUrl, at: a.paintedAt || null, pos: a.lastPos || '', neg: a.lastNeg || '', style: a.artStyle?.name || '' };
      const V = a.versions || [], v = V.find(x => x.url === b.url);
      const use = async (x) => {   // x becomes the picture in use; the current one goes on the list
        await setAssetUrl(s, a, x.url);
        a.versions = [now, ...V.filter(y => y.url !== x.url && y.url !== curUrl)].filter(y => y.url);
        a.lastPos = x.pos || ''; a.lastNeg = x.neg || ''; a.paintedAt = x.at || null;
      };
      try {
        if (b.op === 'use') { if (!v) { json(res, 404, { error: 'That version is gone' }); return true; } await use(v); }
        else if (b.op === 'adopt') {   // any picture (a remake, a gallery picture…) becomes this one; the current one is kept as a version
          if (typeof b.url !== 'string' || !/^\/(comfy\/view\?|characters\/)/.test(b.url)) { json(res, 400, { error: 'Not a NIGHTDECK picture' }); return true; }
          if (b.url === curUrl) { json(res, 200, { ok: true, url: curUrl, versions: V }); return true; }
          await use({ url: b.url, at: Date.now(), pos: '', neg: '' }); a.lastPos = ''; a.lastNeg = ''; a.paintedAt = Date.now();
        }
        else if (b.op === 'delete') {
          if (b.url === curUrl) {   // deleting the one in use: the newest older one takes its place
            if (!V.length) { json(res, 400, { error: 'It is the only picture: make a new one first' }); return true; }
            await use(V[0]); a.versions = a.versions.filter(y => y.url !== curUrl);
          } else if (v) a.versions = V.filter(y => y.url !== b.url);
          else { json(res, 404, { error: 'That version is gone' }); return true; }
          try { if (ctx.trashUrls) ctx.trashUrls([b.url], 'story_' + s.id + '_versions'); } catch (e) {}
        } else { json(res, 400, { error: 'op must be use or delete' }); return true; }
      } catch (e) { json(res, 500, { error: e.message }); return true; }
      save(s); json(res, 200, { ok: true, url: assetUrl(s, a), versions: a.versions || [] }); return true;
    }
    if (act === 'fill') {   // older stories: what newer features are missing (look profiles, full-body art, sprites cut from it) and queue just those
      const drawn = (s.bible?.cast || []).filter(c => !c.light && c.portrait), Q = s.assets?.queue;
      const need = { looks: drawn.filter(c => !(c.look && typeof c.look === 'object' && Object.keys(c.look).length > 1)).length, bodies: 0, names: drawn.filter(c => false).map(c => c.name) };
      const busy = cur?.id === s.id || line.includes(s.id) || !Q;
      if (r.method === 'GET') { json(res, 200, { ...need, busy }); return true; }
      if (busy) { json(res, 200, { ...need, busy, queued: 0 }); return true; }
      let n = 0;
      for (const c of []) {   // full body + sprites retired   // body first, then her sprite cut out of it (moved to the end so it runs after the body)
        for (let i = Q.length - 1; i >= 0; i--) if (Q[i].who === c.name && (Q[i].k === 'body' || Q[i].k === 'sprite')) Q.splice(i, 1);
        Q.push({ k: 'body', who: c.name, label: `Full body: ${c.name}`, done: false }, { k: 'sprite', who: c.name, label: `Sprite: ${c.name}`, done: false }); n += 2;
      }
      if (!n && !need.looks) { json(res, 200, { ...need, busy, queued: 0 }); return true; }
      s.job ||= {}; s.job.stage = 'assets'; s.repainting = true; s.status = cur ? 'queued' : 'writing'; save(s); runSoon(s.id);
      json(res, 200, { ...need, busy, queued: n }); return true;
    }
    if (act === 'shelve' && r.method === 'POST') {   // out of the queue, nothing deleted: Resume puts it back
      const i = line.indexOf(s.id); if (i >= 0) line.splice(i, 1);
      if (cur?.id === s.id) { cur.stop = true; s.shelve = true; save(s); }
      else { s.status = s.playable && !(s.assets?.queue || []).some(a => !a.done && !a.redo) ? 'ready' : 'shelved'; s.progress = { ...(s.progress || {}), label: 'Taken out of the queue' }; save(s); }
      for (const j of jobs.values()) if (j.story === s.id && !j.finishedAt) j.cancel = true;
      json(res, 200, { ok: true }); return true;
    }
    if (act === 'dropcard' && r.method === 'POST') {   // a cast member keeps their part in the story but loses card and pictures
      const b = await body().catch(() => ({})), c = (s.bible?.cast || []).find(x => x.name === b.name); if (!c) { json(res, 404, { error: 'not in the cast' }); return true; }
      const file = c.file || null; Object.assign(c, { light: true, image_tags: '' }); delete c.file; delete c.portrait; delete c.body; delete c.sprite;
      if (s.assets?.faces) delete s.assets.faces[c.name]; if (s.assets?.queue) s.assets.queue = s.assets.queue.filter(a => a.who !== c.name);
      save(s); json(res, 200, { ok: true, file }); return true;
    }
    if (act === 'sceneart' && r.method === 'POST') {   // optional scene art, added later from the story hub
      if (!s.bible?.episodes) { json(res, 400, { error: 'The story is not written yet' }); return true; }
      if (cur?.id === s.id) { cur.sceneArt = true; json(res, 200, { ok: true, queued: -1 }); return true; }   // the running story adds them itself
      const n = addSceneArt(s);
      if (n) { s.job ||= {}; s.job.stage = 'assets'; s.repainting = true; s.status = cur ? 'queued' : 'writing'; save(s); runSoon(s.id); } else save(s);
      json(res, 200, { ok: true, queued: n }); return true;
    }
    if (act === 'restyle' && r.method === 'POST') {
      const b = await body(); const n = (s.assets?.queue || []).filter(a => !b.only?.kinds || (b.only.kinds.includes(a.k) && (a.k !== 'portrait' || !b.only.who || b.only.who.includes(a.who)))).length;
      if (cur?.id === s.id) { cur.restyle = b; cur.stop = true; for (const j of jobs.values()) if (j.story === s.id && !j.finishedAt) j.cancel = true; }
      else { restyleApply(s, b); s.status = cur ? 'queued' : 'writing'; save(s); runSoon(s.id); }
      log(`Writers' room: "${s.title}" gets a new art style (${b.artStyle?.name || b.model || 'default'}), ${n} pictures to redraw`);
      json(res, 200, { ok: true, pictures: n }); return true;
    }
    if (act === 'unredo' && r.method === 'POST') {   // forget picture redos (the old pictures stay)
      let n = 0; for (const a of s.assets?.queue || []) if (a.redo && !a.done && !a.restyle) { a.redo = false; a.done = true; delete a.editPos; delete a.editNeg; n++; }
      if (cur?.id === s.id && s.playable) { cur.stop = true; s.shelve = true; }
      { const i = line.indexOf(s.id); if (i >= 0 && s.playable) line.splice(i, 1); }
      if (cur?.id !== s.id && s.playable) s.status = 'ready';
      save(s); for (const j of jobs.values()) if (j.story === s.id && !j.finishedAt) j.cancel = true;
      json(res, 200, { ok: true, cancelled: n }); return true;
    }
    if (act === 'start' && r.method === 'POST') { if (s.status === 'ready') { json(res, 200, summary(s)); return true; } s.status = cur ? 'queued' : 'writing'; save(s); run(s.id); json(res, 200, summary(s)); return true; }
    if (act === 'first' && r.method === 'POST') { const i = line.indexOf(s.id); if (i > 0) { line.splice(i, 1); line.unshift(s.id); } json(res, 200, { ok: true, line: [...line] }); return true; }   // next in line
    if (act === 'pause' && r.method === 'POST') { if (cur?.id === s.id) cur.stop = true; else { const i = line.indexOf(s.id); if (i >= 0) line.splice(i, 1); s.status = 'paused'; save(s); } json(res, 200, { ok: true }); return true; }
    if (act === 'rewrite' && r.method === 'POST') {   // start over from a stage (e.g. redo the art)
      const b = await body(); const st = STAGES.includes(b.stage) ? b.stage : 'concept';
      if (cur?.id === s.id) { json(res, 409, { error: 'busy' }); return true; }
      const KEYS = { artdir: ['art'], concept: ['concept'], outline: ['outline'], cast: ['elements', 'cast'], foes: ['foes'], episodes: ['episodes'], tableread: ['review'] };
      s.bible ||= {}; for (const k of STAGES.slice(STAGES.indexOf(st))) for (const x of (KEYS[k] || [])) delete s.bible[x];
      if (STAGES.indexOf(st) <= STAGES.indexOf('assets')) s.assets = null; s.playable = false; s.status = 'writing';
      s.job = { stage: st }; save(s); run(s.id); json(res, 200, { ok: true }); return true;
    }
    if (!act && r.method === 'DELETE') {
      if (cur?.id === s.id) cur.stop = true; DELETED.add(s.id); { const i = line.indexOf(s.id); if (i >= 0) line.splice(i, 1); }
      for (const j of jobs.values()) if (j.story === s.id && !j.finishedAt) j.cancel = true;   // its pictures stop
      let pics = 0; try { pics = ctx.trashUrls ? ctx.trashUrls([...JSON.stringify(s).matchAll(/\/comfy\/view\?[^"\\]+/g)].map(m => m[0]), 'story_' + s.id + '_pictures') : 0; } catch (e) {}
      const t = path.join(ROOT, 'data', 'trash'); fs.mkdirSync(t, { recursive: true }); fs.renameSync(file(s.id), path.join(t, 'story_' + s.id + '.json'));
      json(res, 200, { ok: true, pictures: pics }); return true;
    }
    json(res, 404, { error: 'unknown' }); return true;
  }
  return { handle, userChatted: () => { lastUserLLM = Date.now(); }, running: () => cur?.id || null, inCall: () => inCall };
};

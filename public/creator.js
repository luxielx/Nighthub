// NIGHTDECK Character Creator: AI-assisted cards, scenarios, lorebooks, avatars/covers and voices.
(() => {
const CR = { file: null, avatar: null, cover: null, avatars: [], covers: [], lore: [], busy: false };
const F = ['name', 'tags', 'age', 'description', 'personality', 'scenario', 'first_mes', 'alternate_greetings', 'mes_example', 'system_prompt', 'creator_notes', 'image_tags', 'cover_tags', 'voice_desc'];
const field = (k) => document.getElementById('cr_' + k);
const val = (k) => (field(k)?.value || '').trim();
const setVal = (k, v) => { const el = field(k); if (el) { el.value = v ?? ''; el.dispatchEvent(new Event('input')); } };

const SYS = `You are an expert character designer for immersive, private roleplay. You create vivid, specific, original characters with distinct voices, quirks, desires and contradictions. Every character is an adult (18 or older, use the age given) and must never be described as a child or with childlike traits. Mature and romantic themes are fine when the idea calls for them. Follow the requested output format exactly.`;

// ---------- LLM ----------
async function ask(user, { max = 800, temp = 0.85, system = SYS } = {}) {
  while (true) {
    const r = await fetch('/kobold/v1/chat/completions', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages: [{ role: 'system', content: system }, { role: 'user', content: user }], max_tokens: max, temperature: temp, min_p: 0.05, rep_pen: 1.05 }) });
    if (r.status === 503) { progress('⏸ Chat AI is paused for a GPU job, waiting…'); await sleep(2000); continue; }
    if (!r.ok) throw new Error('The chat AI is not available');
    const j = await r.json(); return (j.choices?.[0]?.message?.content || '').trim();
  }
}
function parseJSON(t) {
  const a = t.indexOf('{'), b = t.lastIndexOf('}');
  if (a < 0 || b < a) throw new Error('no JSON');
  let s = t.slice(a, b + 1);
  try { return JSON.parse(s); } catch (e) {}
  s = s.replace(/,\s*([}\]])/g, '$1').replace(/[“”]/g, '"').replace(/\n/g, '\\n').replace(/\\n\s*(["}\]])/g, '$1').replace(/([{,\[])\\n\s*/g, '$1');
  return JSON.parse(s);
}
async function askJSON(user, opts) {
  for (let i = 0; i < 3; i++) {
    const t = await ask(user + (i ? '\n\nIMPORTANT: reply with ONE valid JSON object only, no commentary, no code fences.' : ''), { ...opts, temp: i ? 0.6 : (opts?.temp ?? 0.85) });
    try { return parseJSON(t); } catch (e) {}
  }
  throw new Error('The AI did not return valid data. Try again.');
}
function brief() {
  return [`Name: ${val('name') || '(not named yet)'}`, `Age: ${val('age') || '?'}`, val('tags') && `Tags: ${val('tags')}`, val('description') && `Description:\n${val('description')}`,
    val('personality') && `Personality: ${val('personality')}`, val('scenario') && `Scenario: ${val('scenario')}`].filter(Boolean).join('\n');
}
const ideaText = () => `Idea: ${val('idea') || 'surprise me with something original'}\nSetting/genre: ${$('#crGenre').value}\nTone: ${$('#crTone').value}\nAge: ${Math.max(18, +val('age') || 24)}`;

// ---------- generation steps ----------
const STEPS = [
  ['profile', 'Profile & appearance', async () => {
    const j = await askJSON(`${ideaText()}\n\nCreate the character. Return JSON:\n{"name": "first and last name fitting the setting", "tags": ["6-10 short tags"], "description": "3 rich paragraphs: (1) striking physical appearance — face, hair, eyes, body, style, outfit, distinctive details; (2) background, job, life situation; (3) secrets, desires, habits, how she acts around {{user}}", "personality": "8-12 comma-separated traits, then one sentence about her inner contradiction"}`, { max: 900 });
    setVal('name', j.name); setVal('tags', (j.tags || []).join(', ')); setVal('description', j.description); setVal('personality', j.personality);
  }],
  ['story', 'Scenario & greetings', async () => {
    const j = await askJSON(`${brief()}\n\nWrite the opening of the roleplay. Return JSON:\n{"scenario": "2-4 sentences: where and when the story starts, the situation between {{char}} and {{user}}, what's at stake", "first_mes": "the first message from {{char}}: 2-3 paragraphs, *actions in asterisks*, spoken lines in DOUBLE quotes, vivid sensory detail, ends with a hook that invites {{user}} to respond; never speak or act for {{user}}", "alternate_greetings": ["a different opening scene, same format", "another different opening scene"]}`, { max: 1400 });
    setVal('scenario', j.scenario); setVal('first_mes', normQuotes(j.first_mes)); setVal('alternate_greetings', (j.alternate_greetings || []).map(normQuotes).join('\n\n---\n\n'));
  }],
  ['dialogue', 'Example dialogue', async () => {
    const t = await ask(`${brief()}\n\nWrite 2 short example exchanges that show exactly how {{char}} talks (vocabulary, rhythm, humor, flirting style). Format strictly:\n<START>\n{{user}}: ...\n{{char}}: *action* "dialogue"\n<START>\n{{user}}: ...\n{{char}}: ...\nOutput only the examples.`, { max: 600 });
    setVal('mes_example', normDialogue(t.slice(t.indexOf('<START>') >= 0 ? t.indexOf('<START>') : 0)));
  }],
  ['lore', 'Lorebook', async () => { await genLore(6); }],
  ['look', 'Picture tags & voice', async () => {
    const list = (voices || []).filter(v => v.ready).map(v => `${v.id}: ${v.name}, ${v.desc}`).join('\n');
    const j = await askJSON(`${brief()}\n\nReturn JSON:\n{"image_tags": "25-40 Danbooru tags for a portrait of her for an anime image model: start with 1girl, solo, then hair, eyes, face, body, outfit, expression, pose, background, lighting. Adult woman.", "cover_tags": "25-40 Danbooru tags for a wide cinematic cover scene of her in the scenario's setting", "voice_desc": "one sentence describing her ideal voice: age (adult), accent, pitch, texture, pace, attitude", "voice_match": "the id of the closest existing voice from this list, or empty"}\n\nExisting voices:\n${list || '(none)'}`, { max: 700 });
    setVal('image_tags', tidyTags(j.image_tags)); setVal('cover_tags', tidyTags(j.cover_tags)); setVal('voice_desc', j.voice_desc);
    if (j.voice_match && voices.some(v => v.id === j.voice_match && v.ready)) { $('#crVoice').value = j.voice_match; renderPreview(); }
  }],
];
function normDialogue(t) {
  const first = (val('name').split(/\s+/)[0] || '').toLowerCase(), full = val('name').toLowerCase();
  return t.split('\n').map(l => {
    const m = l.match(/^\s*([^:<*"{]{1,30}):\s?(.*)$/); if (!m) return l;
    const who = m[1].trim().toLowerCase();
    return (who === first || who === full || who === 'char' ? '{{char}}' : '{{user}}') + ': ' + m[2];
  }).join('\n');
}
const tidyTags = (t) => String(t || '').replace(/_/g, ' ').replace(/\s*,\s*/g, ', ').trim();
const tidyTitle = (t) => String(t || 'Entry').replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
function progress(t) { $('#crProgress').innerHTML = t; }
async function generateAll() {
  if (CR.busy) return; CR.busy = true; $('#crGen').disabled = true;
  const done = new Set();
  const draw = (cur, err) => progress(STEPS.map(([k, label]) => `<div class="step">${done.has(k) ? '✓' : k === cur ? '<span class="spin"></span>' : '·'} ${label}</div>`).join('') + (err ? `<p class="err">⚠️ ${esc(err)}</p>` : ''));
  try {
    for (const [k, , fn] of STEPS) { draw(k); tab(k === 'profile' ? 'profile' : k === 'story' || k === 'dialogue' ? 'story' : k === 'lore' ? 'lore' : 'look'); await fn(); done.add(k); }
    draw(); toast('✨ Character drafted. Edit anything, make an avatar, then Save.');
  } catch (e) { draw(null, e.message); }
  CR.busy = false; $('#crGen').disabled = false; renderPreview();
}

// ---------- single field rewrite ----------
const FIELD_HELP = {
  name: 'a fitting first and last name', tags: '6-10 comma-separated short tags', description: '3 rich paragraphs: appearance, background, secrets/desires',
  personality: '8-12 comma-separated traits and one sentence about her inner contradiction', scenario: '2-4 sentences setting up the opening situation between {{char}} and {{user}}',
  first_mes: 'the opening message: 2-3 paragraphs, *actions*, "dialogue", ends with a hook, never acts for {{user}}', alternate_greetings: 'two alternative opening messages separated by a line containing only ---',
  mes_example: '2 example exchanges in <START> / {{user}}: / {{char}}: format', system_prompt: 'optional extra instructions for the AI about how to play her (style, pacing, boundaries)',
  creator_notes: 'a short note about the character for the user', image_tags: '25-40 Danbooru tags for her portrait (1girl, solo, ...)', cover_tags: '25-40 Danbooru tags for a wide cinematic scene', voice_desc: 'one sentence describing her voice',
};
function askHow(k, btn) {
  const lbl = btn.closest('.crf'); let box = lbl.querySelector('.howbox');
  if (box) { box.remove(); return; }
  box = document.createElement('div'); box.className = 'howbox';
  box.innerHTML = `<input placeholder="How? e.g. make her more teasing, shorter, add a tattoo… (empty = just improve)"><button class="primary sm">Rewrite</button>`;
  lbl.insertBefore(box, lbl.querySelector('textarea,input:not(.howbox input)'));
  const go = () => { const how = box.querySelector('input').value.trim(); box.remove(); rewrite(k, btn, how); };
  box.querySelector('button').onclick = go; box.querySelector('input').onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); go(); } };
  box.querySelector('input').focus();
}
async function rewrite(k, btn, how = '') {
  btn.disabled = true; btn.textContent = '…';
  try {
    let t = await ask(`${brief()}\n\nCurrent ${k}:\n${val(k) || '(empty)'}\n\nRewrite the ${k} field as ${FIELD_HELP[k] || 'appropriate'}.${how ? ' Instruction: ' + how : ' Make it more vivid, specific and alive.'}\nOutput only the new ${k} text, nothing else.`, { max: k === 'first_mes' || k === 'alternate_greetings' || k === 'description' ? 1000 : 500 });
    t = t.replace(/^```\w*\n?|```$/g, '').replace(new RegExp('^' + k + ':\\s*', 'i'), '').trim();
    if (k === 'name') t = t.split('\n')[0].replace(/["*]/g, '');
    if (k === 'mes_example') t = normDialogue(t);
    if (k === 'image_tags' || k === 'cover_tags') t = tidyTags(t);
    setVal(k, t); renderPreview();
  } catch (e) { toast('⚠️ ' + e.message); }
  btn.disabled = false; btn.textContent = '✨';
}

// ---------- lorebook ----------
async function genLore(n = 4) {
  const existing = CR.lore.map(e => e.name).join(', ');
  const j = await askJSON(`${brief()}\n\nCreate ${n} lorebook entries that make this world feel real: important places, people in her life, factions/organizations, objects, secrets and history.${existing ? ' Do not repeat: ' + existing + '.' : ''} Each entry is injected into the AI's memory when one of its keywords appears in the chat. Return JSON:\n{"entries": [{"name": "short title", "keys": ["3-5 lowercase trigger words or names"], "content": "2-4 factual sentences written as world knowledge"}]}`, { max: 1400 });
  for (const e of (j.entries || [])) if (e?.content) CR.lore.push({ name: tidyTitle(e.name), keys: (e.keys || []).map(String), content: e.content, enabled: true });
  renderLore();
}
function renderLore() {
  $('#crLore').innerHTML = CR.lore.map((e, i) => `<div class="lore">
    <div class="row"><input data-l="${i}" data-f="name" value="${esc(e.name)}" placeholder="Title"><label class="chk"><input type="checkbox" data-l="${i}" data-f="enabled" ${e.enabled !== false ? 'checked' : ''}> on</label>
    <label class="chk" title="Always included, no keyword needed"><input type="checkbox" data-l="${i}" data-f="constant" ${e.constant ? 'checked' : ''}> always</label>
    <button class="ghost sm" data-lx="${i}" title="Expand with AI">✨</button><button class="ghost sm" data-ld="${i}" title="Delete">✕</button></div>
    <input data-l="${i}" data-f="keys" value="${esc(e.keys.join(', '))}" placeholder="Trigger keywords, comma separated">
    <textarea data-l="${i}" data-f="content" rows="3">${esc(e.content)}</textarea></div>`).join('') || '<p class="hint">No entries yet. Lore entries are facts about places, people and secrets. They are fed to the AI only when their keywords come up, so the world stays consistent without wasting memory.</p>';
  document.querySelectorAll('#crLore [data-l]').forEach(el => el.oninput = el.onchange = () => {
    const e = CR.lore[+el.dataset.l], f = el.dataset.f;
    e[f] = el.type === 'checkbox' ? el.checked : f === 'keys' ? el.value.split(',').map(x => x.trim()).filter(Boolean) : el.value;
  });
  document.querySelectorAll('#crLore [data-ld]').forEach(b => b.onclick = () => { CR.lore.splice(+b.dataset.ld, 1); renderLore(); });
  document.querySelectorAll('#crLore [data-lx]').forEach(b => b.onclick = async () => {
    const e = CR.lore[+b.dataset.lx]; b.disabled = true; b.textContent = '…';
    try { e.content = await ask(`${brief()}\n\nLorebook entry "${e.name}" (keys: ${e.keys.join(', ')}):\n${e.content}\n\nExpand it into 3-5 vivid, factual sentences of world knowledge. Output only the text.`, { max: 400 }); renderLore(); }
    catch (x) { toast('⚠️ ' + x.message); b.disabled = false; b.textContent = '✨'; }
  });
}

// ---------- visuals ----------
async function genImage(kind) {
  const tags = val(kind === 'avatar' ? 'image_tags' : 'cover_tags') || val('image_tags');
  const o = await genDialog({ kind: 'image', ctx: kind, base: tags, size: kind === 'avatar' ? '832x1216' : '1216x832', count: 2, title: kind === 'avatar' ? '🎨 Avatar options' : '🖼️ Cover options' });
  if (!o) return;
  const list = kind === 'avatar' ? CR.avatars : CR.covers;
  const slots = Array.from({ length: o.count }, () => ({ job: 'Queued…' }));
  list.unshift(...slots); renderVisuals();
  await runImages(o, (i, x, e) => {
    const at = list.indexOf(slots[i]); if (at < 0) return;
    if (e || !x) { list.splice(at, 1); if (e) toast('⚠️ ' + e.message); }
    else if (x.kind === 'job') slots[i].job = x.label;
    else { list[at] = { url: x.url }; slots[i] = list[at]; if (kind === 'avatar' && !CR.avatar) CR.avatar = x.url; if (kind === 'cover' && !CR.cover) CR.cover = x.url; }
    renderVisuals(); renderPreview();
  });
}
function renderVisuals() {
  const draw = (list, sel, kind) => list.map((x, i) => x.job ? `<div class="cand job"><span class="spin"></span>${esc(x.job)}</div>`
    : `<img class="cand ${x.url === sel ? 'sel' : ''}" src="${x.url}" data-pick="${kind}:${i}">`).join('');
  $('#crAvatars').innerHTML = draw(CR.avatars, CR.avatar, 'avatar') || '<p class="hint">No avatar yet.</p>';
  $('#crCovers').innerHTML = draw(CR.covers, CR.cover, 'cover') || '<p class="hint">No cover yet (optional, used as the banner).</p>';
  document.querySelectorAll('[data-pick]').forEach(img => img.onclick = () => {
    const [k, i] = img.dataset.pick.split(':'); if (k === 'avatar') CR.avatar = CR.avatars[+i].url; else CR.cover = CR.covers[+i].url;
    renderVisuals(); renderPreview();
  });
}

// ---------- voice ----------
function renderVoicePick() {
  const sel = $('#crVoice'), cur = sel.value;
  const ready = (voices || []).filter(v => v.ready);
  sel.innerHTML = '<option value="">(choose later)</option>' + ready.map(v => `<option value="${v.id}">${esc(v.name)} · ${esc(v.group)}</option>`).join('');
  sel.value = ready.some(v => v.id === cur) ? cur : '';
  $('#crVoiceInfo').textContent = ready.find(v => v.id === sel.value)?.desc || '';
}
// pick the closest voice by matching words in her card against each voice's description (no AI needed)
const VOICE_WORDS = { japanese: /japan|tokyo|kyoto|osaka|edo|heian|samurai|shrine|miko|yokai/, chinese: /china|chinese|tang|ming|wuxia|xianxia|cultivat|jade|sect/, korean: /korea|joseon|seoul/, british: /brit|english lady|london|victorian/, american: /america|new york|california/,
  soft: /soft|gentle|kind|tender|quiet/, shy: /shy|timid|bashful|reserved|introvert/, breathy: /breathy|whisper|asmr|intimate/, husky: /husky|smoky|raspy|rough/, sultry: /sultry|seductive|sensual|alluring|flirt/,
  cute: /cute|sweet|bubbly|cheerful|genki/, playful: /playful|teas|mischiev|bratty|tsundere/, elegant: /elegant|refined|noble|graceful|lady|princess|aristocrat/, confident: /confident|bold|dominant|commanding|proud|arrogant/,
  calm: /calm|stoic|composed|cool|aloof/, warm: /warm|caring|motherly|nurturing/, mature: /mature|older|thirties|widow|teacher|boss|queen/, young: /young|twenty|student|college/ };
function voiceScore(v, text, age) {
  const d = `${v.name} ${v.group} ${v.desc}`.toLowerCase(); let sc = 0;
  for (const [w, re] of Object.entries(VOICE_WORDS)) if (re.test(text) && (d.includes(w) || re.test(d))) sc += /japanese|chinese|korean|british|american/.test(w) ? 3 : 2;
  if (age >= 30 && /mature|thirties|older/.test(d)) sc += 3; if (age && age < 26 && /young|early twenties/.test(d)) sc += 3;
  return sc;
}
async function suggestVoice() {
  const ready = (voices || []).filter(v => v.ready); if (!ready.length) return toast('No voices ready yet (Settings → Voices)');
  const text = ['description', 'personality', 'scenario', 'voice_desc', 'tags'].map(k => val(k)).join(' ').toLowerCase(), age = +val('age') || 0;
  const best = ready.map(v => ({ v, sc: voiceScore(v, text, age) })).sort((a, b) => b.sc - a.sc)[0];
  $('#crVoice').value = best.v.id; renderVoicePick();
  toast(best.sc ? `🎙️ ${best.v.name}: closest match to her card (${best.v.group})` : `🎙️ ${best.v.name}: nothing in her card points to a voice; pick one or design a custom voice`);
}
async function designVoice() {
  const desc = val('voice_desc'); if (!desc) return toast('Write or generate a voice description first.');
  const name = (val('name').split(/\s+/)[0] || 'Custom');
  const r = await fetch('/api/voices', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, desc: `${desc} She is an adult woman.` }) }).then(r => r.json());
  if (r.error) return toast(r.error);
  toast(`🎙️ Designing ${name}'s voice… about a minute.`);
  const b = $('#crVDesign'); b.disabled = true;
  for (let i = 0; i < 200; i++) {
    await sleep(3000); await loadVoices();
    if (voices.some(v => v.id === r.id && v.ready) && voiceInfo?.setup?.state !== 'running') { renderVoicePick(); $('#crVoice').value = r.id; renderVoicePick(); renderPreview(); toast(`✓ ${name}'s voice is ready`); break; }
    if (voiceInfo?.setup?.state === 'error') { toast('⚠️ ' + voiceInfo.setup.error); break; }
  }
  b.disabled = false;
}

// ---------- preview, load, save ----------
function renderPreview() {
  const cover = CR.cover, av = CR.avatar;
  $('#crPrev').innerHTML = `<div class="pcover" style="${cover ? `background-image:url('${cover}')` : ''}"></div>
    <div class="pbody">${av ? `<img class="pav" src="${av}">` : '<div class="pav ini">?</div>'}
    <h3>${esc(val('name') || 'Unnamed')}</h3><p class="hint">${esc(val('age') ? val('age') + ' · ' : '')}${esc(val('tags'))}</p>
    <p class="pdesc">${esc(val('description').slice(0, 260))}${val('description').length > 260 ? '…' : ''}</p>
    <p class="hint">📚 ${CR.lore.length} lore entries · 🎙️ ${esc(voices.find(v => v.id === $('#crVoice').value)?.name || 'no voice')}</p></div>`;
  $('#crVoiceInfo').textContent = (voices || []).find(v => v.id === $('#crVoice').value)?.desc || '';
}
function clearForm() {
  F.forEach(k => setVal(k, '')); setVal('idea', ''); setVal('age', '24');
  Object.assign(CR, { nd: null, file: null, avatar: null, cover: null, avatars: [], covers: [], lore: [] });
  $('#crVoice').value = ''; renderLore(); renderVisuals(); renderPreview(); progress(''); $('#crTitle').textContent = 'New character';
}
function loadCard(c) {
  const d = c.data, nd = d.extensions?.nightdeck || {};
  clearForm();
  CR.nd = nd; CR.file = c.file; $('#crTitle').textContent = 'Editing ' + c.name; const del = $('#crDelete'); if (del) { del.hidden = false; del.onclick = () => cardMenu(c); }
  setVal('name', d.name); setVal('tags', (d.tags || []).join(', ')); setVal('age', nd.age || '');
  ['description', 'personality', 'scenario', 'first_mes', 'mes_example', 'system_prompt', 'creator_notes'].forEach(k => setVal(k, d[k] || ''));
  setVal('alternate_greetings', (d.alternate_greetings || []).join('\n\n---\n\n'));
  setVal('image_tags', nd.image_tags || ''); setVal('cover_tags', nd.cover_tags || ''); setVal('voice_desc', nd.voice_desc || '');
  CR.lore = (d.character_book?.entries || []).map(e => ({ name: e.comment || e.name || 'Entry', keys: e.keys || [], content: e.content || '', enabled: e.enabled !== false, constant: !!e.constant }));
  CR.avatar = c.avatar; if (c.avatar) CR.avatars = [{ url: c.avatar }];
  CR.cover = nd.cover || null; if (CR.cover) CR.covers = [{ url: CR.cover }];
  renderVoicePick(); $('#crVoice').value = nd.voice || voiceFor(c) || ''; renderLore(); renderVisuals(); renderPreview();
  show('create'); tab('profile');
}
function cardData() {
  return {
    name: val('name'), description: val('description'), personality: val('personality'), scenario: val('scenario'), first_mes: val('first_mes'),
    mes_example: val('mes_example'), system_prompt: val('system_prompt'), creator_notes: val('creator_notes'), post_history_instructions: '',
    alternate_greetings: val('alternate_greetings').split(/\n\s*---\s*\n/).map(x => x.trim()).filter(Boolean),
    tags: val('tags').split(',').map(x => x.trim()).filter(Boolean), creator: 'NIGHTDECK', character_version: '1.0',
    character_book: { name: val('name') + ' lore', entries: CR.lore.map((e, i) => ({ id: i + 1, keys: e.keys, content: e.content, comment: e.name, name: e.name, enabled: e.enabled !== false, constant: !!e.constant, insertion_order: 100, position: 'before_char', extensions: {} })) },
    extensions: { nightdeck: { ...(CR.nd || {}), age: +val('age') || null, image_tags: val('image_tags'), cover_tags: val('cover_tags'), voice: $('#crVoice').value, voice_desc: val('voice_desc') } },
  };
}
async function save(asNew = false) {
  const data = cardData();
  if (!data.name) return toast('Give her a name first.');
  if (+val('age') && +val('age') < 18) return toast('Characters must be adults (18+).');
  if (!data.first_mes) return toast('She needs a first message (Story tab).');
  const body = { data, avatar: CR.avatar || null, cover: CR.cover, file: asNew ? null : CR.file, overwrite: !asNew && !!CR.file };
  const r = await fetch('/api/cards/save', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(r => r.json());
  if (r.error) return toast('⚠️ ' + r.error);
  CR.file = r.file; $('#crTitle').textContent = 'Editing ' + data.name;
  await loadChars();
  const c = chars.find(x => x.file === r.file);
  if (c && data.extensions.nightdeck.voice) setVoiceFor(c, data.extensions.nightdeck.voice);
  if (c) { CR.avatar = c.avatar || CR.avatar; renderPreview(); }
  toast(`✓ Saved ${data.name}`);
  return c;
}
function tab(t) {
  document.querySelectorAll('.crtabs button').forEach(b => b.classList.toggle('act', b.dataset.t === t));
  document.querySelectorAll('.crpane').forEach(p => p.hidden = p.dataset.t !== t);
}

// ---------- wiring ----------
document.querySelectorAll('.crtabs button').forEach(b => b.onclick = () => tab(b.dataset.t));
document.querySelectorAll('[data-ai]').forEach(b => b.onclick = () => askHow(b.dataset.ai, b));
F.forEach(k => field(k)?.addEventListener('input', () => { if (['name', 'tags', 'age', 'description'].includes(k)) renderPreview(); }));
$('#crGen').onclick = generateAll;
$('#crLoreAdd').onclick = () => { CR.lore.push({ name: 'New entry', keys: [], content: '', enabled: true }); renderLore(); };
$('#crLoreGen').onclick = async (e) => { const b = e.target; b.disabled = true; b.textContent = 'Writing…'; try { await genLore(4); renderPreview(); } catch (x) { toast('⚠️ ' + x.message); } b.disabled = false; b.textContent = '✨ Generate 4 more'; };
$('#crGenAvatar').onclick = () => genImage('avatar');
$('#crGenCover').onclick = () => genImage('cover');
$('#crVSuggest').onclick = suggestVoice;
$('#crVDesign').onclick = designVoice;
$('#crVoice').onchange = renderPreview;
$('#crVTest').onclick = (e) => { const v = $('#crVoice').value; if (!v) return toast('Pick a voice first.'); const line = (val('first_mes').match(/"([^"]{10,180})"/) || [])[1] || "Hey... I've been waiting for you."; speak(`"${line}"`, v, e.target); };
$('#crSave').onclick = () => save(false);
const _clearForm0 = clearForm; clearForm = function () { _clearForm0(); const del = $('#crDelete'); if (del) del.hidden = true; };
$('#crSaveNew').onclick = () => save(true);
$('#crChat').onclick = async () => { const c = await save(false); if (c) openChar(c); };
$('#crNew').onclick = clearForm;
$('#crLoad').onchange = (e) => { const c = chars.find(x => x.file === e.target.value); if (c) loadCard(c); e.target.value = ''; };
const onCreateShow = () => {
  $('#crLoad').innerHTML = '<option value="">Open existing…</option>' + chars.map(c => `<option value="${esc(c.file)}">${esc(c.name)}</option>`).join('');
  renderVoicePick(); renderPreview();
};
document.querySelectorAll('button[data-view="create"]').forEach(b => b.addEventListener('click', onCreateShow));
window.editCharacter = loadCard;
renderLore(); renderVisuals(); tab('profile');
})();

// NIGHTDECK "life": she texts first, daily routines, shared world, phone mode, milestones, wardrobe.

const META = {};      // per-character: { routine:[{from,to,doing,place}], outfits:[{name,tags,gift}] }
let WORLD = [];
async function loadMeta(c) {
  if (!c || isGroup(c) || isAdventureCard(c)) return {};
  if (!META[c.file]) { try { META[c.file] = await fetch('/api/meta/' + encodeURIComponent(c.file)).then(r => r.json()); } catch (e) { META[c.file] = {}; } }
  return META[c.file];
}
const saveMeta = (c, patch) => { META[c.file] = { ...(META[c.file] || {}), ...patch }; return fetch('/api/meta/' + encodeURIComponent(c.file), { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(patch) }); };
async function loadWorld() { try { WORLD = await fetch('/api/world').then(r => r.json()); } catch (e) {} }
const isAdventureCard = (c) => !!c?.data?.extensions?.nightdeck?.rpg;

// ---------- time ----------
const DAYPART = (h) => h < 5 ? 'late night' : h < 9 ? 'early morning' : h < 12 ? 'morning' : h < 14 ? 'midday' : h < 18 ? 'afternoon' : h < 22 ? 'evening' : 'night';
function nowText() { const d = new Date(); return `${d.toLocaleDateString('en-US', { weekday: 'long' })} ${d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })} (${DAYPART(d.getHours())})`; }
function gapText(ms) { const h = ms / 36e5; return h < 1 ? `${Math.round(ms / 6e4)} minutes` : h < 48 ? `${Math.round(h)} hours` : `${Math.round(h / 24)} days`; }

// ---------- routine ----------
async function ensureRoutine(c) {
  const m = await loadMeta(c); if (m.routine?.length) return m.routine;
  try {
    const j = await jsonLLM('You design believable daily schedules for fictional adult characters. Output one JSON object only.',
      `Character: ${c.name}\n${(c.data.description || '').slice(0, 900)}\n${(c.data.personality || '').slice(0, 300)}\n\n` +
      `Write her typical weekday routine covering all 24 hours in 6-9 blocks. Return {"routine":[{"from":"07:00","to":"09:00","doing":"short activity","place":"where"}]}`, 450, 0.6);
    const r = (j.routine || []).filter(x => /^\d{1,2}:\d{2}$/.test(x.from) && /^\d{1,2}:\d{2}$/.test(x.to) && x.doing).slice(0, 10);
    if (r.length) { await saveMeta(c, { routine: r }); return r; }
  } catch (e) {}
  return [];
}
function nowActivity(c) {
  const r = META[c?.file]?.routine; if (!r?.length) return null;
  const d = new Date(), t = d.getHours() * 60 + d.getMinutes(), mins = (s) => { const [h, m] = s.split(':').map(Number); return h * 60 + m; };
  return r.find(x => { const a = mins(x.from), b = mins(x.to); return a <= b ? t >= a && t < b : t >= a || t < b; }) || null;
}

// ---------- wardrobe ----------
async function ensureWardrobe(c) {
  const m = await loadMeta(c); if (m.outfits?.length) return m.outfits;
  try {
    const j = await jsonLLM('You are a stylist for an anime image generator. Output one JSON object only.',
      `Character: ${c.name}\n${(c.data.description || '').slice(0, 900)}\n\nCreate 5 outfits that fit her: everyday casual, work/uniform, date night, sleepwear, swimsuit. Return {"outfits":[{"name":"2-3 words","tags":"6-12 Danbooru clothing tags"}]}`, 400, 0.7);
    const o = (j.outfits || []).filter(x => x?.name && x?.tags).slice(0, 8).map(x => ({ name: String(x.name).slice(0, 30), tags: String(x.tags).replace(/_/g, ' ').slice(0, 300) }));
    if (o.length) { await saveMeta(c, { outfits: o }); return o; }
  } catch (e) {}
  return [];
}
function currentOutfit(c = who()) {
  const list = META[c?.file]?.outfits || []; const st = chatState; if (!list.length || !st) return null;
  const name = isGroup() ? st.members?.[c.file]?.outfit : st.outfit;
  return list.find(o => o.name === name) || null;
}
function setOutfit(c, name) { if (isGroup()) relState(c.file).outfit = name; else chatState.outfit = name; saveChat(); }
async function openWardrobe() {
  const c = who(); if (!c || isAdventure()) return;
  sheet(`<h3>👗 ${esc(c.name)}'s wardrobe</h3><p class="hint">Loading…</p>`);
  const list = await ensureWardrobe(c), curO = currentOutfit(c);
  sheet(`<h3>👗 ${esc(c.name)}'s wardrobe</h3><p class="hint">What she wears shows up in her pictures and in the story.</p>
    <div class="stylelist">${list.map((o, i) => `<div class="stylerow ${curO?.name === o.name ? 'on' : ''}"><div><b>${o.gift ? '🎁 ' : ''}${esc(o.name)}</b><p class="hint">${esc(o.tags)}</p></div>
      <div class="sr">${curO?.name === o.name ? '<span class="pill ok">wearing</span>' : `<button class="ghost sm" data-wear="${i}">Ask her to wear</button>`}</div></div>`).join('') || '<p class="hint">Could not make a wardrobe right now.</p>'}</div>
    <label class="glabel">🎁 Gift her an outfit<input id="giftTxt" placeholder="e.g. a red qipao with gold embroidery"></label>
    <div class="row end"><button class="ghost" id="wClose">Close</button><button class="primary" id="giftGo">Give gift</button></div>`);
  document.querySelectorAll('[data-wear]').forEach(b => b.onclick = async () => { const o = list[+b.dataset.wear]; closeSheet();
    if (typeof askWear === 'function') return askWear(c, o);   // mood + closeness (code), then her answer (AI)
    chatState.director = { text: `${S.user} asks ${c.name} to change into her ${o.name}. She decides in character whether she does it.`, keep: false };
    setOutfit(c, o.name); renderDirector(); toast(`Outfit: ${o.name} (she may still say no)`); });
  $('#wClose').onclick = closeSheet;
  $('#giftGo').onclick = async () => {
    const d = $('#giftTxt').value.trim(); if (!d) return; const b = $('#giftGo'); b.disabled = true; b.textContent = 'Wrapping…';
    const tags = clothTags(d);   // plain code: split the description into tags
    const name = d.split(/\s+/).slice(0, 4).join(' ');
    await saveMeta(c, { outfits: [...list, { name, tags, gift: true }] });
    chatState.director = { text: `${S.user} gives ${c.name} a gift: ${d}. She reacts honestly according to her personality and how she feels about him right now.`, keep: false };
    renderDirector(); closeSheet(); toast('Gift ready: send your next message to give it');
  };
}

// ---------- milestones & special scenes ----------
const MILESTONES = { first_date: 'First date', first_kiss: 'First kiss', confession: 'Confession', first_fight: 'First fight', made_up: 'Made up', met_friends: 'Met her friends',
  first_gift: 'First gift', first_night: 'First night together', said_i_love_you: '"I love you"', moved_in: 'Moved in together', breakup: 'Broke up' };
const SPECIAL_SCENES = [[30, 'Invite her on a date at the night market'], [45, 'Caught in the rain together, sharing one umbrella'], [55, 'A beach day together'],
  [65, 'She invites you over to her place for dinner'], [75, 'Stargazing on a rooftop, late at night'], [85, 'A weekend trip, just the two of you'], [95, 'She talks about your future together']];
function onMilestone(key, ch) {
  if (!MILESTONES[key]) return; const st = ensureState(); st.milestones ||= [];
  if (st.milestones.some(m => m.key === key && m.who === ch.file)) return;
  st.milestones.push({ key, who: ch.file, t: Date.now() }); saveChat();
  toast(`🏆 Milestone with ${ch.name}: ${MILESTONES[key]}`);
}
function timelineHtml(file) {
  const ms = (chatState?.milestones || []).filter(m => !file || m.who === file);
  if (!ms.length) return '<p class="hint">No milestones yet. First date, first kiss… they\'ll appear here.</p>';
  return `<div class="timeline">${ms.map(m => `<div><b>🏆 ${esc(MILESTONES[m.key])}</b><small>${new Date(m.t).toLocaleDateString()}</small></div>`).join('')}</div>`;
}
function scenesHtml() {
  const a = relState(who().file).affection;
  return `<div class="chips">${SPECIAL_SCENES.map(([need, t], i) => a >= need ? `<button class="chip" data-scene="${i}">✨ ${esc(t)}</button>` : `<span class="chip locked">🔒 ${need} ❤</span>`).join('')}</div>`;
}

// ---------- prompt block (time, routine, outfit, world, phone mode) ----------
function lifeBlock(me) {
  if (isAdventure()) return '';
  const st = ensureState(), lines = [`\n[Now] ${nowText()}.`];
  if (st.awayGap) lines.push(`${S.user} was away for ${gapText(st.awayGap)} before this conversation resumed.`);
  const act = nowActivity(me); if (act) lines.push(`[${me.name}'s usual routine at this hour] ${act.doing} (${act.place}). Use it if the scene has not established something else.`);
  const o = currentOutfit(me); if (o) lines.push(`[${me.name} is wearing] ${o.name}: ${o.tags}`);
  const heard = WORLD.filter(w => w.char !== me.file && Date.now() - w.t < 14 * 864e5).slice(-4);
  if (heard.length) lines.push(`[Things ${me.name} may have heard around town; react only if it comes up or she has feelings for ${S.user}, e.g. jealousy]\n` + heard.map(w => '- ' + w.text).join('\n'));
  const sb = sharedBlock(me); if (sb) lines.push(sb);
  if (st.mode === 'text') lines.push(`\n[Texting mode] ${me.name} and ${S.user} are NOT together; they are texting on their phones. Reply like a real text message: 1-3 short messages on separate lines, casual, emojis welcome, no *actions* and no narration. To send a photo, write [selfie] on its own line.`);
  return lines.join('\n');
}

// ---------- she texts first ----------
async function checkAway(d) {
  const st = ensureState();
  const last = st.lastSeen || d?.updated || 0; st.lastSeen = Date.now();
  if (!S.textFirst || isGroup() || isAdventure() || !last || msgs.length < 2) return;
  const gap = Date.now() - last; if (gap < 3 * 36e5) { st.awayGap = 0; return; }
  st.awayGap = gap;
  const days = gap / 864e5, diff = DIFF[st.difficulty] || DIFF.normal;
  if (days >= 2 && st.difficulty !== 'easy') { const pen = Math.min(10, Math.round((days - 1) * 2 * diff.loss)); st.affection = clamp(st.affection - pen); st.lastChange = { a: -pen, t: 0, reason: `You vanished for ${gapText(gap)}`, at: Date.now() }; }
  const me = cur, chatId = curChat;
  try {
    await ensureRoutine(me);
    // her texts land on the PHONE (in her thread, at the times she sent them); the chat gets a note so the two stay connected
    const dev = typeof deviceOf === 'function' ? await deviceOf(me) : { name: 'phone', images: true };
    const ask = `(${S.user} has not talked to ${me.name} for ${gapText(gap)}. It is now ${nowText()}. Write the text message(s) ${me.name} sent him while he was away: 1-3 short texts, ` +
      `fitting her mood, her feelings about him (affection ${st.affection}/100) and what she was doing. If she is upset about being ignored, show it. Output only her texts, one per line.)`;
    const raw = await llmOnce(typeof textSystem === 'function' ? textSystem(me, dev) : systemPrompt(), ask, 140, 0.9);
    if (!raw || curChat !== chatId) return;
    let texts = typeof parseTexts === 'function' ? parseTexts(raw, me, dev) : [{ from: 'her', text: raw.trim() }];
    texts = texts.filter(m => m.text || m.media).slice(0, 4); if (!texts.length) return;
    texts.forEach((m, i) => { m.t = last + Math.round(gap * (0.35 + 0.55 * (i + 1) / (texts.length + 1))); m.read = false; });   // sent while you were away, not now
    if (typeof threadOf === 'function') { await threadOf(me.file); (PHONE.cache[me.file] ||= []).push(...texts); PHONE.cache[me.file].sort((a, b) => a.t - b.t); await saveThread(me.file); phoneRefresh?.(); }
    const said = texts.map(m => m.text ? `"${m.text}"` : `(${m.media?.kind === 'video' ? 'a video' : 'a photo'}: ${m.media?.desc || ''})`).join(' ');
    msgs.push({ role: 'user', sys: true, phone: me.file, n: texts.length, text: `📱 While you were away, ${me.name} texted you: ${said}` }); renderMsgs(); saveChat(); renderRel(true);
  } catch (e) {}
}

// ---------- hooks used by story.js afterReply ----------
function lifeAfter(j, ch, target) {
  if (j.milestone && MILESTONES[j.milestone]) onMilestone(j.milestone, ch);
  const g = String(j.gossip || '').trim();
  if (g.length > 8 && g.length < 200 && !/^none|^n\/a/i.test(g)) { WORLD.push({ char: ch.file, text: g, t: Date.now() }); fetch('/api/world', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ char: ch.file, text: g }) }); }
  if (j.outfit) { const o = (META[ch.file]?.outfits || []).find(x => x.name.toLowerCase() === String(j.outfit).toLowerCase()); if (o) setOutfit(ch, o.name); }
}
// "a red qipao with gold embroidery and black heels" -> "red qipao, gold embroidery, black heels"
function clothTags(d) {
  return String(d || '').toLowerCase().replace(/[.;!?()]/g, ',').split(/,|\band\b|\bwith\b|\bplus\b|\+/)
    .map(x => x.replace(/\b(a|an|the|her|some|pair of|set of|wearing)\b/g, ' ').replace(/\s+/g, ' ').trim()).filter(x => x.length > 1).slice(0, 12).join(', ');
}
function lifeJsonAsk(ch) {
  const outs = (META[ch.file]?.outfits || []).map(o => o.name);
  return `"milestone":"${Object.keys(MILESTONES).join('|')} only if it JUST happened for the first time, else empty","gossip":"one notable event others in town could hear about, else empty"` +
    (outs.length ? `,"outfit":"${outs.join('|')} only if she changed into it now, else empty"` : '');
}

// ---------- phone (texting) mode ----------
function renderMode() {
  const b = $('#btnPhone'); if (!b) return; const on = chatState?.mode === 'text';
  b.classList.toggle('on', on); b.hidden = isGroup() || isAdventure(); b.textContent = on ? '📱 Texting' : '📱 Text her';
  $('#msgs').classList.toggle('textmode', on);
}
$('#btnPhone').onclick = () => { if (!cur) return; const st = ensureState(); st.mode = st.mode === 'text' ? '' : 'text'; saveChat(); renderMode(); toast(st.mode ? 'Texting mode: you are apart, chatting on your phones' : 'In-person roleplay'); };
$('#btnWardrobe').onclick = openWardrobe;

// called on every chat open
async function lifeOpen(d) {
  renderMode();
  const btnW = $('#btnWardrobe'); if (btnW) btnW.hidden = isAdventure();
  if (isAdventure()) { await getWorld(curWorldId()); renderHud(); return; }
  await Promise.all([loadWorld(), ...members().map(c => loadMeta(c))]);
  members().forEach(c => { if (!META[c.file]?.routine) ensureRoutine(c); });   // wardrobe is made the first time it is needed (wardrobe button / pictures)
  if (!isGroup() && S.sharedMemory && !META[cur.file]?.mem && (chatState.memory?.summary || chatState.memory?.facts?.length))   // seed from the chat you already have
    shareMemory(cur, { facts: chatState.memory.facts || [], summary: chatState.memory.summary, chatId: curChat, rel: { a: chatState.affection, t: chatState.trust, mood: chatState.mood, d: chatState.difficulty } });
  await checkAway(d);
}
if (S.textFirst === undefined) S.textFirst = true;

// ---------- show her a photo (vision add-on) ----------
async function photoCaption(dataUrl) {
  const r = await fetch('/vision/v1/chat/completions', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
    messages: [{ role: 'user', content: [{ type: 'text', text: 'Describe this photo for someone who cannot see it, in 2-3 sentences: who or what is in it, clothing, setting, mood, any visible text. Be specific and neutral.' }, { type: 'image_url', image_url: { url: dataUrl } }] }],
    max_tokens: 160, temperature: 0.2 }) });
  if (r.status === 503) throw new Error('GPU busy with a picture/video, try again in a moment');
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).message || 'Photo reader not available');
  return ((await r.json()).choices?.[0]?.message?.content || '').trim();
}
async function sendPhoto(file) {
  if (!cur || busy || !file) return;
  if (!addonOk('vision')) return toast('Install "Photo reader" in Settings → Add-ons first');
  const dataUrl = await new Promise(ok => { const fr = new FileReader(); fr.onload = () => ok(fr.result); fr.readAsDataURL(file); });
  // shrink big phone photos before sending
  const img = await createImageBitmap(file), k = Math.min(1, 1024 / Math.max(img.width, img.height));
  const cv = document.createElement('canvas'); cv.width = Math.round(img.width * k); cv.height = Math.round(img.height * k); cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
  const small = cv.toDataURL('image/jpeg', 0.88), blob = await (await fetch(small)).blob();
  const up = await fetch('/api/upload?ext=jpg', { method: 'POST', body: blob }).then(r => r.json());
  const note = input.value.trim(); input.value = '';
  const m = { role: 'user', text: note || '*shows you a photo*', media: [{ kind: 'img', url: up.url, prompt: 'reading the photo…' }] };
  msgs.push(m); renderMsgs(); setBusy(true);
  try { m.media[0].prompt = await photoCaption(small); }
  catch (e) { m.media[0].prompt = 'a photo'; toast(e.message); }
  setBusy(false); saveChat(); renderMsgs();
  if (isGroup()) speaker = pickSpeaker(note);
  streamReply();
}
$('#photoIn').onchange = (e) => { const f = e.target.files[0]; e.target.value = ''; sendPhoto(f); };
$('#btnPhoto').onclick = () => $('#photoIn').click();

// ---------- cross-chat memory: one memory of you per character, shared by all her chats ----------
if (S.sharedMemory === undefined) S.sharedMemory = true;
function shareMemory(ch, patch) {
  if (!S.sharedMemory || !ch || isAdventureCard(ch) || isGroup(ch)) return;
  const m = META[ch.file] || (META[ch.file] = {}), mem = { ...(m.mem || {}) };
  if (patch.facts?.length) { const have = new Set((mem.facts || []).map(x => x.toLowerCase())); mem.facts = [...(mem.facts || []), ...patch.facts.filter(f => !have.has(f.toLowerCase()))].slice(-30); }
  if (patch.summary) { mem.summary = patch.summary.slice(0, 1500); mem.from = patch.chatId; }
  if (patch.rel) mem.rel = patch.rel;
  mem.updated = Date.now(); saveMeta(ch, { mem });
}
function sharedBlock(me) {
  if (!S.sharedMemory) return '';
  const mem = META[me.file]?.mem; if (!mem) return '';
  const here = new Set((chatState?.memory?.facts || []).map(x => x.toLowerCase()));
  const facts = (mem.facts || []).filter(f => !here.has(f.toLowerCase())).slice(-12);
  const sum = mem.summary && mem.from !== curChat ? mem.summary.slice(0, 700) : '';
  if (!facts.length && !sum) return '';
  return `\n[What ${me.name} remembers about ${S.user} from other times together]` + (sum ? `\n${sum}` : '') + (facts.length ? '\n' + facts.map(f => '- ' + f).join('\n') : '');
}

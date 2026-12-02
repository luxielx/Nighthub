// ---------- 🧩 Fill in missing: give older cards, worlds and stories what newer features added ----------
// Text first (cheap), then pictures. Story art goes to the writers' room queue. Runs in the background; can be stopped.
const FILL = { running: false, stop: false, done: 0, total: 0, label: '', scan: null };
const FILL_KINDS = {
  look: { name: 'Look profiles', desc: 'age, body, hair, outfit: what every picture of her is drawn from', each: 10, on: true },
  glimmer: { name: 'Glimmer profiles', desc: 'handle, bio and followers for girls in worlds with phones', each: 4, on: true },
  device: { name: 'Message devices', desc: 'what phone-less worlds use instead of a phone', each: 8, on: true },
  story: { name: 'Story art (full body + sprite)', desc: 'queued in the writers\' room, one story after another', each: 120, on: true },
  body: { name: 'Full-body pictures', desc: 'drawn from her face; her big gacha card and the picture in "Our story"', each: 60, on: true },
  stickers: { name: 'Sticker sets', desc: '10 chibi stickers + cut-outs each; heavy', each: 240, on: false },
};
const isMan = (c) => /^(m|male|man|boy)$/i.test(String(c?.data?.extensions?.nightdeck?.gender || ''));
const fillGirls = () => chars.filter(c => cardKind(c) === 'character' && !isGroup(c) && !isMan(c));
async function fillScan(only) {
  if (typeof socLoad === 'function') await socLoad();
  const list = only ? [only] : fillGirls(), out = { look: [], glimmer: [], device: [], story: [], body: [], stickers: [] }, storyCast = {}, worlds = new Set();
  for (const c of list) {
    const nd = c.data?.extensions?.nightdeck || {}, wid = nd.world || nd.rpg?.world;
    if (wid) await getWorld(wid).catch(() => null);
    if (!lookOf(c)) {
      let castLook = null;
      if (nd.story) { storyCast[nd.story] ||= await fetch(`/api/stories/${nd.story}/play`).then(r => r.ok ? r.json() : null).then(j => j?.cast || []).catch(() => []); castLook = storyCast[nd.story].find(x => x.file === c.file || x.name === c.name)?.look || null; }
      out.look.push({ c, castLook });
    }
    const phones = typeof phoneWorld === 'function' ? phoneWorld(c) : true;
    if (phones && !SOC.doc?.profiles?.[c.file]) out.glimmer.push({ c });
    if (!phones && wid && !worlds.has(wid) && !WCACHE[wid]?.device) { worlds.add(wid); out.device.push({ c, world: WCACHE[wid]?.name || 'her world' }); }
    if (!nd.story && c.avatar) { const ex = await loadExpressions(c.file); if (!ex.body) out.body.push({ c }); if (!Object.keys(ex).some(k => k.startsWith('stk'))) out.stickers.push({ c }); }
  }
  const stories = only ? [only.data?.extensions?.nightdeck?.story].filter(Boolean) : (await fetch('/api/stories').then(r => r.json()).catch(() => [])).filter(s => ['ready', 'paused', 'error'].includes(s.status) || s.playable).map(s => s.id);
  for (const id of stories) {
    const f = await fetch(`/api/stories/${id}/fill`).then(r => r.ok ? r.json() : null).catch(() => null);
    if (f && !f.busy && (f.bodies || f.looks)) { const s = only ? { title: 'her story' } : await fetch('/api/stories/' + id).then(r => r.json()).catch(() => ({})); out.story.push({ id, title: s.title || id, n: f.bodies, names: f.names || [] }); }
  }
  return (FILL.scan = out);
}
const fillCount = (sc) => Object.values(sc || {}).reduce((a, l) => a + l.length, 0);
const fillWho = (k, l) => l.map(x => k === 'story' ? `${x.title}${x.n ? ` (${x.names.slice(0, 4).join(', ')}${x.names.length > 4 ? '…' : ''})` : ''}` : k === 'device' ? x.world : x.c.name);
async function openFillSheet(only) {
  if (FILL.running) return toast(`🧩 Already filling: ${FILL.label} (${FILL.done}/${FILL.total})`);
  sheet(`<h3>🧩 Fill in missing content${only ? ': ' + esc(only.name) : ''}</h3><p class="hint">Checking which cards, worlds and stories were made before the newer features…</p>`);
  const sc = await fillScan(only), n = fillCount(sc);
  if (!n) return sheet(`<h3>🧩 Fill in missing content</h3><p class="hint">Nothing is missing. ${only ? esc(only.name) + ' has' : 'Every card has'} everything the current features use.</p>`);
  const rows = Object.entries(FILL_KINDS).filter(([k]) => sc[k].length).map(([k, d]) => { const who = fillWho(k, sc[k]), mins = Math.ceil(sc[k].length * d.each / 60);
    return `<label class="fillrow"><input type="checkbox" data-fk="${k}" ${d.on ? 'checked' : ''}><div><b>${d.name} <span class="hint">× ${sc[k].length} · ~${mins} min</span></b><small>${esc(d.desc)}</small><small class="fwho">${esc(who.slice(0, 12).join(', '))}${who.length > 12 ? ` +${who.length - 12}` : ''}</small></div></label>`; }).join('');
  sheet(`<h3>🧩 Fill in missing content${only ? ': ' + esc(only.name) : ''}</h3><p class="hint">These were made before some features existed. Pick what to make: text runs first, then pictures (one at a time, behind your own picture requests). You can keep playing and stop it from the Control hub.</p>
    <div class="fillrows">${rows}</div><div class="row end"><button class="primary" id="fillGo">Make the missing content</button></div>`);
  $('#fillGo').onclick = () => { const on = [...document.querySelectorAll('[data-fk]')].filter(i => i.checked).map(i => i.dataset.fk); closeSheet(); if (on.length) fillRun(sc, on); };
}
function fillMark(label) { FILL.label = label; if (typeof ctlRefresh === 'function') ctlRefresh(); }
async function fillRun(sc, kinds) {
  const order = ['look', 'glimmer', 'device', 'story', 'body', 'stickers'].filter(k => kinds.includes(k));
  Object.assign(FILL, { running: true, stop: false, done: 0, total: order.reduce((a, k) => a + sc[k].length, 0), errors: 0 });
  toast(`🧩 Filling in ${FILL.total} missing things in the background`);
  try {
    for (const k of order) for (const it of sc[k]) {
      if (FILL.stop) throw new Error('stopped');
      while (typeof busy !== 'undefined' && busy) await new Promise(r => setTimeout(r, 2000));   // let her reply first if you are chatting
      try {
        if (k === 'look') { fillMark(`Look: ${it.c.name}`); if (it.castLook && Object.keys(it.castLook).length > 1) await saveLook(it.c, { ...it.castLook, age: Math.max(20, +it.castLook.age || +it.c.data?.extensions?.nightdeck?.age || 25) }); else await aiLook(it.c); }
        else if (k === 'glimmer') { fillMark(`Glimmer: ${it.c.name}`); await fillGlimmer(it.c); }
        else if (k === 'device') { fillMark(`Device: ${it.world}`); if (typeof PHONE !== 'undefined') delete PHONE.dev[it.c.file]; await deviceOf(it.c); }
        else if (k === 'story') { fillMark(`Story art: ${it.title}`); const r = await fetch(`/api/stories/${it.id}/fill`, { method: 'POST' }).then(r => r.json()); if (r.error) throw new Error(r.error); }
        else if (k === 'body') { fillMark(`Full body: ${it.c.name}`); await fillBody(it.c); }
        else if (k === 'stickers') { fillMark(`Stickers: ${it.c.name}`); await makeStickers(it.c, (d, n) => fillMark(`Stickers: ${it.c.name} ${d}/${n}`)); await makeCutouts(it.c, (d, n) => fillMark(`Cut-outs: ${it.c.name} ${d}/${n}`)); }
      } catch (e) { FILL.errors++; console.warn('fill', k, e); }
      FILL.done++;
    }
    toast(`🧩 Done: ${FILL.done - FILL.errors} filled${FILL.errors ? `, ${FILL.errors} failed (run it again to retry)` : ''}${kinds.includes('story') && sc.story.length ? '. Story art keeps going in the writers\' room.' : ''}`);
  } catch (e) { toast(`🧩 Stopped after ${FILL.done} of ${FILL.total}`); }
  finally { FILL.running = false; FILL.label = ''; if (typeof loadChars === 'function') loadChars().catch(() => {}); if (typeof ctlRefresh === 'function') ctlRefresh(); }
}
async function fillGlimmer(c) {
  const d = await socLoad();
  const j = await strictJSON('You write social media profiles for characters in an anime romance game. One JSON object only. Never use double quotes inside strings.',
    `${c.name}: ${String(c.data?.description || '').slice(0, 500)}\n\nReturn {"handle":"@something fitting her","bio":"short bio in her voice, may use emoji","followers":1234}`, 260, 0.9, j => j.handle);
  d.profiles[c.file] = { handle: String(j.handle).startsWith('@') ? j.handle : '@' + j.handle, bio: j.bio || '', followers: +j.followers || 300 }; socSave();
}
async function fillBody(c) {
  const tags = await charTags(c), styleId = S.charStyle?.[c.file] || S.style || 'anime', face = await faceRefFor(c).catch(() => null);
  const wf = sdxlWF(`${stylePos(styleId)}, solo, 1girl, ${tags}, (full body:1.2), (wide shot, whole figure from head to feet, face visible:1.2), (standing straight, both feet on the ground, arms relaxed at sides:1.3), (natural body proportions, normal head-to-body ratio:1.2), facing viewer, looking at viewer, plain studio background`,
    styleNeg(styleId) + ', (elongated body, long torso, unnaturally long legs, stretched body, tiny head:1.3), (head out of frame, cropped head:1.4), bad anatomy, multiple views', 832, 1216, styleId, { face, faceDetailOnly: true });
  const o = await jobRun(face ? 'imageface' : 'image', wf, (t) => fillMark(`Full body: ${c.name} · ${t}`));
  await fetch('/api/expressions/' + encodeURIComponent(c.file), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mood: 'body', url: o[0].url }) });
  delete exprCache[c.file]; await loadExpressions(c.file);
}
// Control hub: a section for it
const _ctlRenderF = ctlRender;
ctlRender = function (d) {
  _ctlRenderF(d); const el = document.querySelector('#view-hub .ctlbody'); if (!el) return;
  const box = document.createElement('div');
  box.innerHTML = `<h3>🧩 Missing content</h3>${FILL.running ? `<div class="ctlitem now"><div class="ci"><b>${esc(FILL.label || 'Working')}</b><small>${FILL.done} of ${FILL.total} done</small><div class="cbar"><i style="width:${100 * FILL.done / Math.max(1, FILL.total)}%"></i></div></div><div class="ca"><button class="ghost sm" id="fillStop">⏹ Stop</button></div></div>`
    : `<div class="ctlitem"><div class="ci"><b>Fill in what older cards are missing</b><small>Look profiles, Glimmer profiles, message devices, full-body art, story sprites, stickers</small></div><div class="ca"><button class="ghost sm" id="fillOpen">Check</button></div></div>`}`;
  el.appendChild(box);
  const s = $('#fillStop'); if (s) s.onclick = async () => { if (await warnFirst('Stop filling in?', ['What is already made stays. The picture being drawn right now finishes; nothing after it starts. Story art already handed to the writers\' room keeps going there.'], 'Stop')) { FILL.stop = true; toast('Stopping after the current item'); } };
  const o = $('#fillOpen'); if (o) o.onclick = () => openFillSheet();
};
// her card menu: fill just her
const _cardMenuF = cardMenu;
cardMenu = function (c) {
  _cardMenuF(c); if (cardKind(c) !== 'character' || isMan(c)) return;
  const list = document.querySelector('.pwrlist'); if (!list) return;
  const b = document.createElement('button'); b.className = 'pwr'; b.innerHTML = '<b>🧩 Fill in missing</b><small>Make what newer features need for her (look, Glimmer, full body, stickers)</small>';
  b.onclick = () => openFillSheet(c); list.appendChild(b);
};

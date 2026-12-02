// ---------- 💬 chat add-ons: memory search, swipes, author's note, and their Settings ----------
// Samplers (DRY, XTC) and banned phrases are added by the server to every chat reply and text (nd_creative), see /api/chatfx.
const CFX = { st: null, cache: new Map(), pre: null };
async function cfxLoad() { CFX.st = await fetch('/api/chatfx').then(r => r.json()).catch(() => null); return CFX.st; }
cfxLoad();

// ----- 🧠 memory search: the whole chat and her saved memories, ranked by meaning (Nomic Embed via KoboldCpp) -----
async function embedAll(texts) {
  const need = [...new Set(texts.filter(t => !CFX.cache.has(t)))];
  for (let i = 0; i < need.length; i += 32) {
    const part = need.slice(i, i + 32);
    const r = await fetch('/kobold/v1/embeddings', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ input: part, model: 'nomic' }) });
    if (!r.ok) throw new Error('memory search unavailable (' + r.status + ')');
    const j = await r.json(); (j.data || []).forEach((d, k) => { if (d?.embedding) CFX.cache.set(part[d.index ?? k], d.embedding); });
  }
  if (CFX.cache.size > 6000) CFX.cache = new Map([...CFX.cache].slice(-4000));
  return texts.map(t => CFX.cache.get(t));
}
const cosSim = (a, b) => { if (!a || !b) return 0; let s = 0, x = 0, y = 0; for (let i = 0; i < a.length; i++) { s += a[i] * b[i]; x += a[i] * a[i]; y += b[i] * b[i]; } return s / (Math.sqrt(x * y) || 1); };
const memOn = () => !!(CFX.st?.memory && CFX.st?.memoryReady);
// chunks: [{ text, t, from }] -> best k that really fit the query
async function semanticPick(query, chunks, k = 3, min = 0.55) {
  if (!chunks.length || !query.trim()) return [];
  const docs = chunks.map(x => 'search_document: ' + x.text.slice(0, 500)), q = 'search_query: ' + query.slice(-600);
  const [qv, ...dv] = await embedAll([q, ...docs]);
  const sc = chunks.map((x, i) => ({ x, s: cosSim(qv, dv[i]) })), med = [...sc].map(o => o.s).sort((a, b) => a - b)[Math.floor(sc.length / 2)] || 0;
  return sc.filter(o => o.s >= min && (sc.length < 6 || o.s >= med + 0.06)).sort((a, b) => b.s - a.s).slice(0, k);   // clearly above the rest, not just "about the same people"
}
const withTimeout = (p, ms) => Promise.race([p, new Promise((_, bad) => setTimeout(() => bad(new Error('timeout')), ms))]);
async function memPrepare(c, query, oldMsgs, nameOf) {
  CFX.pre = null; if (!memOn() || !c) return;
  const mem = (MEMX?.doc?.[c.file] || []).filter(e => Date.now() - e.t > 2 * 36e5).map(e => ({ text: e.text, t: e.t, e, from: 'mem' }));
  const old = []; for (let i = 0; i < oldMsgs.length; i++) { const m = oldMsgs[i]; if (m.role !== 'char' || !m.text) continue; const prev = oldMsgs[i - 1];
    old.push({ text: `${prev?.role === 'user' ? `${S.user}: ${String(prev.text || '').slice(0, 200)}\n` : ''}${nameOf(m)}: ${String(m.text).replace(/\s+/g, ' ').slice(0, 300)}`, t: m.t || 0, from: 'chat' }); }
  const [a, b] = await withTimeout(Promise.all([semanticPick(query, mem, 4, 0.55), semanticPick(query, old.slice(-300), 3, 0.6)]), 12000);
  a.forEach(o => { o.x.e.n = (o.x.e.n || 0) + 1; }); if (a.length) memxSave?.();
  CFX.pre = { file: c.file,
    mem: a.length ? `\n\n[Things you remember that fit this moment: bring them up only if it feels natural]\n${a.map(o => `- (${memAgo(o.x.t)}) ${o.x.text}`).join('\n')}` : '',
    chat: b.length ? `\n\n[Earlier in this chat (already happened; the latest messages below are what is true now)]\n${b.map(o => `- ${o.x.text.replace(/\n/g, ' / ')}`).join('\n')}` : '' };
}
// her saved memories: meaning-based when the add-on is on (keyword-based otherwise, memx.js)
const _memBlockC = memBlock;
memBlock = function (c, query, skip) { if (CFX.pre && CFX.pre.file === c?.file) return CFX.pre.mem; return _memBlockC(c, query, skip); };
const _sysC = systemPrompt;
systemPrompt = function (...a) { const p = _sysC.apply(this, a); try { return CFX.pre && cur && CFX.pre.file === cur.file && !isGroup() ? p + CFX.pre.chat : p; } catch (e) { return p; } };
const _textSysC = textSystem;
textSystem = function (c, dev) { const p = _textSysC(c, dev); return CFX.pre && CFX.pre.file === c?.file ? p + CFX.pre.chat : p; };
const _streamReplyC = streamReply;
streamReply = async function (cont) {
  try { if (!cont && cur && !isGroup() && memOn()) { const lastMe = [...msgs].reverse().find(m => m.role === 'user')?.text || '', lastHer = [...msgs].reverse().find(m => m.role === 'char' && !m.streaming)?.text || '';
    await memPrepare(cur, `${lastMe}\n${lastMe}\n${lastHer}`.trim(), msgs.slice(0, Math.max(0, msgs.length - 24)), (m) => (typeof nameOf === 'function' ? nameOf(m) : who().name)); }
    else CFX.pre = null; } catch (e) { CFX.pre = null; }
  try { return await _streamReplyC(cont); } finally { CFX.pre = null; }
};
const _herReplyC = herReply;
herReply = async function (c, opener = false) {
  try { if (memOn()) { const t = (PHONE.cache[c.file] || []).slice(-4).map(m => m.text || '').join('\n'); const th = PHONE.cache[c.file] || [];
    await memPrepare(c, t, th.slice(0, Math.max(0, th.length - 20)).map(m => ({ role: m.from === 'her' ? 'char' : 'user', text: m.text, t: m.t })), () => c.name); } } catch (e) { CFX.pre = null; }
  try { return await _herReplyC(c, opener); } finally { CFX.pre = null; }
};

// ----- 📝 author's note: a short steer placed right before her reply (this chat, and/or every chat) -----
const _histC = history;
history = function (limitChars) {
  const out = _histC(limitChars);
  try { const n = [chatState?.authorNote, S.authorNote].map(x => String(x || '').trim()).filter(Boolean).join(' ');
    if (n && cur) { const i = out.length - 1 - [...out].reverse().findIndex(x => x.role === 'user'); if (i >= 0 && i < out.length && out[i].role === 'user') out[i] = { ...out[i], content: out[i].content + `\n\n[Author's note: ${n.slice(0, 500)}]` }; } } catch (e) {}
  return out;
};
function openAuthorNote() {
  if (!cur) return;
  sheet(`<h3>📝 Author's note</h3><p class="hint">A short steer the AI reads right before every reply, e.g. "Keep it slow-burn; she teases but doesn't confess yet", "More dialogue, less narration", "Write 2 short paragraphs". It is never shown in the chat.</p>
    <label class="glabel">This chat <small>(${esc(who().name)})</small><textarea id="anChat" rows="3" maxlength="500"></textarea></label>
    <label class="glabel">Every chat <small>(added to all of them)</small><textarea id="anAll" rows="2" maxlength="300"></textarea></label>
    <div class="row end"><button class="ghost" id="anClear">Clear both</button><button class="primary" id="anSave">Save</button></div>`);
  $('#anChat').value = chatState?.authorNote || ''; $('#anAll').value = S.authorNote || '';
  $('#anClear').onclick = () => { $('#anChat').value = ''; $('#anAll').value = ''; };
  $('#anSave').onclick = () => { if (chatState) chatState.authorNote = $('#anChat').value.trim(); S.authorNote = $('#anAll').value.trim(); saveSettings(); saveChat(); closeSheet(); renderNoteBtn(); toast('Author\'s note saved'); };
}
function renderNoteBtn() { const b = document.getElementById('btnNote'); if (b) b.classList.toggle('on', !!(chatState?.authorNote || S.authorNote)); }
(function () {
  const rg = document.getElementById('btnRegen'); if (!rg || document.getElementById('btnNote')) return;
  const b = document.createElement('button'); b.id = 'btnNote'; b.title = "Author's note: a steer the AI reads before every reply"; b.textContent = '📝 Note'; b.onclick = openAuthorNote; rg.after(b);
})();

// ----- ‹ › swipes: every retry is kept; flip between them, or swipe past the last one for a new reply -----
$('#btnRegen').onclick = async () => {
  if (busy || !cur) return; await pendingState;
  const last = msgs[msgs.length - 1]; let alts = null, was = null;
  if (last?.role === 'char' && msgs.length > 1) { alts = last.alts ? last.alts.slice() : [last.text]; if (last.ai != null) alts[last.ai] = last.text; was = last.who; const old = msgs.pop(); revertRel(old); if (isGroup()) speaker = charOf(old); }
  renderMsgs(); await streamReply();
  const nw = msgs[msgs.length - 1]; if (alts && nw?.role === 'char' && nw.who === was && nw.text) { nw.alts = [...alts, nw.text].slice(-12); nw.ai = nw.alts.length - 1; renderMsgs(); saveChat(); }
};
function swipe(dir) {
  const m = msgs[msgs.length - 1]; if (busy || !m?.alts) return;
  const i = (m.ai ?? m.alts.length - 1) + dir; if (i < 0) return;
  if (i >= m.alts.length) return $('#btnRegen').click();
  m.alts[m.ai ?? m.alts.length - 1] = m.text; m.ai = i; m.text = m.alts[i]; renderMsgs(); saveChat();
}
const _renderMsgsC = renderMsgs;
renderMsgs = function (...a) {
  _renderMsgsC.apply(this, a);
  try { const m = msgs[msgs.length - 1], btn = document.querySelector('#msgs [data-regen]'); renderNoteBtn();
    if (!m?.alts || m.streaming || !btn) return;
    const bar = document.createElement('span'); bar.className = 'swipes';
    bar.innerHTML = `<button data-sw="-1" title="Previous reply" ${m.ai > 0 ? '' : 'disabled'}>‹</button><small>${(m.ai ?? 0) + 1}/${m.alts.length}</small><button data-sw="1" title="${m.ai >= m.alts.length - 1 ? 'A new reply' : 'Next reply'}">›</button>`;
    bar.querySelectorAll('[data-sw]').forEach(b => b.onclick = (e) => { e.stopPropagation(); swipe(+b.dataset.sw); });
    btn.parentElement.prepend(bar);
  } catch (e) {}
};
document.addEventListener('keydown', (e) => {   // ← → on an empty message box flips her replies
  const t = e.target; if (!cur || (t && /INPUT|TEXTAREA|SELECT/.test(t.tagName) && t.value) || e.altKey || e.ctrlKey || e.metaKey) return;
  if (!document.getElementById('msgs')?.offsetParent) return;
  if (e.key === 'ArrowLeft' && msgs[msgs.length - 1]?.alts) { e.preventDefault(); swipe(-1); } else if (e.key === 'ArrowRight' && msgs[msgs.length - 1]?.alts) { e.preventDefault(); swipe(1); }
});

// ----- ⚙️ Settings → Chat AI add-ons -----
const _loadBrainsC = loadBrains;
loadBrains = async function () {
  await _loadBrainsC(); const box = $('#brainBox'); if (!box) return;
  const st = await cfxLoad(); if (!st) return;
  const sw = (k, label, hint, ok = true, extra = '') => `<div class="stylerow ${st[k] && ok ? 'on' : ''}"><div><b>${label}</b><p class="hint">${hint}</p></div><div class="sr">${extra}<label class="switch"><input type="checkbox" data-cfx="${k}" ${st[k] && ok ? 'checked' : ''} ${ok ? '' : 'disabled'}><span></span></label></div></div>`;
  const inst = (id) => `<button class="ghost sm" data-cfxinst="${id}">Install</button>`;
  document.getElementById('cfxBox')?.remove(); const el = document.createElement('div'); el.id = 'cfxBox';
  el.innerHTML = `<p class="hint" style="margin:14px 0 4px">💬 Chat AI add-ons <small>(for chat replies and texts)</small></p>` +
    sw('dry', '🔁 DRY sampler', 'Stops her repeating the same phrases and sentence shapes over a long chat (the usual cause of "she keeps saying the same thing"). Replaces most of the old repetition penalty, which hurt names and grammar.') +
    sw('xtc', '🎲 XTC sampler', 'Now and then skips the most predictable word, so replies sound less like stock AI text. Keeps the meaning; turn off if she gets too random.') +
    sw('slop', '🚫 Banned phrases', 'Blocks AI clichés outright: the model has to write something else. Edit the list below.', true, `<button class="ghost sm" id="cfxEdit">Edit list</button>`) +
    sw('memory', '🧠 Memory search', st.memoryReady ? 'Looks through the whole chat and her memories by meaning and reminds her of the 3 moments that fit what you just said.' : 'Finds old moments by meaning, not just matching words. Needs a 146 MB helper model (runs on the processor).', st.memoryReady, st.memoryReady ? '' : inst('memory')) +
    sw('draft', '⚡ Fast replies (Smart brain)', st.draftReady ? `A 0.5B helper drafts words and the Smart brain only checks them. On your RX 7800 XT it measured about 7× SLOWER (Vulkan), so keep it off unless a KoboldCpp update fixes that. ${st.draftUsable ? 'Active with the current brain.' : 'Only works with the Smart brain (Cydonia 24B); Rocinante has no matching helper.'}` : 'Speeds up the Smart brain (Cydonia 24B) with a 0.5B draft model (530 MB, ~0.6 GB graphics memory).', st.draftReady, st.draftReady ? '' : inst('draft'));
  box.appendChild(el);
  el.querySelectorAll('[data-cfx]').forEach(i => i.onchange = async () => { const k = i.dataset.cfx; const j = await fetch('/api/chatfx', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ [k]: i.checked }) }).then(r => r.json()).catch(() => null);
    if (j) { CFX.st = { ...CFX.st, ...j }; i.closest('.stylerow').classList.toggle('on', i.checked); toast(['memory', 'draft'].includes(k) ? 'Saved · the chat AI restarts (about 20 s)' : 'Saved'); } });
  el.querySelectorAll('[data-cfxinst]').forEach(b => b.onclick = async () => { b.disabled = true; b.textContent = 'Downloading…';
    await fetch('/api/addons/install', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: b.dataset.cfxinst }) }).catch(() => {});
    const poll = setInterval(async () => { const a = (await fetch('/api/addons').then(r => r.json()).catch(() => [])).find(x => x.id === b.dataset.cfxinst);
      if (a?.installed) { clearInterval(poll); toast('Installed · the chat AI restarts'); loadBrains(); } else if (a?.dl?.state === 'error') { clearInterval(poll); b.textContent = '⚠️ ' + (a.dl.error || 'failed').slice(0, 40); }
      else if (a?.dl) b.textContent = `${Math.round((a.dl.progress || 0) * 100)}%`; }, 2000); });
  const ed = $('#cfxEdit'); if (ed) ed.onclick = () => {
    sheet(`<h3>🚫 Banned phrases</h3><p class="hint">One per line. The AI is not allowed to write these (it backs up and picks other words). Short phrases work best; whole words like "delve" too.</p>
      <textarea id="cfxBan" rows="14"></textarea><div class="row end"><button class="ghost" id="cfxDef">Reset to defaults</button><button class="primary" id="cfxSave">Save</button></div>`);
    $('#cfxBan').value = (st.banned || []).join('\n');
    $('#cfxDef').onclick = () => { $('#cfxBan').value = (st.defaultBanned || []).join('\n'); };
    $('#cfxSave').onclick = async () => { const banned = $('#cfxBan').value.split('\n').map(x => x.trim()).filter(Boolean);
      const j = await fetch('/api/chatfx', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ banned }) }).then(r => r.json()).catch(() => null);
      if (j) { CFX.st = { ...CFX.st, ...j }; closeSheet(); toast(`${banned.length} banned phrases saved`); } };
  };
};
loadBrains();   // Settings was drawn before this file loaded

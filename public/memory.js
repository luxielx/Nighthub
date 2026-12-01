// ---------- memory v2: chapters + relevance recall + pinned facts + an editable panel ----------
// summary  = recent events in prose (rolling)          -> always in the prompt
// chapters = older events archived with a title        -> the latest one always, others when the scene mentions them
// facts    = names, promises, preferences, secrets     -> pinned ones always, the rest only when relevant (top 10)
// This keeps the prompt small while the memory can grow for hundreds of turns.
const MEM_STOP = new Set('the a an and or but of to in on at for with from by is was are were be been it its this that these those he she they his her their you your i me my we our as not no yes do did does have has had will would can could just very into out up down over about then than so if when what who how why where which while'.split(' '));
const memWords = (t) => String(t || '').toLowerCase().match(/[\p{L}\p{N}']{3,}/gu)?.filter(w => !MEM_STOP.has(w)) || [];
function memScore(text, wordSet) { let n = 0; for (const w of new Set(memWords(text))) if (wordSet.has(w)) n += w.length > 5 ? 2 : 1; return n; }
function memNorm(m) {
  m.chapters ||= []; m.pinned ||= [];
  m.facts = (m.facts || []).map(f => typeof f === 'string' ? f : f?.text || '').filter(Boolean);
  return m;
}
// the block that goes into the prompt
function memoryBlock(chat, opts = {}) {
  const m = memNorm(chat.memory || (chat.memory = { summary: '', facts: [], upto: 0 }));
  const recent = (typeof msgs !== 'undefined' ? msgs.slice(-6).map(x => x.text || '').join(' ') : '') + ' ' + (opts.extra || '');
  const ws = new Set(memWords(recent));
  const out = [];
  const ch = m.chapters;
  if (ch.length) {
    const picks = new Set([ch.length - 1]);
    ch.map((c, i) => [i, memScore(c.title + ' ' + c.text, ws)]).filter(([i, s]) => s >= 3 && !picks.has(i)).sort((a, b) => b[1] - a[1]).slice(0, 2).forEach(([i]) => picks.add(i));
    out.push(`[Earlier chapters]\n${[...picks].sort((a, b) => a - b).map(i => `Ch.${i + 1} "${ch[i].title}": ${ch[i].text}`).join('\n')}`);
  }
  if (m.summary) out.push(`[Story so far (recent events, older than the chat below)]\n${m.summary}`);
  const pinned = m.pinned.filter(Boolean), facts = m.facts.filter(f => !pinned.includes(f));
  const rel = facts.map(f => [f, memScore(f, ws)]).filter(([, s]) => s > 0).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([f]) => f);
  const latest = facts.slice(-4).filter(f => !rel.includes(f));
  const keep = [...pinned, ...rel, ...latest];
  if (keep.length) out.push(`[Facts to remember]\n${keep.map(f => '- ' + f).join('\n')}`);
  return out.join('\n\n');
}
// when the rolling summary gets long, archive its oldest part as a chapter
async function maybeChapter(st) {
  const m = memNorm(st.memory); if ((m.summary || '').length < 1500) return;
  try {
    const j = await strictJSON('You keep the long-term memory of a story. Output one JSON object only. Never use double quotes inside strings.',
      `Memory so far:\n${m.summary}\n\nSplit it: archive the OLDER events as a finished chapter, keep only the most recent events as the running summary.\n` +
      `Return {"chapter":{"title":"3-6 words","text":"max 110 words, past tense, keep names, promises, secrets, how relationships changed"},"summary":"the most recent events, max 140 words"}`, 600, 0.3, j => j.chapter?.text && j.summary);
    m.chapters.push({ title: String(j.chapter.title || `Chapter ${m.chapters.length + 1}`).slice(0, 60), text: String(j.chapter.text).slice(0, 900), t: Date.now() });
    m.summary = String(j.summary).trim(); saveChat();
  } catch (e) {}
}
// facts found by the per-turn game extraction (adventures)
function rememberFacts(list) {
  const st = ensureState(), m = memNorm(st.memory); let n = 0;
  for (const f of (Array.isArray(list) ? list : []).slice(0, 3)) { const t = String(f || '').trim(); if (t.length > 8 && t.length < 200 && !m.facts.some(x => x.toLowerCase() === t.toLowerCase())) { m.facts.push(t); n++; } }
  if (n) { m.facts = m.facts.slice(-150); saveChat(); }
}

// ---------- the 🧠 panel ----------
function openMemorySheet() {
  const st = ensureState(), m = memNorm(st.memory), who = isAdventure() ? 'the story' : (cur?.name || 'she');
  const render = () => sheet(`<h3>🧠 Memory <small class="hint">${m.chapters.length} chapters · ${m.facts.length} facts</small></h3>
    <p class="hint">What ${esc(who)} remembers. Older events become chapters automatically; facts and chapters come back when the scene mentions them. 📌 pinned facts are always remembered.</p>
    ${m.chapters.map((c, i) => `<details class="memch"><summary><b>Ch.${i + 1}</b> <input data-mct="${i}" value="${esc(c.title)}"> <button class="ghost sm" data-mcx="${i}">✕</button></summary><textarea data-mcx2="${i}" rows="4">${esc(c.text)}</textarea></details>`).join('')}
    <label class="glabel">Recent events<textarea id="memSum" rows="5" placeholder="Fills in automatically as the chat gets long.">${esc(m.summary || '')}</textarea></label>
    <label class="glabel">Facts</label>
    <div class="memfacts">${m.facts.map((f, i) => `<div class="memf ${m.pinned.includes(f) ? 'pin' : ''}"><button class="ghost sm" data-mpin="${i}" title="Pin">📌</button><input data-mf="${i}" value="${esc(f)}"><button class="ghost sm" data-mfx="${i}">✕</button></div>`).join('') || '<p class="hint">No facts yet.</p>'}</div>
    <div class="row"><input id="memNew" style="flex:1" placeholder="Add a fact… e.g. She hates being called cute"><button class="ghost" id="memAdd">＋</button></div>
    <div class="row end"><button class="ghost" id="memSumNow">↻ Summarize now</button><button class="primary" id="memSave">Save</button></div>`);
  const read = () => {
    m.summary = $('#memSum').value.trim();
    document.querySelectorAll('[data-mct]').forEach(x => { m.chapters[+x.dataset.mct].title = x.value.trim(); });
    document.querySelectorAll('[data-mcx2]').forEach(x => { m.chapters[+x.dataset.mcx2].text = x.value.trim(); });
    const old = [...m.facts]; document.querySelectorAll('[data-mf]').forEach(x => { const i = +x.dataset.mf, v = x.value.trim(); if (m.pinned.includes(old[i])) m.pinned = m.pinned.map(p => p === old[i] ? v : p); m.facts[i] = v; });
    m.facts = m.facts.filter(Boolean);
  };
  const bind = () => {
    document.querySelectorAll('[data-mcx]').forEach(b => b.onclick = (e) => { e.preventDefault(); read(); m.chapters.splice(+b.dataset.mcx, 1); render(); bind(); });
    document.querySelectorAll('[data-mfx]').forEach(b => b.onclick = () => { read(); const f = m.facts[+b.dataset.mfx]; m.facts.splice(+b.dataset.mfx, 1); m.pinned = m.pinned.filter(p => p !== f); render(); bind(); });
    document.querySelectorAll('[data-mpin]').forEach(b => b.onclick = () => { read(); const f = m.facts[+b.dataset.mpin]; m.pinned = m.pinned.includes(f) ? m.pinned.filter(p => p !== f) : [...m.pinned, f]; render(); bind(); });
    $('#memAdd').onclick = () => { read(); const t = $('#memNew').value.trim(); if (t) m.facts.push(t); render(); bind(); };
    $('#memSave').onclick = () => { read(); saveChat(); closeSheet(); toast('🧠 Memory saved'); };
    $('#memSumNow').onclick = async () => { read(); const b = $('#memSumNow'); b.disabled = true; b.textContent = 'Summarizing…'; try { await compressMemory(true); } catch (e) {} render(); bind(); };
  };
  render(); bind();
}

document.addEventListener('click', (e) => { if (e.target?.id === 'relMem') { closeSheet(); setTimeout(openMemorySheet, 50); } });

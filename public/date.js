// ---------- 💞 Dates: a short generated date scenario, played out in the 1:1 chat ----------
const DATE_ICONS = ['heart', 'flower', 'ribbon', 'gem', 'star', 'feather', 'shirt', 'book-heart', 'camera', 'gift', 'wine', 'candy', 'music', 'moon', 'sparkles'];
const dateOn = () => !!(chatState?.date && !isGroup() && !isAdventure());
const repliesSince = (i) => msgs.slice(i).filter(m => m.role === 'char').length;
async function planDate(c) {
  const nd = c.data?.extensions?.nightdeck || {}, w = (nd.world || nd.rpg?.world) ? await getWorld(nd.world || nd.rpg?.world).catch(() => null) : null;
  const t = await fetch('/api/inv/tastes', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ who: c.name, text: `${c.data?.personality || ''} ${c.data?.description || ''}`.slice(0, 1500) }) }).then(r => r.json()).catch(() => ({}));
  const a = chatState?.affection ?? 40, stage = typeof stageOf === 'function' ? stageOf(a) : null;
  const setting = w ? `World: ${w.name}. ${w.tagline || ''} Places: ${(w.regions || []).map(r => r.name).join(', ')}. ${(w.lore || '').slice(0, 400)}` : `Setting: ${phoneWorld(c) ? 'a modern city' : 'her own world'}. ${String(c.data?.scenario || '').slice(0, 300)}`;
  return strictJSON('You design short, memorable dates for an anime romance game. Reply with one JSON object only. Never use double quotes inside strings.',
    `${setting}\nShe is ${c.name}: ${String(c.data?.description || '').slice(0, 700)}\nPersonality: ${String(c.data?.personality || '').slice(0, 400)}\nShe loves: ${(t.loves || []).join(', ')}. She dislikes: ${(t.dislikes || []).join(', ')}.\n` +
    `Where they stand: ${stage ? stage[1] + ' (' + stage[2] + ')' : 'getting to know each other'}. It is ${typeof nowText === 'function' ? nowText() : ''}.\n\n` +
    `Plan ONE short date that fits her world (no technology it does not have), her tastes and the time of day. Small and specific beats a grand plan. ` +
    `Return {"title":"3-6 words","place":"a concrete place","vibe":"3-5 words","setup":"2 sentences, second person, how it starts","beats":["moment 1","moment 2 (something fun or tender)","moment 3"],"twist":"one small surprise that happens during it","ending":"how it can end if it goes well",` +
    `"keepsake":{"name":"something small she could give him at the end","note":"one line she would say giving it","icon":"${DATE_ICONS.join('|')}"}}`,
    700, 0.95, j => j.title && j.place && Array.isArray(j.beats));
}
async function askDate(viaTicket = false) {
  if (!cur || isGroup() || isAdventure()) return toast('Dates are for 1:1 chats');
  if (dateOn()) return endDate(false);
  const c = who(), a = chatState.affection ?? 40;
  await relLoad(); const odds = dateOdds(c, viaTicket);
  if (!odds.yes) {   // she can say no: affection, trust, mood, personality, timing all count
    relBump(c.file, 'datesDeclined', 1, 'Turned down a date');
    GIFT_NOTE = `${S.user} asked ${c.name} out on a date and she says no this time${odds.why.length ? ` (${odds.why.join('; ')})` : ''}. Decline in character: kind, teasing, flustered or cool, whatever fits her; she may hint at what would change her mind. Do not mention numbers.`;
    $('#input').value = viaTicket ? '*hands you a date invitation* Will you go out with me?' : '*asks you out on a date*'; return send();
  }
  toast(`Planning a date with ${c.name}…`);
  let plan; try { plan = await planDate(c); } catch (e) { return toast('Could not plan the date: ' + e.message); }
  sheet(`<div class="datecard"><small>DATE WITH ${esc(c.name.toUpperCase())}</small><h2>${esc(plan.title)}</h2><p class="dmeta">${esc(plan.place)} · ${esc(plan.vibe || '')}</p><p>${esc(plan.setup)}</p></div>
    <p class="hint">A short date: a few replies, one surprise. It ends by itself, or tap End date in the ➕ menu.</p>
    <div class="row end"><button class="ghost" id="dtRe">Another idea</button><button class="primary" id="dtGo">Let's go</button></div>`);
  $('#dtRe').onclick = () => { closeSheet(); askDate(true); };
  $('#dtGo').onclick = () => {
    closeSheet(); chatState.date = { plan, start: msgs.length, file: c.file, at: Date.now() }; saveChat(); renderDateBtn();
    msgs.push({ role: 'char', text: `*💞 Date: ${plan.title}. ${plan.place}.*\n\n${plan.setup}`, dateCard: true }); renderMsgs(); saveChat();
    $('#input').value = '*meets you there*'; send();
  };
}
function dateBlock() {
  if (!dateOn()) return '';
  const d = chatState.date, p = d.plan, n = repliesSince(d.start + 1);
  const now = n <= 0 ? `Open the date: ${p.beats[0]}` : n === 1 ? `Next moment: ${p.beats[1]}` : n === 2 ? `The surprise happens now: ${p.twist}` : n === 3 ? `Next moment: ${p.beats[2]}` :
    `Wrap the date up in THIS reply: ${p.ending}${p.keepsake?.name ? ` If it went well, she gives him ${p.keepsake.name} ("${p.keepsake.note}").` : ''} End warmly, leaving him wanting more.`;
  return `\n\n[DATE in progress: "${p.title}" at ${p.place}, vibe: ${p.vibe}] This is a short date. ${now} Keep replies vivid and compact; let ${S.user} react and choose. Stay in character.`;
}
const _systemPromptD = systemPrompt;
systemPrompt = function () { return _systemPromptD() + dateBlock(); };
async function endDate(auto = true) {
  if (!chatState?.date) return; const d = chatState.date, c = who(); chatState.date = null;
  const n = repliesSince(d.start + 1), good = n >= 3;
  if (good) {
    chatState.affection = Math.min(100, (chatState.affection || 0) + 8); chatState.lastChange = { a: 8, t: 3, why: 'date: ' + d.plan.title };
    chatState.trust = Math.min(100, (chatState.trust || 0) + 3);
    typeof onMilestone === 'function' && onMilestone('first_date', c);
    (chatState.memory ||= { summary: '', facts: [] }); (chatState.memory.facts ||= []).push(`Went on a date with ${S.user}: ${d.plan.title} at ${d.plan.place}.`);
    if (d.plan.keepsake?.name && (chatState.affection || 0) >= 35) giveKeepsake(c, { kind: 'date', key: 'date:' + d.at, name: d.plan.keepsake.name, desc: d.plan.keepsake.note, icon: d.plan.keepsake.icon });
    relBump(c.file, 'dates', 1, `Date: ${d.plan.title} (${d.plan.place})`); relOf(c.file).lastDate = Date.now(); relSave();
    toast(`💞 Date over: ${d.plan.title} · +8 affection`);
  } else if (!auto) toast('Date ended early');
  saveChat(); renderDateBtn(); renderRel?.(true);
}
setInterval(() => { if (dateOn() && repliesSince(chatState.date.start + 1) >= 5) endDate(true); }, 3000);
// ----- keepsakes she gives you -----
async function giveKeepsake(c, k) {
  const r = await fetch('/api/inv/keepsake', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ scope: cardScope(c), from: c.name, file: c.file, ...k }) }).then(r => r.json()).catch(() => null);
  if (r?.ok) { toast(`🎀 ${c.name} gave you: ${k.name}`); relBump(c.file, 'keepsakes', 1, `She gave you ${k.name}`); }
}
// as you get closer she gives you something personal (once per level)
const KEEP_LEVELS = [50, 75, 90];
async function keepsakeCheck() {
  if (!cur || isGroup() || isAdventure() || !chatState) return;
  const a = chatState.affection || 0, c = who(), got = (S.ksGot ||= {})[c.file] || 0;
  const lvl = KEEP_LEVELS.filter(x => a >= x && x > got).pop(); if (!lvl) return;
  S.ksGot[c.file] = lvl; saveSettings();
  try {
    const j = await strictJSON('You write a small personal gift a woman gives the man she is falling for, in an adult romance game. One JSON object only. Never use double quotes inside strings.',
      `She is ${c.name}: ${String(c.data?.description || '').slice(0, 600)}\nPersonality: ${String(c.data?.personality || '').slice(0, 300)}\nHow close they are: ${lvl >= 90 ? 'deeply in love and intimate' : lvl >= 75 ? 'lovers, intimate' : 'close, falling for him'}.\n` +
      `Return {"name":"the item, 2-5 words","note":"what she says or writes when giving it, in her voice, 1-2 sentences","icon":"${DATE_ICONS.join('|')}","spicy":false}. ` +
      `Make it personal to her (her hobby, her past, something she wore).${lvl >= 75 && (typeof hasPerk !== 'function' || hasPerk(c, 'spicy')) ? ' At this closeness it may be intimate and teasing (e.g. a pair of her panties, a lipstick-kissed letter, a garter) if that suits her; set spicy true then.' : ''}`,
      300, 0.95, j => j.name && j.note);
    await giveKeepsake(c, { kind: 'gift', key: `ks:${c.file}:${lvl}`, name: j.name, desc: j.note, icon: j.icon, spicy: !!j.spicy });
    GIFT_NOTE = `${c.name} has just given ${S.user} a personal gift: ${j.name} ("${j.note}"). If the moment allows, show her giving it.`;
  } catch (e) {}
}
setInterval(keepsakeCheck, 8000);
// ➕ menu: Ask her on a date / End date
function renderDateBtn() { const b = $('#btnDate'); if (!b) return; b.textContent = dateOn() ? '💔 End date' : '💞 Ask her on a date'; b.hidden = !cur || isGroup() || isAdventure(); }
(function () {
  const dir = document.getElementById('btnDirect'); if (!dir || document.getElementById('btnDate')) return;
  const b = document.createElement('button'); b.id = 'btnDate'; b.onclick = () => { $('#moreMenu') && ($('#moreMenu').hidden = true); askDate(false); }; dir.before(b); renderDateBtn();
})();
const _lifeOpenD = lifeOpen;
lifeOpen = async function (d) { const r = await _lifeOpenD(d); renderDateBtn(); return r; };

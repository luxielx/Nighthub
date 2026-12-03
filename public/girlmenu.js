// ---------- 💗 her menu on her own message, and a toolbar that fits the chat mode ----------
// Three chat modes: 'one' (you and her), 'group' (several girls, each with her own messages), 'story' (a narrator voices
// every character: each character's line in the story gets her own menu). Actions about HER live on her message;
// the toolbar keeps what is about the SCENE. One list of actions, each says in which modes it works.
const chatMode = () => !cur ? null : (typeof isAdventure === 'function' && isAdventure()) ? 'story' : isGroup() ? 'group' : 'one';
const firstName = (c) => c.name.split(' ')[0];
// say something as you, in the chat (used by "ask her number" so the scene plays it)
function sayInChat(text) { const i = $('#input'); if (!i || busy) return false; i.value = text; send(); return true; }

const GIRL_ACTS = [
  { id: 'story', icon: '💗', label: 'Our story', modes: ['one', 'group', 'story'], run: (c) => openOurStory(c) },
  { id: 'date', icon: '💞', label: () => dateOn() ? 'End the date' : 'Ask her on a date', modes: ['one'], run: () => askDate(false) },
  { id: 'turn', icon: '🎤', label: 'Her turn: she speaks next', modes: ['group'], run: (c) => girlMove(c) },
  { id: 'act', icon: '🎤', label: 'Let her act now', modes: ['story'], run: (c) => girlMove(c) },
  { id: 'ward', icon: '👗', label: 'Wardrobe', modes: ['one', 'group'], run: (c) => { if (isGroup()) speaker = c; openWardrobe(); } },
  { id: 'gift', icon: '🎁', label: 'Give her a gift', modes: ['one'], run: () => openGiftSheet() },
  { id: 'pic', icon: '📸', label: 'Picture of her', modes: ['one', 'group', 'story'], run: (c) => pictureOf(c) },
  { id: 'num', icon: '📇', label: 'Ask for her number', modes: ['one', 'group', 'story'], show: (c) => typeof plC === 'function' && plC(c.file)?.has !== true && phoneWorld(c),
    run: (c) => { PL.askFor = { file: c.file, t: Date.now() }; if (!sayInChat(chatMode() === 'one' ? 'Can I have your number?' : `${firstName(c)}, can I have your number?`)) { PL.askFor = null; toast('Wait for the reply first'); } } },
  { id: 'phone', icon: '📱', label: 'Message her on the phone', modes: ['one', 'group', 'story'], show: (c) => typeof plC === 'function' && !!plC(c.file)?.has, run: (c) => openPhone(c.file) },
  { id: 'solo', icon: '💬', label: 'Talk with her alone', modes: ['group', 'story'], show: (c) => c.file !== cur?.file, run: (c) => openChar(c) },
];
// she does or says something now (group: she is the next speaker; story: the narrator gives her the moment)
function girlMove(c) {
  if (!cur || busy) return;
  if (isGroup()) speaker = c;
  chatState.director = { text: `${c.name} takes the initiative right now: she says or does something on her own, in character, without waiting for ${S.user}.`, keep: false };
  renderDirector?.(); streamReply();
}
// a picture of her (her look and face), into the chat
async function pictureOf(c) {
  if (!cur) return;
  if (chatMode() !== 'story') { if (isGroup()) speaker = c; return chatPicture(); }
  const tags = typeof charTags === 'function' ? await charTags(c).catch(() => '') : '';
  const o = await genDialog({ kind: 'image', ctx: 'chat', char: c, base: `solo, 1girl, ${tags}${chatState?.location ? ', ' + chatState.location : ''}`, title: `📸 Picture of ${c.name}` });
  if (!o) return;
  const msg = { role: 'char', who: c.file, text: `*A picture of ${c.name}.*`, media: Array.from({ length: o.count }, () => ({ kind: 'job', label: 'Queued…' })) };
  msgs.push(msg); renderMsgs(); saveChat();
  await runImages(o, (i, x) => { if (x) { msg.media[i] = x; renderMsgs(); } });
  msg.media = msg.media.filter(x => x.kind !== 'job'); addToGallery(msg.media, c.file); renderMsgs(); saveChat();
}
// the menu itself: next to her name on her message (or her line in a story)
function girlMenu(c, anchor) {
  document.querySelector('.gmenu')?.remove();
  const mode = chatMode(); if (!c || !mode) return;
  const acts = GIRL_ACTS.filter(a => a.modes.includes(mode) && (!a.show || a.show(c)));
  const m = document.createElement('div'); m.className = 'gmenu';
  m.innerHTML = `<div class="gmhead">${avatarHtml(c, 'sm')}<b>${esc(c.name)}</b>${typeof moodOf === 'function' && typeof moodShown === 'function' ? `<small>${esc(moodShown(c, moodOf(c).m))}</small>` : ''}</div>` +
    acts.map(a => `<button data-ga="${a.id}">${a.icon} ${esc(typeof a.label === 'function' ? a.label(c) : a.label)}</button>`).join('');
  document.body.appendChild(m);
  const r = anchor.getBoundingClientRect(), w = m.offsetWidth, h = m.offsetHeight;
  m.style.left = Math.max(8, Math.min(innerWidth - w - 8, r.left)) + 'px';
  m.style.top = (r.bottom + h + 8 > innerHeight ? Math.max(8, r.top - h - 4) : r.bottom + 4) + 'px';
  m.querySelectorAll('[data-ga]').forEach(b => b.onclick = (e) => { e.stopPropagation(); m.remove(); try { GIRL_ACTS.find(a => a.id === b.dataset.ga).run(c); } catch (er) { toast('⚠️ ' + er.message); } });
  setTimeout(() => document.addEventListener('click', function off(e) { if (!m.contains(e.target)) { m.remove(); document.removeEventListener('click', off); } }), 0);
}
// put the button on her messages after every render
const _renderMsgsGM = renderMsgs;
renderMsgs = function (...a) {
  const r = _renderMsgsGM.apply(this, a);
  try {
    const mode = chatMode(), el = $('#msgs'); if (!mode || !el) return r;
    if (mode === 'story') {   // each character's line in the narration, and a row of who is in each part of the story
      const names = typeof knownSpeakers === 'function' ? knownSpeakers() : new Map();
      const cast = [...new Map([...names.values()].filter(v => v.card).map(v => [v.card.file, v.card])).values()];
      const words = (c) => c.name.split(/\s+/).map(w => w.replace(/[^\p{L}'’-]/gu, '')).filter(w => w.length > 2 && !/^(dr|doctor|director|professor|prof|captain|lady|lord|miss|mrs|ms|mr|sir|madam|sister|agent|officer|detective|commander|general)$/i.test(w));
      el.querySelectorAll('.m:not(.user)').forEach(row => {
        const bub = row.querySelector('.bub[data-mi]'), m = bub && msgs[+bub.dataset.mi]; if (!m || m.sys || m.streaming || row.querySelector('.gmcast')) return;
        const here = cast.filter(c => words(c).some(w => new RegExp(`(^|[^\\p{L}])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}])`, 'u').test(m.text || '')));
        if (!here.length) return;
        const box = document.createElement('div'); box.className = 'gmcast'; box.innerHTML = '<small>In this scene</small>';
        for (const c of here) { const b = document.createElement('button'); b.className = 'gmchip'; b.title = `${c.name}: our story, let her act, her picture, her number…`; b.innerHTML = `${avatarHtml(c, 'sm')}<span>${esc(words(c)[0] || c.name)}</span>`; b.onclick = (e) => { e.stopPropagation(); girlMenu(c, b); }; box.appendChild(b); }
        bub.after(box);
      });
      el.querySelectorAll('.say').forEach(sy => { if (sy.querySelector('.gmbtn')) return; const n = sy.querySelector('b')?.textContent?.trim(), hit = n && names.get(n.toLowerCase()); if (!hit?.card) return;
        const b = document.createElement('button'); b.className = 'gmbtn'; b.title = `${hit.card.name}: our story, her picture, her number…`; b.textContent = '⋯'; b.onclick = (e) => { e.stopPropagation(); girlMenu(hit.card, b); };
        sy.querySelector('b').after(b); });
    } else el.querySelectorAll('.m:not(.user)').forEach(row => {
      const bub = row.querySelector('.bub[data-mi]'), m = bub && msgs[+bub.dataset.mi], c = m && charOf(m); if (!c || m.sys || row.querySelector('.who .gmbtn')) return;
      const b = document.createElement('button'); b.className = 'gmbtn'; b.title = `${c.name}: our story, date, wardrobe, gift, her picture, her number…`; b.textContent = '⋯'; b.onclick = (e) => { e.stopPropagation(); girlMenu(c, b); };
      row.querySelector('.who')?.appendChild(b);
    });
  } catch (e) { console.warn('girl menu', e); }
  return r;
};
// the toolbar fits the mode: girl things leave the ⋯ menu (they are on her message now); the ⚡ chip says what it does
function sceneMove() {
  const mode = chatMode(); if (!mode || busy) return;
  if (mode === 'one') return herNow();
  if (isGroup()) speaker = pickSpeaker();
  chatState.director = { text: mode === 'group' ? `Someone in the group takes the initiative right now (a new topic, an action, a tease) without waiting for ${S.user}.` : `The story moves on by itself now: something happens or a character acts, without waiting for ${S.user}.`, keep: false };
  renderDirector?.(); streamReply();
}
let TB_KEY = '';
function fitToolbar() {
  const mode = chatMode(), key = (cur?.file || '') + mode; if (key === TB_KEY) return; TB_KEY = key; if (!mode) return;
  for (const id of ['btnOurStory', 'btnDate', 'btnWardrobe']) { const b = document.getElementById(id); if (b) b.hidden = true; }   // on her message now
  const ph = $('#btnPhone'); if (ph) ph.hidden = mode !== 'one';
  const g = $('#btnGift'); if (g) g.hidden = mode !== 'one';
  const nw = $('#btnNow'); if (nw) { nw.textContent = mode === 'one' ? '⚡ Her move' : mode === 'group' ? '⚡ Their move' : '⚡ Story move'; nw.title = mode === 'one' ? 'She talks or acts right now, without waiting for you' : mode === 'group' ? 'Someone takes the initiative' : 'The story moves on by itself'; nw.onclick = sceneMove; }
  const pic = $('#btnPic'); if (pic) pic.title = mode === 'one' ? 'A picture of her, in this scene' : 'A picture of the scene (for one girl: ⋯ on her message)';
  renderMsgs();
}
// the other buttons put themselves back (date / wardrobe refresh their own state): keep the toolbar right
setInterval(() => { try { const m = chatMode(); for (const id of ['btnOurStory', 'btnDate', 'btnWardrobe']) { const b = document.getElementById(id); if (b && !b.hidden) b.hidden = true; }
  const g = $('#btnGift'); if (g && m && g.hidden !== (m !== 'one')) g.hidden = m !== 'one'; const ph = $('#btnPhone'); if (ph && m && ph.hidden !== (m !== 'one')) ph.hidden = m !== 'one'; fitToolbar(); } catch (e) {} }, 800);

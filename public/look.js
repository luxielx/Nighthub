// ---------- her look: a structured appearance profile on every woman's card, used by every picture of her ----------
const LOOK_FIELDS = [
  ['age', 'Age', '27'], ['height', 'Height', 'tall / average / petite'], ['build', 'Build', 'petite, slender, athletic, curvy, plump, voluptuous…'],
  ['bust', 'Bust', 'small / medium / large / huge'], ['vibe', 'Vibe', 'cute / elegant / sporty / mature…'], ['hair', 'Hair', 'long silver hair, purple streaks, side bangs'], ['eyes', 'Eyes', 'purple eyes, sharp gaze'],
  ['skin', 'Skin', 'fair skin'], ['face', 'Face', 'mature face, beauty mark under left eye'], ['outfit', 'Usual outfit', 'black off-shoulder dress, long gloves'],
  ['accessories', 'Accessories', 'silver choker, earrings'], ['extra', 'Anything else', 'tattoo on shoulder, glasses…'],
];
// body types vary: petite and cute, average, tall, curvy, mature… (all adult women). A random archetype is suggested only when the card says nothing.
const BODY_ARCH = [
  ['petite', 'petite, slender', 'small', 'cute'], ['petite', 'petite, slim', 'medium', 'cute'], ['short', 'small frame, soft', 'small', 'gentle'],
  ['average', 'slim', 'medium', 'cool'], ['average', 'athletic, toned', 'small', 'sporty'], ['average', 'slender', 'medium', 'elegant'], ['average', 'soft, plump', 'large', 'gentle'],
  ['average', 'curvy', 'large', 'sultry'], ['tall', 'slender, long legs', 'medium', 'elegant'], ['tall', 'athletic, muscular', 'medium', 'tomboyish'],
  ['tall', 'curvy, wide hips', 'large', 'mature'], ['average', 'voluptuous', 'huge', 'mature'],
];
const randomBody = () => { const [height, build, bust, vibe] = BODY_ARCH[Math.floor(Math.random() * BODY_ARCH.length)]; return { height, build, bust, vibe }; };
const BODY_HINT = () => { const b = randomBody(); return `${b.height} height, ${b.build} build, ${b.bust} bust, ${b.vibe} vibe`; };
const BODY_FIELDS = '"height":"petite|short|average|tall","build":"petite|slender|slim|athletic|toned|soft|plump|curvy|voluptuous|muscular (one or two words)","bust":"small|medium|large|huge","vibe":"cute|gentle|cool|elegant|sporty|tomboyish|sultry|mature"';
const VIBE_TAG = { cute: 'cute', gentle: 'gentle smile', cool: 'cool beauty', elegant: 'elegant', sporty: 'sporty', tomboyish: 'tomboy', sultry: 'seductive', mature: 'mature female' };
const LOOK_NEG = 'child, loli, young girl, childish body, childish proportions, short stature child, (bad hands, deformed hands, extra fingers, fused fingers:1.2)';
const lookOf = (c) => c?.data?.extensions?.nightdeck?.look || null;
const noun = (v, n, re) => { v = String(v || '').trim(); return !v ? '' : re.test(v) ? v : v + ' ' + n; };
function lookTags(L) {
  if (!L) return '';
  const age = +L.age || 0, h = String(L.height || '').toLowerCase(), bust = String(L.bust || '').toLowerCase().replace(/\s*(breasts?|bust)\s*$/, '');
  return [
    'adult woman', VIBE_TAG[String(L.vibe || '').toLowerCase()] || '', age >= 30 && !/cute/i.test(L.vibe || '') ? 'mature female' : '', age ? `${Math.max(20, age)} years old` : '',
    /tall/.test(h) ? 'tall female' : /petite/.test(h) ? 'petite' : /short/.test(h) ? 'short' : '',
    L.build, bust ? `${bust} breasts` : '', L.hair, noun(L.eyes, 'eyes', /eye/), noun(L.skin, 'skin', /skin/), L.face, L.outfit, L.accessories, String(L.extra || '').length < 70 ? L.extra : '',
  ].flatMap(x => String(x || '').split(',')).map(x => x.trim()).filter((x, i, a) => x && a.indexOf(x) === i).join(', ').replace(/_/g, ' ');   // one phrase each, no repeats
}
const stripForcedAge = (t) => String(t || '').split(',').map(x => x.trim()).filter(x => x && !/^(mature female|mature woman|petite adult woman)$/i.test(x)).join(', ');
// the tags to draw her with: the look profile first (it carries age and body), then her older free tags
async function charTags(c, { ensure = true } = {}) {
  let L = lookOf(c);
  if (!L && ensure && !isGroup(c)) L = await aiLook(c).catch(() => null);
  const old = stripForcedAge(c?.data?.extensions?.nightdeck?.image_tags || '');
  return [lookTags(L), old].filter(Boolean).join(', ') || 'adult woman';
}
// fill a profile from what her card already says (once), then keep it on the card
async function aiLook(c, save = true) {
  const d = c.data || {}, nd = d.extensions?.nightdeck || {};
  const t = await llmOnce('You read a character card and write her permanent visual profile for an anime image model. Reply with one JSON object only.',
    `Character: ${c.name}${nd.age ? ` (age ${nd.age})` : ''}\nDescription: ${String(d.description || '').slice(0, 1400)}\nKnown tags: ${nd.image_tags || '-'}\n\n` +
    `Return {"age":25,${BODY_FIELDS},"hair":"color, length, style","eyes":"","skin":"","face":"face shape, distinctive marks","outfit":"her usual clothes, concrete pieces","accessories":"","extra":"only other VISIBLE features (tattoo, glasses, scar), else empty"}. ` +
    `She is an adult woman (20+). Use what the card says about her body and age; women differ (petite and cute, tall, curvy, mature…), so do not default to one type. Only if the card says nothing about her body use: ${BODY_HINT()}. Keep it consistent. Short concrete phrases, no poses or moods.`, 420, 0.4);
  const m = t.match(/\{[\s\S]*\}/); if (!m) throw new Error('no look');
  const L = JSON.parse(m[0].replace(/,\s*}/g, '}'));
  L.age = Math.max(20, +L.age || +nd.age || 25);
  if (save) await saveLook(c, L);
  return L;
}
async function saveLook(c, L) {
  const data = JSON.parse(JSON.stringify(c.data || {}));
  data.extensions ||= {}; data.extensions.nightdeck = { ...(data.extensions.nightdeck || {}), look: L };
  if (L.age && !data.extensions.nightdeck.age) data.extensions.nightdeck.age = L.age;
  const r = await fetch('/api/cards/save', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ data, avatar: c.avatar || null, file: c.file, overwrite: true }) }).then(r => r.json()).catch(e => ({ error: e.message }));
  if (r.error) throw new Error(r.error);
  c.data = data; return L;
}
function openLookSheet(c) {
  const L = lookOf(c) || {};
  sheet(`<h3>${avatarHtml(c)} ${esc(c.name)}: her look</h3><p class="hint">Every picture of her is drawn from this profile (with "adult woman" always added). Change it and new pictures follow.</p>
    <div class="lookgrid">${LOOK_FIELDS.map(([k, label, ph]) => `<label class="glabel">${label}<input data-lk="${k}" value="${esc(String(L[k] ?? ''))}" placeholder="${esc(ph)}"></label>`).join('')}</div>
    <p class="hint" id="lkPrev">${esc(lookTags(L))}</p>
    <div class="row end"><button class="ghost" id="lkAI">Fill from her description</button><button class="primary" id="lkSave">Save look</button></div>`);
  const read = () => Object.fromEntries([...document.querySelectorAll('[data-lk]')].map(i => [i.dataset.lk, i.value.trim()]).filter(([, v]) => v));
  document.querySelectorAll('[data-lk]').forEach(i => i.oninput = () => { $('#lkPrev').textContent = lookTags(read()); });
  $('#lkAI').onclick = async () => { const b = $('#lkAI'); b.disabled = true; b.textContent = 'Reading her card…';
    try { const n = await aiLook(c, false); document.querySelectorAll('[data-lk]').forEach(i => { if (n[i.dataset.lk] != null) i.value = n[i.dataset.lk]; }); $('#lkPrev').textContent = lookTags(read()); } catch (e) { toast('Could not read her card: ' + e.message); }
    b.disabled = false; b.textContent = 'Fill from her description'; };
  $('#lkSave').onclick = async () => { const n = read(); if (+n.age && +n.age < 20) return toast('She has to be an adult (20+).');
    try { await saveLook(c, n); toast('Look saved. New pictures will use it.'); closeSheet(); } catch (e) { toast('⚠️ ' + e.message); } };
}
// card menu: add "Her look"
const _cardMenu0 = cardMenu;
cardMenu = function (c) {
  _cardMenu0(c);
  if (cardKind(c) !== 'character') return;
  const list = document.querySelector('.pwrlist'); if (!list) return;
  const b = document.createElement('button'); b.className = 'pwr'; b.innerHTML = '<b>Her look</b><small>Age, body, hair, outfit: what every picture of her is drawn from</small>';
  b.onclick = () => openLookSheet(c); list.insertBefore(b, list.children[2] || null);
};

import ICAL from './ical.min.js';
import { createSheetsSync } from './sheets-sync.js';

/* ---------- utilidades ---------- */
const MESES = ['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];
const DIAS = ['domingo','lunes','martes','miércoles','jueves','viernes','sábado'];
const DIAS3 = ['Dom','Lun','Mar','Mié','Jue','Vie','Sáb'];
const pad = n => String(n).padStart(2, '0');
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
const day0 = d => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const sameDay = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
const mondayOf = d => addDays(day0(d), -((d.getDay() + 6) % 7));
const hhmm = d => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

function ago(ts) {
  const m = Math.round((Date.now() - ts) / 60000);
  if (m < 1) return 'hace un momento';
  if (m < 60) return `hace ${m} min`;
  const h = Math.round(m / 60);
  if (h < 48) return `hace ${h} h`;
  return `hace ${Math.round(h / 24)} días`;
}

const store = {
  get(k, d) { try { const v = localStorage.getItem('tm_' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('tm_' + k, JSON.stringify(v)); } catch { /* sin espacio: se ignora */ } }
};

function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === false || v == null) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) {
    if (kid == null || kid === false) continue;
    el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  }
  return el;
}

function nativeHttp() {
  const C = window.Capacitor;
  if (!C || !C.isNativePlatform || !C.isNativePlatform()) return null;
  return (C.Plugins && C.Plugins.CapacitorHttp) || null;
}

async function http(url, opts = {}, ms = 25000) {
  const N = nativeHttp();
  if (N) {
    // Peticion nativa explicita: no depende de que Capacitor parchee fetch.
    const r = await N.request({
      url, method: opts.method || 'GET', headers: opts.headers || {},
      responseType: 'arraybuffer', connectTimeout: ms, readTimeout: ms
    });
    let bytes;
    if (typeof r.data === 'string') {
      const bin = atob(r.data);
      bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    } else {
      bytes = new TextEncoder().encode(JSON.stringify(r.data == null ? '' : r.data));
    }
    return new Response([204, 205, 304].includes(r.status) ? null : bytes, { status: r.status });
  }
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try { return await fetch(url, { ...opts, signal: ctl.signal }); }
  finally { clearTimeout(t); }
}

async function readText(res) {
  const buf = await res.arrayBuffer();
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); }
  catch { return new TextDecoder('iso-8859-15').decode(buf); }
}

const settings = () => store.get('settings', { ics: '', key: '' });

/* ---------- estado general ---------- */
const $ = s => document.querySelector(s);
const main = $('#main');
let view = store.get('view', 'cal');
let showSettings = false;

const TITLES = { cal: 'Calendario', super: 'Súper', likes: 'Me gustan', wx: 'Tiempo' };

function setHead(title, sub) {
  $('#title').replaceChildren(h('span', {}, title));
  $('#sub').textContent = sub || '';
}

const FRASES = {
  cal: ['Hoy toca sobrevivir.', 'Agenda al día. Tú, no tanto.', 'Respira. Ya casi.', 'Lo importante, primero.'],
  super: ['Si no está en la lista, no existe.', 'Otra vez sin leche, seguro.', 'Compra lo justo. Sí, lo justo.', 'Que no se te olvide el pan.'],
  likes: ['Cosas que merecen la pena.', 'Apunta antes de que se te olvide.', 'Tu gusto, tu problema.', 'Esto es lo bueno.'],
  wx: ['Mira por la ventana, anda.', 'El paraguas no es opcional.', 'Previsión: lo que toque.', 'Abrígate, por si acaso.'],
  settings: ['Aquí se toca lo serio.', 'No rompas nada.', 'Claves privadas: no las enseñes.']
};
let fraseKey = '', fraseTxt = '';
function setBubble(k) {
  if (k !== fraseKey) {
    fraseKey = k;
    const l = FRASES[k];
    fraseTxt = l[Math.floor(Math.random() * l.length)];
  }
  $('#bubble').textContent = fraseTxt;
}

function render() {
  document.querySelectorAll('#nav button[data-view]').forEach(b => {
    if (!showSettings && b.dataset.view === view) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  });
  if (showSettings) $('#gear').setAttribute('aria-current', 'page');
  else $('#gear').removeAttribute('aria-current');
  const vk = showSettings ? 'settings' : view;
  document.body.dataset.view = vk;
  setBubble(vk);
  if (showSettings) return renderSettings();
  ({ cal: renderCal, super: renderSuper, likes: renderLikes, wx: renderWx })[view]();
  // al entrar en una pestaña con datos remotos, se refrescan si están viejos
  if (view === 'cal' && !cal.loading && (settings().ics || '').trim() && Date.now() - cal.at > 15 * 60000) refreshCal();
  if (view === 'wx' && !wx.loading) refreshWx(false);
}

document.querySelectorAll('#nav button[data-view]').forEach(b => b.addEventListener('click', () => {
  view = b.dataset.view; showSettings = false; store.set('view', view); render();
}));
$('#gear').addEventListener('click', () => { showSettings = !showSettings; render(); });

/* ---------- CALENDARIO (Google Calendar por iCal) ---------- */
const cal = {
  sel: day0(new Date()), monthly: store.get('calMode', 'day') === 'month',
  source: null, from: 0, until: 0, events: null, at: 0, loading: false, error: ''
};
const monthStart = (d, offset = 0) => new Date(d.getFullYear(), d.getMonth() + offset, 1);
const covered = (a, b) => cal.events && cal.from <= +a && cal.until >= +b;
const calendarUrl = () => (settings().ics || '').trim().replace(/^webcal:/i, 'https:');

(function loadCalCache() {
  const c = store.get('calcache', null);
  if (c && Array.isArray(c.events)) {
    cal.events = c.events.map(e => ({ ...e, s: new Date(e.s), e: new Date(e.e) }));
    // La caché anterior solo cubría parte del mes. Conservar esos días y pedir datos nuevos.
    cal.from = c.from ?? +addDays(day0(new Date(c.at)), -14);
    cal.until = c.until ?? +addDays(day0(new Date(c.at)), 75);
    cal.at = c.from && c.until ? c.at : 0;
  }
})();

function parseICS(text) {
  const root = new ICAL.Component(ICAL.parse(text));
  for (const vtz of root.getAllSubcomponents('vtimezone')) {
    try {
      const tzid = vtz.getFirstPropertyValue('tzid');
      if (tzid && !ICAL.TimezoneService.has(tzid)) {
        ICAL.TimezoneService.register(tzid, new ICAL.Timezone({ component: vtz, tzid }));
      }
    } catch { /* zona rara: se ignora */ }
  }

  const masters = new Map();
  const exceptions = [];

  for (const ve of root.getAllSubcomponents('vevent')) {
    const ev = new ICAL.Event(ve, { exceptions: [] });
    if (ev.isRecurrenceException()) exceptions.push(ev);
    else if (ve.getFirstPropertyValue('status') !== 'CANCELLED') masters.set(ev.uid, ev);
  }
  for (const ex of exceptions) {
    const m = masters.get(ex.uid);
    if (m) m.relateException(ex);
    else masters.set(ex.uid + '|' + ex.recurrenceId.toString(), ex);
  }

  return masters;
}

// Expandir las repeticiones por bloques de meses completos. El iCal solo vive en memoria.
function expandCalendar(masters, anchor) {
  const winStart = monthStart(anchor, -2);
  const winEnd = monthStart(anchor, 4);
  const out = [];
  const push = (item, start, end) => {
    if (item.component.getFirstPropertyValue('status') === 'CANCELLED' || !start) return;
    const s = start.toJSDate();
    let e = end ? end.toJSDate() : s;
    if (e <= s) e = start.isDate ? addDays(s, 1) : s;
    if (e < winStart || s >= winEnd) return;
    out.push({ s, e, ad: !!start.isDate, t: item.summary || '(sin título)', l: item.location || '' });
  };

  for (const ev of masters.values()) {
    try {
      if (ev.isRecurring()) {
        const it = ev.iterator();
        for (let i = 0; i < 20000; i++) {
          const next = it.next();
          if (!next || next.toJSDate() >= winEnd) break;
          const d = ev.getOccurrenceDetails(next);
          // Las excepciones con fecha propia se incluyen abajo, aunque cambien de mes.
          if (d.item === ev || d.item.modifiesFuture()) push(d.item, d.startDate, d.endDate);
        }
        for (const ex of Object.values(ev.exceptions)) {
          if (!ex.modifiesFuture() && ex.startDate) push(ex, ex.startDate, ex.endDate);
        }
      } else {
        push(ev, ev.startDate, ev.endDate);
      }
    } catch { /* un evento roto no tumba el resto */ }
  }
  cal.events = out.sort((a, b) => a.s - b.s);
  cal.from = +winStart;
  cal.until = +winEnd;
}

async function refreshCal() {
  const url = calendarUrl();
  if (!url || cal.loading) return;
  cal.loading = true; cal.error = '';
  if (view === 'cal' && !showSettings) renderCal();
  try {
    const res = await http(url);
    if (!res.ok) throw new Error(`Google respondió ${res.status}. ¿La dirección iCal sigue siendo válida?`);
    const text = await readText(res);
    if (!text.includes('BEGIN:VCALENDAR')) throw new Error('Esa dirección no devuelve un calendario iCal.');
    if (url !== calendarUrl()) return;
    cal.source = parseICS(text);
    expandCalendar(cal.source, cal.sel);
    cal.at = Date.now();
    store.set('calcache', { at: cal.at, from: cal.from, until: cal.until, events: cal.events.map(e => ({ ...e, s: +e.s, e: +e.e })) });
  } catch (err) {
    cal.error = err && err.message && !/fetch|abort|network/i.test(err.message)
      ? err.message
      : 'No se pudo conectar con Google Calendar. Detalle (' + (nativeHttp() ? 'nativo' : 'web') + '): ' + (err && (err.name + ': ' + err.message) || 'desconocido');
  } finally {
    cal.loading = false;
    if (url !== calendarUrl()) { cal.error = ''; refreshCal(); }
    else if (view === 'cal' && !showSettings) renderCal();
  }
}

function durText(ev) {
  if (ev.ad) {
    const days = Math.round((ev.e - ev.s) / 86400000);
    return days > 1 ? `Todo el día · ${days} días` : 'Todo el día';
  }
  const min = Math.round((ev.e - ev.s) / 60000);
  if (min <= 0) return '';
  const hh = Math.floor(min / 60), mm = min % 60;
  return [hh ? `${hh} h` : '', mm ? `${mm} min` : ''].filter(Boolean).join(' ');
}

function dayLabel(d) {
  const today = day0(new Date());
  const name = `${DIAS[d.getDay()].slice(0, 3).toUpperCase()} ${d.getDate()}`;
  if (sameDay(d, today)) return `Hoy · ${name}`;
  if (sameDay(d, addDays(today, 1))) return `Mañana · ${name}`;
  return `${name} ${MESES[d.getMonth()].slice(0, 3).toUpperCase()}`;
}

function eventsOn(d) {
  const end = addDays(d, 1);
  if (!covered(d, end)) return null;
  return cal.events.filter(e => e.s < end && (e.e > d || +e.s === +d));
}

function renderCal() {
  const { sel, monthly } = cal;
  const today = day0(new Date());
  const first = monthly ? monthStart(sel) : mondayOf(sel);
  const end = monthly ? monthStart(sel, 1) : addDays(first, 7);
  const connected = !!calendarUrl();
  if (cal.source && !covered(first, end)) expandCalendar(cal.source, sel);
  if (connected && !cal.source && !covered(first, end) && !cal.loading && !cal.error) {
    refreshCal();
    return;
  }
  const fullDate = d => `${DIAS[d.getDay()]} ${d.getDate()} de ${MESES[d.getMonth()]} de ${d.getFullYear()}`;
  const monthLabel = `${cap(MESES[sel.getMonth()])} ${sel.getFullYear()}`;
  setHead(monthly || !sameDay(sel, today) ? 'Agenda' : 'Hoy', fullDate(sel));

  const select = d => { cal.sel = d; renderCal(); };
  const shift = delta => {
    if (!monthly) return select(addDays(sel, 7 * delta));
    const last = addDays(monthStart(sel, delta + 1), -1).getDate();
    select(addDays(monthStart(sel, delta), Math.min(sel.getDate(), last) - 1));
  };
  const modeButton = (label, month) => h('button', {
    type: 'button', 'aria-pressed': String(monthly === month),
    onclick: () => {
      if (cal.monthly === month) return;
      cal.monthly = month;
      store.set('calMode', month ? 'month' : 'day');
      renderCal();
    }
  }, label);
  const period = monthly ? 'Mes' : 'Semana';
  const modes = h('div', { class: 'cal-modes', role: 'group', 'aria-label': 'Vista del calendario' },
    modeButton('Día', false), modeButton('Mes', true));
  const bar = h('div', { class: 'weekbar' },
    h('button', { type: 'button', 'aria-label': period + ' anterior', onclick: () => shift(-1) }, '‹'),
    h('div', { class: 'range', 'aria-live': 'polite' }, monthLabel),
    h('button', { type: 'button', 'aria-label': period + ' siguiente', onclick: () => shift(1) }, '›'),
    h('button', { type: 'button', onclick: () => select(day0(new Date())) }, 'Hoy'));
  const grid = h('div', { class: monthly ? 'month-grid' : 'week', role: 'group',
    'aria-label': monthly ? monthLabel : 'Semana' });
  if (monthly) {
    for (let i = 1; i <= 7; i++) grid.append(h('span', { 'aria-hidden': 'true' }, DIAS3[i % 7]));
  }
  for (let d = first; d < end; d = addDays(d, 1)) {
    const current = sameDay(d, today);
    const count = monthly && connected ? eventsOn(d)?.length : null;
    const summary = count == null ? '' : count === 1 ? ', 1 cita' : `, ${count} citas`;
    const button = h('button', {
      type: 'button', class: (monthly ? 'month-day' : 'day') + (current ? ' today' : ''),
      'aria-pressed': String(sameDay(d, sel)), 'aria-current': current ? 'date' : null,
      'aria-label': fullDate(d) + summary, onclick: () => select(d)
    }, monthly ? null : h('span', {}, DIAS3[d.getDay()]), h('b', {}, d.getDate()));
    if (monthly) {
      if (d === first) button.style.gridColumnStart = (d.getDay() + 6) % 7 + 1;
      const markers = h('span', { class: 'markers', 'aria-hidden': 'true' });
      for (let i = 0; i < Math.min(3, count); i++) markers.append(h('i'));
      button.append(markers);
    }
    grid.append(button);
  }
  const nodes = [modes, bar, grid];
  if (!connected) {
    main.replaceChildren(...nodes, h('div', { class: 'cal-setup' }));
    return;
  }
  if (cal.loading) nodes.push(h('div', { class: 'muted small' }, 'Actualizando…'));
  if (cal.error) nodes.push(h('div', { class: 'note err' }, cal.error + (covered(first, end) ? ' Te enseño lo último que descargué.' : ' No hay datos completos para estas fechas.')));

  nodes.push(h('div', { class: 'divider' }, h('b', {}, dayLabel(sel)), h('i', {})));

  const list = eventsOn(sel);
  if (!list) {
    if (!cal.loading && !cal.error) nodes.push(h('div', { class: 'muted' }, 'Sin datos para esta fecha.'));
  } else {
    list.sort((x, y) => (y.ad - x.ad) || (x.s - y.s));
    if (!list.length) nodes.push(h('div', { class: 'muted' }, 'Nada este día. Disfrútalo mientras dure.'));
    const nowD = new Date();
    const isToday = sameDay(sel, nowD);
    const nextEv = isToday ? list.find(e => !e.ad && e.e > nowD) : null;
    for (const ev of list) {
      const past = isToday && !ev.ad && ev.e <= nowD;
      const meta = [durText(ev), ev.l].filter(Boolean).join(' · ');
      nodes.push(h('div', { class: 'ev' + (past ? ' past' : '') + (ev === nextEv ? ' next' : '') },
        h('time', {}, ev.ad ? 'Día' : hhmm(ev.s)),
        h('div', { class: 'body' },
          h('div', { class: 't' }, ev.t),
          meta ? h('div', { class: 'm' }, meta) : null),
        ev === nextEv ? h('div', { class: 'tag' }, 'siguiente') : null));
    }
    if (cal.at) nodes.push(h('div', { class: 'muted small' }, `Calendario actualizado ${ago(cal.at)}`));
  }
  nodes.push(h('button', { type: 'button', class: 'btn', disabled: cal.loading, onclick: refreshCal }, 'Actualizar'));
  main.replaceChildren(...nodes);
}

/* ---------- SÚPER ---------- */
let superItems = store.get('super', []);
const saveSuper = () => { store.set('super', superItems); sheetsSync?.schedule(); };

function renderSuper() {
  const done = superItems.filter(i => i.done).length;
  setHead('Súper', superItems.length ? `${done} de ${superItems.length} cogidas` : 'Lista vacía');
  const input = h('input', { type: 'text', placeholder: 'Añadir al súper…', 'aria-label': 'Añadir al súper', autocomplete: 'off', enterkeyhint: 'done' });
  const add = () => {
    const text = input.value.trim();
    if (!text) return;
    superItems.push({ id: uid(), text, done: false });
    saveSuper(); renderSuper();
    $('#main input')?.focus();
  };
  input.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); add(); } });

  const nodes = [h('div', { class: 'addrow' }, input, h('button', { type: 'button', 'aria-label': 'Añadir', onclick: add }, '+'))];
  const sorted = [...superItems.filter(i => !i.done), ...superItems.filter(i => i.done)];
  if (!sorted.length) nodes.push(h('div', { class: 'muted' }, 'No falta nada. Sospechoso.'));
  const lst = h('div', { class: 'list' });
  for (const it of sorted) {
    lst.append(h('div', { class: 'item' + (it.done ? ' done' : '') },
      h('button', { type: 'button', class: 'toggle', 'aria-pressed': it.done ? 'true' : 'false', onclick: () => { it.done = !it.done; saveSuper(); renderSuper(); } },
        h('span', { class: 'box', 'aria-hidden': 'true' }, it.done ? '✓' : ''),
        h('span', { class: 'txt' }, it.text)),
      h('button', { type: 'button', class: 'x', 'aria-label': `Borrar ${it.text}`, onclick: () => { superItems = superItems.filter(x => x.id !== it.id); saveSuper(); renderSuper(); } }, '✕')));
  }
  if (sorted.length) nodes.push(lst);
  if (done) {
    nodes.push(h('div', { class: 'right' }, h('button', { type: 'button', class: 'btn', onclick: () => { superItems = superItems.filter(i => !i.done); saveSuper(); renderSuper(); } }, 'Borrar las cogidas')));
  }
  main.replaceChildren(...nodes);
}

/* ---------- ME GUSTAN ---------- */
const CATS = ['Pelis', 'Libros', 'Sitios', 'Música', 'Otros'];
let likes = store.get('likes', []);
const saveLikes = () => { store.set('likes', likes); sheetsSync?.schedule(); };
const lk = { cat: 'Todo', q: '' };

function renderLikes() {
  setHead('Gustos', 'Cosas que no quieres olvidar');
  const search = h('input', { type: 'search', class: 'field', placeholder: 'Buscar…', 'aria-label': 'Buscar', value: lk.q, autocomplete: 'off' });
  const listBox = h('div', { class: 'notes' });
  const fill = () => {
    const q = lk.q.trim().toLowerCase();
    const items = likes
      .filter(n => lk.cat === 'Todo' || n.cat === lk.cat)
      .filter(n => !q || (n.title + ' ' + n.text).toLowerCase().includes(q))
      .sort((a, b) => b.at - a.at);
    listBox.replaceChildren(...(items.length
      ? items.map(n => h('button', { type: 'button', class: 'like', onclick: () => openNote(n) },
          h('div', { class: 'c' }, n.cat),
          h('div', { class: 'n' }, n.title),
          n.text ? h('div', { class: 'd' }, n.text) : null))
      : [h('div', { class: 'muted' }, likes.length ? 'Nada con ese filtro.' : 'Todavía no hay nada. Qué soso.')]));
    listBox.append(h('div', { class: 'addcard' }, h('button', { type: 'button', 'aria-label': 'Nueva nota', onclick: () => openNote(null) }, '+')));
  };
  search.addEventListener('input', () => { lk.q = search.value; fill(); });

  const chips = h('div', { class: 'chips' }, ['Todo', ...CATS].map(c =>
    h('button', { type: 'button', class: 'chip', 'aria-pressed': lk.cat === c ? 'true' : 'false', onclick: () => { lk.cat = c; renderLikes(); } }, c)));

  main.replaceChildren(search, chips, listBox);
  fill();
}

const dlg = $('#dlg');
let editing = null;
$('#dlg-cat').append(...CATS.map(c => h('option', { value: c }, c)));

function openNote(n) {
  editing = n;
  $('#dlg-title').textContent = n ? 'Editar nota' : 'Nueva nota';
  $('#dlg-cat').value = n ? n.cat : (CATS.includes(lk.cat) ? lk.cat : CATS[0]);
  $('#dlg-name').value = n ? n.title : '';
  $('#dlg-text').value = n ? n.text : '';
  $('#dlg-del').style.display = n ? '' : 'none';
  dlg.showModal();
  $('#dlg-name').focus();
}
$('#dlg-cancel').addEventListener('click', () => dlg.close());
$('#dlg-del').addEventListener('click', () => {
  if (editing) { likes = likes.filter(x => x.id !== editing.id); saveLikes(); }
  dlg.close(); renderLikes();
});
$('#dlg-form').addEventListener('submit', e => {
  e.preventDefault();
  const title = $('#dlg-name').value.trim();
  if (!title) return;
  const data = { cat: $('#dlg-cat').value, title, text: $('#dlg-text').value.trim() };
  if (editing) Object.assign(editing, data);
  else likes.push({ id: uid(), at: Date.now(), ...data });
  saveLikes(); dlg.close(); renderLikes();
});

/* ---------- TIEMPO (AEMET OpenData) ---------- */
const TOWNS = {
  sgo: { name: 'Santiago', id: '15078', lat: 42.8782, lon: -8.5448 },
  pueblo: { name: 'El pueblo', id: '15071', lat: 42.7317, lon: -8.9667 } // Porto do Son
};
const WMO = c => c === 0 ? 'Despejado' : c === 1 ? 'Poco nuboso' : c === 2 ? 'Intervalos nubosos' : c === 3 ? 'Cubierto'
  : (c === 45 || c === 48) ? 'Niebla' : (c >= 51 && c <= 57) ? 'Llovizna' : (c >= 61 && c <= 67) ? 'Lluvia'
  : (c >= 71 && c <= 77) || c === 85 || c === 86 ? 'Nieve' : (c >= 80 && c <= 82) ? 'Chubascos' : c >= 95 ? 'Tormenta' : '—';

async function fetchOpenMeteo(t) {
  const u = `https://api.open-meteo.com/v1/forecast?latitude=${t.lat}&longitude=${t.lon}`
    + '&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max'
    + '&hourly=temperature_2m,precipitation_probability,weather_code&forecast_days=7&timezone=Europe%2FMadrid';
  const r = await http(u, { headers: { accept: 'application/json' } });
  if (r.status !== 200) throw new Error(`Open-Meteo respondió ${r.status}.`);
  const j = JSON.parse(await readText(r));
  if (!j || !j.daily || !j.daily.time || !j.hourly || !j.hourly.time) throw new Error('Open-Meteo devolvió datos que no entiendo.');
  const rd = v => v == null ? null : Math.round(v);
  const dias = j.daily.time.slice(0, 7).map((f, i) => ({
    f, max: rd(j.daily.temperature_2m_max[i]), min: rd(j.daily.temperature_2m_min[i]),
    cielo: WMO(j.daily.weather_code[i]), prob: rd(j.daily.precipitation_probability_max[i])
  }));
  const horas = {};
  j.hourly.time.forEach((tm, i) => {
    const f = tm.slice(0, 10);
    (horas[f] = horas[f] || []).push({ h: tm.slice(11, 13), t: rd(j.hourly.temperature_2m[i]), p: rd(j.hourly.precipitation_probability[i]), c: WMO(j.hourly.weather_code[i]) });
  });
  return { dias, horas };
}
const wx = { town: store.get('town', 'sgo'), data: {}, loading: false, error: '', day: null };
for (const k of Object.keys(TOWNS)) wx.data[k] = store.get('wx_' + k, null);

async function aemetJson(res) {
  let body = null;
  try { body = JSON.parse(await readText(res)); } catch { /* sin JSON */ }
  return body;
}

async function fetchAemet(id, key) {
  const r1 = await http(`https://opendata.aemet.es/opendata/api/prediccion/especifica/municipio/diaria/${id}`,
    { headers: { accept: 'application/json', api_key: key } });
  const j1 = await aemetJson(r1);
  const estado = j1 && j1.estado ? j1.estado : r1.status;
  if (estado === 401 || estado === 403) throw new Error('AEMET no acepta tu clave. Revísala en Ajustes.');
  if (estado === 429) throw new Error('AEMET dice que has pedido demasiado. Espera un minuto.');
  if (estado === 404) throw new Error('AEMET no tiene la predicción de este municipio ahora mismo.');
  if (estado !== 200 || !j1 || !j1.datos) throw new Error((j1 && j1.descripcion) || `AEMET respondió ${estado}.`);
  const r2 = await http(j1.datos);
  const j2 = await aemetJson(r2);
  if (!Array.isArray(j2) || !j2[0] || !j2[0].prediccion) throw new Error('AEMET devolvió datos que no entiendo.');
  return j2[0];
}

const num = v => (v === '' || v == null || isNaN(Number(v))) ? null : Number(v);

function summarize(raw) {
  return {
    nombre: raw.nombre,
    dias: (raw.prediccion.dia || []).slice(0, 7).map(d => {
      const cielos = d.estadoCielo || [];
      const c = cielos.find(x => x.periodo === '00-24' && x.descripcion)
        || cielos.find(x => x.periodo === '12-24' && x.descripcion)
        || cielos.find(x => x.descripcion) || {};
      const probs = (d.probPrecipitacion || []).map(x => num(x.value)).filter(v => v != null);
      return {
        f: String(d.fecha).slice(0, 10),
        max: num(d.temperatura && d.temperatura.maxima),
        min: num(d.temperatura && d.temperatura.minima),
        cielo: c.descripcion || '—',
        prob: probs.length ? Math.max(...probs) : null
      };
    })
  };
}

async function refreshWx(force) {
  const key = (settings().key || '').trim();
  const t = wx.town, cached = wx.data[t];
  if (!force && cached && cached.horas && Date.now() - cached.at < 60 * 60000) return;
  wx.loading = true; wx.error = '';
  if (view === 'wx' && !showSettings) renderWx();
  let aemet = null, aemetErr = '', om = null, omErr = '';
  if (key) {
    try { aemet = summarize(await fetchAemet(TOWNS[t].id, key)); }
    catch (err) {
      aemetErr = err && err.message && !/fetch|abort|network|conectar|connect|timeout|time out/i.test(err.message)
        ? err.message
        : 'AEMET no responde (' + (nativeHttp() ? 'nativo' : 'web') + ': ' + (err && (err.name + ': ' + err.message) || 'desconocido') + ')';
    }
  }
  try { om = await fetchOpenMeteo(TOWNS[t]); }
  catch (err) { omErr = 'Open-Meteo no responde (' + (err && (err.name + ': ' + err.message) || 'desconocido') + ')'; }
  if (aemet || om) {
    wx.data[t] = {
      at: Date.now(),
      dias: (aemet || om).dias,
      src: aemet ? 'AEMET' : 'Open-Meteo',
      horas: om ? om.horas : (cached && cached.horas) || null,
      horasSrc: om ? 'Open-Meteo' : null,
      aviso: aemet ? '' : (key ? aemetErr + '. Uso Open-Meteo.' : 'Sin clave de AEMET: uso Open-Meteo.')
    };
    store.set('wx_' + t, wx.data[t]);
  } else {
    wx.error = [aemetErr, omErr].filter(Boolean).join(' · ') || 'No se pudo cargar el tiempo.';
  }
  wx.loading = false;
  if (view === 'wx' && !showSettings) renderWx();
}

function dayName(f) {
  const d = new Date(f + 'T12:00:00');
  const today = day0(new Date());
  if (sameDay(d, today)) return 'Hoy';
  if (sameDay(d, addDays(today, 1))) return 'Mañana';
  return `${DIAS3[d.getDay()]} ${d.getDate()}`;
}
const dayISO = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const deg = v => v == null ? '–' : `${v}°`;

const SVGNS = 'http://www.w3.org/2000/svg';
function svg(tag, attrs, ...kids) {
  const e = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs || {})) e.setAttribute(k, v);
  e.append(...kids);
  return e;
}
function wxKind(cielo) {
  const t = (cielo || '').toLowerCase();
  if (/despejado|soleado/.test(t)) return 'sol';
  if (/lluv|llovizna|chubasc|tormenta/.test(t)) return 'lluvia';
  if (/nieve/.test(t)) return 'nieve';
  if (/poco nuboso|intervalos|nubes y claros|parcial|variable/.test(t)) return 'parcial';
  if (/nub|cubierto|niebla|bruma/.test(t)) return 'nube';
  return 'sol';
}
const IND_Y = '#FFB64B', IND_K = '#181A12', IND_S = '#D99A42', IND_S2 = '#8C6335', IND_B = '#FFB64B';
function indSun(cx, cy, r, rin, rout, w) {
  let p = '';
  for (let i = 0; i < 8; i++) {
    const an = i * Math.PI / 4, c = Math.cos(an), s = Math.sin(an);
    p += `M${(cx + c * rin).toFixed(1)} ${(cy + s * rin).toFixed(1)}L${(cx + c * rout).toFixed(1)} ${(cy + s * rout).toFixed(1)}`;
  }
  return `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${IND_Y}"/><path d="${p}" stroke="${IND_Y}" stroke-width="${w}" fill="none"/>`;
}
const IND_CLOUD = `<polygon points="5,34 5,26 11,26 11,20 19,20 19,14 31,14 31,20 37,20 37,26 43,26 43,34" fill="${IND_S}"/><rect x="5" y="30" width="38" height="4" fill="${IND_S2}"/>`;
function indFace(cx, cy) {
  return `<rect x="${cx - 10}" y="${cy - 3.5}" width="20" height="7" fill="${IND_K}"/><polygon points="${cx - 8},${cy - 2} ${cx - 2},${cy - 2} ${cx - 2},${cy + 1.5} ${cx - 8},${cy + 0.8}" fill="${IND_Y}"/><polygon points="${cx + 2},${cy - 2} ${cx + 8},${cy - 2} ${cx + 8},${cy + 0.8} ${cx + 2},${cy + 1.5}" fill="${IND_Y}"/>`;
}
function indGlyph(kind, face) {
  const rain = `<path d="M12 38L10 45M24 38L22 45M36 38L34 45" stroke="${IND_B}" stroke-width="3.2" fill="none"/>`;
  const snow = `<g fill="#FFB64B"><rect x="9.5" y="38" width="3.5" height="3.5"/><rect x="22" y="41" width="3.5" height="3.5"/><rect x="34.5" y="38" width="3.5" height="3.5"/></g>`;
  if (kind === 'sol') return indSun(24, 24, 10, 14, 21, 3.4) + (face ? indFace(24, 24) : '');
  if (kind === 'parcial') return indSun(33, 14, 7, 10, 14.5, 2.6) + `<g transform="translate(-1,9) scale(.9)">${IND_CLOUD}</g>` + (face ? indFace(21, 33) : '');
  const c = `<g transform="translate(0,-3)">${IND_CLOUD}</g>` + (face ? indFace(24, 27) : '');
  if (kind === 'lluvia') return c + `<g transform="translate(0,0)">${rain}</g>`;
  if (kind === 'nieve') return c + snow;
  return `<g transform="translate(-7.2,-8.5) scale(1.3)">${IND_CLOUD}${face ? indFace(24, 27) : ''}</g>`;
}
function wxIcon(cielo) {
  const e = svg('svg', { width: 30, height: 30, viewBox: '0 2 48 46', role: 'img', 'aria-label': cielo || 'Tiempo' });
  e.innerHTML = indGlyph(wxKind(cielo), false);
  return e;
}
function cloudFace(cielo) {
  const e = svg('svg', { width: 104, height: 104, viewBox: '0 0 48 48', role: 'img', 'aria-label': cielo || 'Tiempo' });
  e.innerHTML = indGlyph(wxKind(cielo), true);
  return e;
}

function renderWx() {
  setHead('Tiempo', 'Próximos 7 días');
  const seg = h('div', { class: 'seg' }, Object.entries(TOWNS).map(([k, t]) =>
    h('button', { type: 'button', 'aria-pressed': wx.town === k ? 'true' : 'false', onclick: () => { wx.town = k; store.set('town', k); wx.error = ''; renderWx(); refreshWx(false); } }, t.name)));
  const nodes = [seg];

  if (wx.loading) nodes.push(h('div', { class: 'muted small' }, 'Actualizando…'));
  const data = wx.data[wx.town];
  if (wx.error) nodes.push(h('div', { class: 'note err' }, wx.error + (data ? ' Te enseño lo último que tengo.' : '')));
  if (data && data.aviso) nodes.push(h('div', { class: 'note' }, data.aviso));

  if (data && data.dias.length) {
    const hoy = data.dias[0];
    const mins = data.dias.map(d => d.min).filter(v => v != null), maxs = data.dias.map(d => d.max).filter(v => v != null);
    const lo = Math.min(...mins), hi = Math.max(...maxs), span = Math.max(1, hi - lo);
    nodes.push(h('div', { class: 'now' },
      cloudFace(hoy.cielo),
      h('div', { class: 'r' },
        h('div', { class: 'big' }, deg(hoy.max)),
        h('div', { class: 's' }, hoy.cielo + (hoy.prob != null ? ` · lluvia ${hoy.prob}%` : '')),
        h('div', { class: 'm' }, `mín ${deg(hoy.min)} · máx ${deg(hoy.max)} · ${TOWNS[wx.town].name}`))));
    const selDay = data.dias.some(d => d.f === wx.day) ? wx.day : null;
    const wl = h('div', { class: 'wlist' });
    data.dias.forEach((d, i) => {
      const l = d.min == null ? 0 : ((d.min - lo) / span) * 100;
      const w = d.min == null || d.max == null ? 30 : Math.max(12, ((d.max - d.min) / span) * 100);
      const fill = h('div', { class: 'fill' });
      fill.style.left = Math.min(l, 100 - w) + '%'; fill.style.width = w + '%';
      wl.append(h('button', { type: 'button', class: 'wrow' + (i === 0 ? ' today' : '') + (d.f === selDay ? ' sel' : ''), 'aria-pressed': d.f === selDay ? 'true' : 'false', 'aria-label': 'Ver horas del ' + dayName(d.f), onclick: () => { wx.day = wx.day === d.f ? null : d.f; renderWx(); } },
        h('div', { class: 'd' }, i === 0 ? 'Hoy' : DIAS3[new Date(d.f + 'T12:00:00').getDay()]),
        wxIcon(d.cielo),
        h('div', { class: 'track', title: d.cielo }, fill),
        h('div', { class: 't' }, `${deg(d.min)} / ${deg(d.max)}`)));
    });
    const hourCard = x => h('div', { class: 'hr', role: 'listitem' },
      h('div', { class: 'dn' }, x.dn || ''), h('div', { class: 'k' }, x.h + 'h'), wxIcon(x.c), h('b', {}, deg(x.t)), h('div', { class: 'p' }, x.p != null ? x.p + '%' : ''));
    const withDn = list => list.map((x, i) => ({ ...x, dn: (i === 0 || x.h === '00') ? DIAS3[new Date(x.f + 'T12:00:00').getDay()].toUpperCase() : '' }));
    if (!data.horas) nodes.push(wl);
    if (data.horas) {
      const flat = data.dias.flatMap(d => (data.horas[d.f] || []).map(x => ({ ...x, f: d.f })));
      const nowH = new Date(), hoyF = dayISO(nowH);
      const i0 = flat.findIndex(x => x.f === hoyF && Number(x.h) >= nowH.getHours());
      const next24 = i0 >= 0 ? flat.slice(i0, i0 + 24) : [];
      if (next24.length) {
        nodes.push(h('div', { class: 'divider' }, h('b', {}, 'Próximas 24 h'), h('i', {})));
        nodes.push(h('div', { class: 'hours', role: 'list', 'aria-label': 'Próximas 24 horas' }, withDn(next24).map(hourCard)));
      }
      nodes.push(wl);
      const hrs = selDay && data.horas[selDay] ? data.horas[selDay].map(x => ({ ...x, f: selDay })) : null;
      if (hrs && hrs.length) {
        nodes.push(h('div', { class: 'divider' }, h('b', {}, `Horas · ${dayName(selDay)}`), h('i', {})));
        nodes.push(h('div', { class: 'hours', role: 'list' }, withDn(hrs).map(hourCard)));
      }
    }
    nodes.push(h('div', { class: 'src' }, `Días: ${data.src || 'AEMET'}${data.horasSrc ? ' · Horas: ' + data.horasSrc : ''} · actualizado ${ago(data.at)}`));
    if (data.src === 'Open-Meteo' || data.horasSrc) nodes.push(h('div', { class: 'src' }, 'Datos de ', h('a', { href: 'https://open-meteo.com/', target: '_blank', rel: 'noopener' }, 'Open-Meteo.com'), ' (CC BY 4.0)'));
  } else if (!wx.loading && !wx.error) {
    nodes.push(h('div', { class: 'muted' }, 'Cargando el tiempo…'));
  }
  nodes.push(h('button', { type: 'button', class: 'btn', disabled: wx.loading, onclick: () => refreshWx(true) }, 'Actualizar'));
  main.replaceChildren(...nodes);
}

/* ---------- AJUSTES ---------- */
/* ---------- copia de seguridad ---------- */
const BACKUP_KEYS = ['super', 'likes', 'settings'];

function makeBackup() {
  const data = {};
  for (const k of BACKUP_KEYS) data[k] = store.get(k, null);
  return JSON.stringify({ app: 'TUS MIERDAS', v: 1, fecha: new Date().toISOString(), data });
}

function restoreBackup(text) {
  let o;
  try { o = JSON.parse(text.trim()); } catch { throw new Error('Eso no parece una copia de seguridad: el texto está incompleto o cambiado.'); }
  if (!o || o.app !== 'TUS MIERDAS' || !o.data || typeof o.data !== 'object') throw new Error('Esa copia no es de TUS MIERDAS.');
  let n = 0;
  for (const k of BACKUP_KEYS) {
    if (o.data[k] != null) { store.set(k, o.data[k]); n++; }
  }
  if (!n) throw new Error('La copia está vacía.');
  return n;
}

function backupBlock() {
  const out = h('textarea', { class: 'field', id: 'bk-out', readonly: true, rows: '3', style: 'display:none', 'aria-label': 'Copia de seguridad' });
  const inp = h('textarea', { class: 'field', id: 'bk-in', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', placeholder: 'Pega aquí una copia de seguridad para restaurarla' });
  const msg = h('div', { class: 'muted small', role: 'status' });
  const copy = async () => {
    const text = makeBackup();
    out.value = text; out.style.display = 'block'; out.focus(); out.select();
    try {
      await navigator.clipboard.writeText(text);
      msg.textContent = 'Copia hecha y copiada al portapapeles. Pégala en una nota o en un mensaje a ti mismo.';
    } catch {
      msg.textContent = 'No pude copiarla sola. El texto está seleccionado: cópialo a mano.';
    }
  };
  const restore = () => {
    try {
      const n = restoreBackup(inp.value);
      inp.value = '';
      msg.textContent = 'Restaurado (' + n + ' apartados). Recargando…';
      setTimeout(() => location.reload(), 600);
    } catch (err) { msg.textContent = err.message; }
  };
  return h('div', { class: 'form', style: 'margin-top:22px' },
    h('label', { for: 'bk-in' }, 'Copia de seguridad'),
    h('div', { class: 'muted small' }, 'Incluye súper, «me gustan», la dirección del calendario y la clave de AEMET. Guárdala en un sitio privado.'),
    h('button', { type: 'button', class: 'btn', onclick: copy, style: 'margin-top:8px' }, 'Copiar mi copia de seguridad'),
    out,
    inp,
    h('button', { type: 'button', class: 'btn', onclick: restore, style: 'margin-top:8px' }, 'Restaurar desde el texto pegado'),
    msg);
}


let sheetsSync;
function syncBlock() {
  const endpoint=h('input',{type:'url',class:'field',placeholder:'https://script.google.com/macros/s/…/exec',autocomplete:'off',spellcheck:'false'});
  const token=h('input',{type:'password',class:'field',placeholder:'Código privado',autocomplete:'off'});
  const msg=h('div',{class:'muted small',id:'s-sync-status',role:'status'},sheetsSync.status());
  const connect=async()=>{try{msg.textContent='Comprobando…'; await sheetsSync.connect(endpoint.value,token.value); token.value=''; endpoint.value='';renderSettings();}catch(e){msg.textContent=e.message;}};
  return h('div',{class:'form',style:'margin-top:22px'},
    h('label',{},'Sincronización privada: Súper y Gustos'),
    h('div',{class:'muted small'},'El calendario y AEMET nunca se envían. Sin conexión, las listas se mantienen en el móvil.'),
    endpoint,token,
    h('button',{type:'button',class:'btn',onclick:connect},'Vincular'),
    h('button',{type:'button',class:'btn',onclick:()=>sheetsSync.sync(),disabled:!sheetsSync.isConnected()},'Sincronizar ahora'),
    h('button',{type:'button',class:'btn',onclick:()=>{sheetsSync.disconnect();renderSettings();},disabled:!sheetsSync.isConnected()},'Desvincular (conservar listas)'),
    msg);
}

function renderSettings() {
  setHead('Ajustes', 'Calendario y AEMET');
  const s = settings();
  const ics = h('input', { type: 'url', class: 'field', id: 's-ics', value: s.ics || '', placeholder: 'https://calendar.google.com/calendar/ical/…/basic.ics', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false' });
  const key = h('textarea', { class: 'field', id: 's-key', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', placeholder: 'Pega aquí tu API key de AEMET' });
  key.value = s.key || '';
  const msg = h('div', { class: 'muted small', role: 'status' });
  const save = () => {
    const icsV = ics.value.trim(), keyV = key.value.replace(/\s+/g, '');
    if (icsV && !/^(https?|webcal):\/\//i.test(icsV)) { msg.textContent = 'La dirección del calendario tiene que empezar por https://'; return; }
    if (icsV !== (s.ics || '').trim()) {
      Object.assign(cal, { events: null, source: null, from: 0, until: 0, at: 0 });
      store.set('calcache', null);
    }
    store.set('settings', { ics: icsV, key: keyV });
    cal.error = ''; wx.error = '';
    msg.textContent = 'Guardado.';
    refreshCal(); refreshWx(true);
  };
  main.replaceChildren(
    h('div', { class: 'form' },
      h('label', { for: 's-ics' }, 'Dirección secreta iCal de Google Calendar'),
      ics,
      h('ol', { class: 'steps' },
        h('li', {}, 'Abre Google Calendar en el navegador del ordenador.'),
        h('li', {}, 'Ajustes → tu calendario → «Integrar el calendario».'),
        h('li', {}, 'Copia la «Dirección secreta en formato iCal» y pégala aquí.')),
      h('label', { for: 's-key' }, 'Clave de AEMET OpenData'),
      key,
      h('div', { class: 'muted small', style: 'margin-top:6px' }, 'Se pide gratis en opendata.aemet.es (te llega por email).')),
    h('button', { type: 'button', class: 'btn primary', onclick: save }, 'Guardar'),
    msg,
    backupBlock(),
    syncBlock(),
    h('div', { class: 'note' }, 'El calendario y AEMET se guardan solo en este móvil. La dirección iCal da acceso de lectura a tu agenda: no la compartas.'));
}

/* ---------- arranque ---------- */
sheetsSync=createSheetsSync({
  snapshot:()=>({super:superItems,likes,categories:CATS}),
  canApply:()=>!dlg.open && !(!showSettings && ['INPUT','TEXTAREA','SELECT'].includes(document.activeElement?.tagName)),
  apply:state=>{
    // Keep an independent pre-sync copy of only these two lists. Write both before changing the UI.
    const previous={super:superItems,likes};
    localStorage.setItem('tm_sync_recovery_v1',JSON.stringify(previous));
    try {
      localStorage.setItem('tm_super',JSON.stringify(state.super));
      localStorage.setItem('tm_likes',JSON.stringify(state.likes));
    } catch(e) {
      try {localStorage.setItem('tm_super',JSON.stringify(previous.super));localStorage.setItem('tm_likes',JSON.stringify(previous.likes));}catch{}
      throw e;
    }
    superItems=state.super;likes=state.likes;
    if(!showSettings && (view==='super'||view==='likes')) render();
  },
  onStatus:text=>{const el=$('#s-sync-status');if(el) el.textContent=text;}
});
render();

/* ---------- copia local para uso sin internet ---------- */
if ('serviceWorker' in navigator && location.protocol === 'https:' && location.hostname !== 'localhost') {
  navigator.serviceWorker.register('sw.js').catch(() => { /* sin SW: la app funciona igual con red */ });
}

/* ---------- portada: solo al abrir la app desde cero ---------- */
(function cover() {
  const cv = document.getElementById('cover'), app = document.getElementById('app');
  if (!cv) return;
  if (document.documentElement.classList.contains('no-cover')) { cv.remove(); return; }
  app.setAttribute('inert', '');
  const go = document.getElementById('cover-go');
  go.focus();
  go.addEventListener('click', () => {
    try { sessionStorage.setItem('tm_in', '1'); } catch { /* sin sessionStorage: saldrá de nuevo al recargar */ }
    app.removeAttribute('inert');
    cv.classList.add('out');
    setTimeout(() => cv.remove(), 300);
  });
})();

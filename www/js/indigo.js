// Índigo actúa sobre los controles que ya presenta la aplicación.
// Los datos, las peticiones y la sincronización siguen en los módulos originales.
const one = (selector, root = document) => root.querySelector(selector);
const many = (selector, root = document) => [...root.querySelectorAll(selector)];
const main = one('#main'), action = one('#action'), subtitle = one('#sub');
const scroller = one('#scroller');
function el(tag, cls, ...children) {
  const node = document.createElement(tag);
  node.className = cls;
  node.append(...children);
  return node;
}
function glyph(id, cls = '', label = '') {
  const ns = 'http://www.w3.org/2000/svg';
  const image = document.createElementNS(ns, 'svg');
  const use = document.createElementNS(ns, 'use');
  use.setAttribute('href', '#' + id);
  image.append(use);
  image.setAttribute('class', cls);
  image.setAttribute('focusable', 'false');
  if (label) {
    image.setAttribute('role', 'img');
    image.setAttribute('aria-label', label);
  } else image.setAttribute('aria-hidden', 'true');
  return image;
}
function iconButton(b, name, cls, label) {
  b.className = cls;
  b.setAttribute('aria-label', label);
  b.title = label;
  b.replaceChildren(glyph(name));
  return b;
}
function moveRefresh() {
  const b = one('button.btn', main);
  if (b) action.append(iconButton(b, 'reload', 'icon-btn refresh' + (b.disabled ? ' spin' : ''), b.disabled ? 'Actualizando…' : 'Actualizar'));
}
function activity(title) {
  if (/piscina|nataci[oó]n|\bnadar\b|aquagym/i.test(title)) return 'pool';
  if (/desayun|comida|cenar|\bcena\b|almuerz|merienda/i.test(title)) return 'meal';
  if (/reuni[oó]n|trabajo|oficina|entrevista/i.test(title)) return 'work';
  if (/pel[ií]|cine/i.test(title)) return 'film';
  if (/concierto|ensayo|m[uú]sica/i.test(title)) return 'music';
  return 'calendar';
}
function featured(row, first) {
  const title = one('.t', row).textContent;
  const time = one('time', row).textContent;
  const symbol = activity(title);
  const now = new Date();
  const [hours, minutes] = time.split(':').map(Number);
  const started = hours * 60 + minutes <= now.getHours() * 60 + now.getMinutes();
  return el('article', 'highlight',
    el('div', 'caption', first ? 'Primera cita' : started ? 'En curso' : 'Siguiente cita'),
    el('time', 'bigtime', time),
    el('div', 'event' + (title.length > 12 ? ' long' : ''), title),
    glyph(symbol, 'illustration ' + symbol));
}
function calendar(date) {
  const now = new Date();
  const label = date.charAt(0).toUpperCase() + date.slice(1);
  const short = label.replace(' de ' + now.getFullYear(), '').replace(/^(\S+) /, '$1, ');
  const bar = one('.weekbar', main);
  const monthly = !!one('.month-grid', main);
  action.append(one('.cal-modes', main));
  moveRefresh();
  const [prev, range, next, today] = bar.children;
  const period = monthly ? 'Mes' : 'Semana';
  if (monthly) {
    today.className = 'back-today';
  } else {
    today.className = 'date-text';
    today.textContent = short;
    today.setAttribute('aria-label', label + '. Volver a hoy');
  }
  today.title = 'Volver a hoy';
  const dateBar = el('div', 'date-bar', today, iconButton(prev, 'left', 'icon-btn', period + ' anterior'),
    iconButton(next, 'right', 'icon-btn', period + ' siguiente'));
  if (monthly) dateBar.prepend(range);
  subtitle.append(dateBar);
  bar.remove();
  const setup = one('.cal-setup', main);
  if (setup) {
    const connect = el('button', 'connect-cal',
      el('span', '', el('small', '', 'Google Calendar'), 'Conectar calendario'), glyph('calendar'));
    connect.type = 'button';
    connect.addEventListener('click', () => {
      one('#gear').click();
      requestAnimationFrame(() => {
        const section = one('#cfg-calendar');
        if (section) section.open = true;
      });
    });
    setup.append(connect, el('p', 'muted', 'Añade la dirección iCal en Ajustes para ver aquí tus citas.'));
    return;
  }
  const divider = one('.divider', main);
  if (!divider) return;
  const rows = many('.ev', main);
  const current = one('.ev.next', main);
  const selected = one('.day[aria-pressed="true"], .month-day[aria-pressed="true"]', main);
  const [dd,,month,,year] = date.split(' ').slice(1);
  const selectedDate = new Date(Number(year), ['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'].indexOf(month), Number(dd));
  const isFuture = selectedDate > now;
  const nextRow = current || (isFuture && rows.find(row => one('time', row).textContent.includes(':')));
  const heading = el('h2', 'agenda-title', monthly ? short : selected?.classList.contains('today') ? 'Agenda' : divider.textContent);
  if (monthly) {
    heading.classList.add('month-heading');
    heading.setAttribute('aria-live', 'polite');
    if (rows.length) heading.append(el('span', '', rows.length === 1 ? '1 cita' : rows.length + ' citas'));
  }
  const list = el('div', 'agenda');
  if (!monthly && nextRow) divider.before(featured(nextRow, !current));
  divider.replaceWith(heading, list);
  for (const row of rows) {
    const meta = one('.m', row);
    one('.tag', row)?.remove();
    if (meta) list.append(el('details', 'appointment', el('summary', '', row), meta));
    else list.append(row);
  }
  const timestamp = many('.muted', main).find(n => n.textContent.startsWith('Calendario actualizado'));
  if (timestamp) timestamp.className = 'src';
}
function shopping(count) {
  action.append(el('output', 'counter', count.replace(' cogidas', '')));
  const field = one('.addrow input', main);
  field.classList.add('field');
  field.placeholder = 'Añadir producto';
  iconButton(one('.addrow button', main), 'plus', 'add', 'Añadir');
  for (const box of many('.done .box', main)) box.replaceChildren(glyph('check'));
  for (const x of many('.item .x', main)) x.replaceChildren(glyph('cross'));
  one('.right', main)?.classList.add('clear');
}
const categories = new Map([['Pelis', 'film'], ['Libros','book'], ['Sitios','pin'], ['Música','music']]);

// Dos columnas. Ajustar el texto al espacio que deja el título de cada pósit.
const noteSize = new ResizeObserver(entries => {
  for (const {target, contentRect} of entries) {
    const lines = Math.floor(contentRect.height / parseFloat(getComputedStyle(target).lineHeight));
    target.firstChild.style.webkitLineClamp = Math.max(1, lines);
  }
});
function rowStep(board) {
  return (board.clientHeight + parseFloat(getComputedStyle(board).rowGap)) / 2;
}
function updateRange(board) {
  const count = Number(board.dataset.count);
  if (count <= 4) return;
  const range = one('.note-range', action);
  if (!range) return;
  const first = 1 + 2 * Math.round(board.scrollTop / rowStep(board));
  const end = first + 3 >= count;
  const label = first + '–' + Math.min(first + 3, count) + ' de ' + count;
  if (range.firstChild.textContent !== label) {
    range.firstChild.textContent = label;
    range.classList.toggle('back', end);
    range.setAttribute('aria-label', label + (end ? '. Volver al principio' : '. Ver más notas'));
  }
}
function noteRows() {
  const board = one('.notes', main);
  const add = one('.addcard button', board);
  if (!add) return;
  action.replaceChildren(iconButton(add, 'plus', 'add', 'Nueva nota'));
  const cards = many('.like', board);
  board.dataset.count = cards.length;
  board.classList.toggle('more', cards.length > 4);
  noteSize.disconnect();
  for (const card of cards) {
    const category = one('.c', card);
    const icon = categories.get(category.textContent) || 'bookmark';
    card.dataset.kind = icon;
    category.prepend(glyph(icon));
    const text = one('.d', card);
    if (text) {
      const excerpt = el('span', 'excerpt', el('span', '', text.textContent));
      text.replaceWith(excerpt);
      noteSize.observe(excerpt);
    }
  }
  board.scrollTo({top: 0, behavior: 'instant'});
  if (cards.length > 4) {
    const range = el('button', 'note-range', el('span', ''), glyph('arrow'));
    range.type = 'button';
    range.onclick = () => {
      board.scrollTo({top: range.classList.contains('back') ? 0 : board.scrollTop + 2 * rowStep(board)});
    };
    action.prepend(range);
  }
  updateRange(board);
}
const notesObserver = new MutationObserver(noteRows);
function notes() {
  const field = one('input', main);
  field.className = '';
  field.placeholder = 'Buscar notas';
  field.setAttribute('aria-label', 'Buscar notas');
  const search = el('label', 'field search', glyph('search'));
  field.before(search);
  search.append(field);
  const filters = one('.chips', main);
  filters.classList.add('tabs');
  one('.chip', filters).textContent = 'Todas';
  const active = one('[aria-pressed="true"]', filters);
  if (active) filters.scrollLeft = Math.max(0, active.offsetLeft - filters.offsetLeft - filters.clientWidth / 2 + active.offsetWidth / 2);
  noteRows();
  const board = one('.notes', main);
  board.addEventListener('scroll', () => updateRange(board));
  notesObserver.observe(board, { childList: true });
}


function sky(text) {
  const match = [
    [/tormenta/i, 'storm'], [/nieve|nevad/i, 'snow'], [/lluv|llovizna|chubasc/i, 'rain'],
    [/niebla|bruma/i, 'fog'], [/despejado|soleado/i, 'sun'],
    [/poco nuboso|intervalos|nubes y claros|parcial|variable/i, 'mixed'], [/nub|cubierto/i, 'cloud']
  ].find(([re]) => re.test(text));
  return glyph('sky-' + (match?.[1] || 'unknown'), 'sky', text || 'Sin información del cielo');
}
function weather() {
  moveRefresh();
  one('.seg', main).classList.add('tabs');
  const panel = one('.now', main);
  if (!panel) return;
  const max = one('.big', panel).textContent;
  const description = one('.s', panel).textContent;
  const [daily, rain] = description.split(' · ');
  const min = one('.m', panel).textContent.split(' · ')[0].replace(/^mín /,'');
  const first = one('.hours .hr', main);
  const hour = first && parseInt(one('.k', first).textContent, 10);
  const temperature = first && one('b', first).textContent;
  const hourly = hour === new Date().getHours() && temperature?.includes('°');
  const skyText = hourly ? one('svg', first).getAttribute('aria-label') : daily;
  const when = hourly ? 'Previsión de las ' + String(hour).padStart(2, '0') + ':00' : 'Máxima del día';
  panel.replaceWith(el('div', 'weather',
    el('div', 'conditions', el('div', 'degrees', hourly ? temperature : max),
      el('p', 'temp-label', when), el('p', 'sky-name', skyText),
      el('p', 'extremes', el('span', '', max + ' / ' + min), rain ? ' · ' + rain : '')),
    sky(skyText)));
  for (const original of many('.hr svg, .wrow svg', main)) original.replaceWith(sky(original.getAttribute('aria-label')));
  for (const list of many('.hours', main)) {
    list.tabIndex = 0;
    for (const card of many('.hr', list)) {
      const hourText = one('.k', card).textContent.replace('h', ':00');
      const day = one('.dn', card).textContent;
      const value = one('b', card).textContent;
      const prob = one('.p', card).textContent;
      card.replaceChildren(el('time', '', hourText), one('svg', card), el('strong', '', value), el('span', 'prob', prob));
      if (day) card.setAttribute('aria-label', day + ' ' + hourText + ', ' + value + ' ' + prob);
    }
  }
  const days = one('.wlist', main);
  const rows = many('.wrow', days);
  days.before(el('h2', 'days-heading', rows.length + (rows.length === 1 ? ' día' : ' días')));
  for (const row of rows) {
    one('.track', row).remove();
    const [low, high] = one('.t', row).textContent.split(' / ');
    one('.t', row).replaceWith(el('span', 'range', high, el('span', '', ' / ' + low)));
    const desc = one('.sky', row).getAttribute('aria-label');
    row.setAttribute('aria-label', row.getAttribute('aria-label') + '. ' + desc + '. Máxima ' + high + ', mínima ' + low);
  }
  for (const divider of many('.divider', main)) {
    if (divider.textContent.startsWith('Próximas')) divider.remove();
    else {
      const selected = one('.wrow.sel', main);
      const hours = divider.nextElementSibling;
      if (selected && hours) {
        hours.setAttribute('aria-label', divider.textContent);
        selected.after(hours);
        divider.remove();
      }
    }
  }
  for (const warning of many('.note', main)) {
    if (warning.classList.contains('err')) continue;
    const details = el('details', 'warning', el('summary', '', 'Información de la previsión'), el('p', 'small', warning.textContent));
    warning.remove();
    main.append(details);
  }
}
function setting(id, iconId, title, caption, ...fields) {
  const details = el('details', 'setting',
    el('summary', 'row', glyph(iconId), el('span', '', el('b', '', title), el('small', '', caption)), glyph('arrow')),
    el('div', 'panel', ...fields));
  details.id = 'cfg-' + id;
  return details;
}
let settingsOpen = '';
function settings() {
  const [form, save, status, backup, sync, privacy] = main.children;
  const [icalLabel, ical, steps, keyLabel, key, keyInfo] = form.children;
  const shared = el('div', 'save', save, status);
  const sections = [
    setting('calendar', 'calendar', 'Calendario', 'Dirección iCal', icalLabel, ical, steps, privacy),
    setting('weather', 'cloud', 'Tiempo', 'Clave de AEMET', keyLabel, key, keyInfo),
    setting('backup', 'layers', 'Copia de seguridad', 'Copiar o restaurar', backup),
    setting('sync', 'sync', 'Sincronización', 'Súper y Gustos', sync)
  ];
  backup.style.marginTop = sync.style.marginTop = '0';
  for (const section of sections) {
    section.addEventListener('toggle', () => {
      if (!section.open) {
        if (settingsOpen === section.id) settingsOpen = '';
        return;
      }
      settingsOpen = section.id;
      for (const other of sections) if (other !== section) other.open = false;
      if (section === sections[0] || section === sections[1]) {
        status.textContent = '';
        one('.panel', section).append(shared);
      }
    });
    if (settingsOpen === section.id) section.open = true;
  }
  main.replaceChildren(...sections, el('p', 'src edition', 'Índigo · Edición web 14'));
}

// Cada vista nativa sustituye el título al terminar su ciclo de renderizado.
// Observar solo esos cambios evita volver a modificar las filas ya preparadas.
let previous = '', timer;
function present() {
  notesObserver.disconnect();
  noteSize.disconnect();
  const view = document.body.dataset.view;
  if (previous !== view) {
    scroller.scrollTop = 0;
    one('#notice').textContent = '';
    settingsOpen = '';
  }
  previous = view;
  one('#title').classList.toggle('agenda-view', view === 'cal' && one('#title').textContent === 'Agenda');
  const info = subtitle.textContent;
  action.replaceChildren();
  subtitle.replaceChildren();
  if (view === 'cal') calendar(info);
  if (view === 'super') shopping(info);
  if (view === 'likes') notes();
  if (view === 'wx') weather();
  if (view === 'settings') settings();
}
one('#brand').addEventListener('click', () => {
  clearTimeout(timer);
  one('#notice').textContent = one('#bubble').textContent;
  timer = setTimeout(() => { one('#notice').textContent = ''; }, 2500);
});
new MutationObserver(present).observe(one('#title'), { childList: true });
if (main.children.length) present();

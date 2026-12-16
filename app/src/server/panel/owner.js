const el = (id) => document.getElementById(id),
  config = el('config'),
  fields = config.elements;
const names = { economy: 'Economy', auto: 'Auto', creative: 'Creative' };
let token = '',
  active;
async function api(path, data) {
  const response = await fetch('/api/owner/' + path, {
    method: data ? 'POST' : 'GET',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  const r = await response.json();
  if (!response.ok) throw Error(r.message || 'Проверь ключ и параметры');
  return r;
}
async function run(fn) {
  el('error').textContent = '';
  try {
    await fn();
  } catch (e) {
    el('error').textContent = e.message;
    el('error').scrollIntoView();
  }
}
let lastMetrics;
el('tariff').oninput = () => {
  if (lastMetrics) metrics(lastMetrics);
};
function metrics({ recent, library }) {
  lastMetrics = { recent, library };
  el('registry').textContent =
    'В библиотеке · ' +
    library.v5 +
    ' рецептов v5 и ' +
    library.v6 +
    ' сочетаний v6, карт 3D · ' +
    library.layouts;
  const table = document.createElement('table');
  // Создание игр — в сводке; правки, копии и повторы — только в журнале путей ниже.
  const all = recent;
  recent = recent.filter((r) => !r.entry || CREATE.includes(r.entry));
  const automatic = recent.filter((r) => r.mode === 'auto');
  const fast = automatic.filter((r) => r.path === 'economy').length;
  el('balance').textContent = automatic.length
    ? 'Auto выбрал Economy для ' +
      fast +
      ' из ' +
      automatic.length +
      ' запросов, Creative для ' +
      (automatic.length - fast) +
      '.'
    : 'Пока нет запросов в режиме Auto.';
  function row(values, tag = 'td') {
    const tr = document.createElement('tr');
    for (const v of values) {
      const c = document.createElement(tag);
      c.textContent = v;
      tr.append(c);
    }
    table.append(tr);
  }
  row(
    [
      'Режим',
      'Запросов',
      'Создано',
      'К модели',
      'Токены',
      '₽ / игра',
      'Блокировки',
      'Карт проверено',
      'Повторов правил',
      'p95, мс',
    ],
    'th'
  );
  for (const mode in names) {
    const rs = recent.filter((x) => x.mode === mode).sort((a, b) => a.ms - b.ms);
    const sum = (k) => rs.reduce((s, x) => s + Number(x[k]), 0);
    const tariff = el('tariff').valueAsNumber;
    const price =
      Number.isFinite(tariff) && tariff >= 0 && sum('reported') === sum('requests') && sum('ok')
        ? ((sum('tokens') * tariff) / 1000 / sum('ok')).toFixed(4)
        : '—';
    row([
      names[mode],
      rs.length,
      sum('ok'),
      sum('requests'),
      sum('tokens') + (sum('reported') < sum('requests') ? ' +?' : ''),
      price,
      sum('blocked'),
      sum('checked'),
      sum('reuse'),
      rs[Math.ceil(rs.length * 0.95) - 1]?.ms ?? '—',
    ]);
  }
  el('summary').replaceChildren(table, paths(all));
}
const CREATE = ['generate', 'compose', 'world3d', 'spaces'];
const ENTRY_NAMES = {
  generate: 'Создание (v1–v6)', compose: 'Механики v6.1', world3d: '3D-мир', spaces: 'Пространство',
  'compose-edit': 'Правка механик', 'v6-edit': 'Правка v6', 'world3d-edit': 'Правка 3D', 'spaces-edit': 'Правка пространства',
  studio: 'Студия v5', 'draft-edit': 'Правка v1–v5', remix: 'Копия', replay: 'Повтор',
};
// Запрошенный и фактический путь по каждому входу (TIM-STUDIO-200 §3.7). Фраз ребёнка здесь нет.
function paths(rows) {
  const t = document.createElement('table');
  const add = (values, tag = 'td') => {
    const tr = document.createElement('tr');
    for (const v of values) {
      const c = document.createElement(tag);
      c.textContent = v;
      tr.append(c);
    }
    t.append(tr);
  };
  add(['Вход', 'Запрошено', 'Фактически', 'Причина', 'К модели', 'Шаблон', 'Итог', 'мс'], 'th');
  for (const r of rows.slice(-20).reverse()) {
    add([
      ENTRY_NAMES[r.entry] ?? 'Создание',
      names[r.mode] ?? r.mode,
      (names[r.path] ?? (r.path === 'fallback' ? 'Резерв' : r.path)) + (r.mock ? ' · мок' : ''),
      r.reason ?? '—',
      r.calls + (r.rejected ? ' · брак ' + r.rejected : ''),
      r.template ?? '—',
      r.ok ? 'да' : 'нет',
      r.ms,
    ]);
  }
  return t;
}
function load(data) {
  const { settings: s, providers, images } = data;
  active = s;
  fields.provider.replaceChildren(
    new Option('По настройкам сервера', 'configured'),
    new Option('Локально', 'local')
  );
  for (const v of providers) if (v !== 'local') fields.provider.append(new Option(v, v));
  if (!Array.from(fields.provider.options).some((o) => o.value === s.provider))
    fields.provider.append(new Option(s.provider + ' · недоступен', s.provider));
  for (const [k, v] of Object.entries(s)) {
    if (typeof v === 'boolean') fields[k].checked = v;
    else fields[k].value = v;
  }
  fields.images.disabled = !images;
  fields.reserve.disabled = providers.length < 2;
  el('services').textContent =
    'Подключено · ' + providers.join(', ') + (images ? ' + иллюстрации' : ' · дорисовка отключена');
  el('current').textContent = 'Активен ' + names[s.mode];
  el('saveState').textContent = 'Изменения действуют для новых игр.';
  metrics(data);
}
function svgMap(r) {
  const element = (tag, props) => {
    const n = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [key, v] of Object.entries(props)) n.setAttribute(key, String(v));
    return n;
  };
  const svg = element('svg', { viewBox: '0 0 260 160', 'aria-hidden': true });
  const coord = (k, size) => {
    const vals = r.nodes.map((n) => n[k]),
      min = Math.min(...vals),
      max = Math.max(...vals);
    return (n) => (min === max ? size / 2 : 12 + ((size - 24) * (n[k] - min)) / (max - min));
  };
  const x = coord('x', 260),
    y = coord('z', 160),
    pts = new Map(r.nodes.map((n) => [n.id, n]));
  for (const l of r.links) {
    const a = pts.get(l.a),
      b = pts.get(l.b),
      hot = r.used.includes([l.a, l.b].sort().join('|'));
    svg.append(
      element('line', {
        x1: x(a),
        x2: x(b),
        y1: y(a),
        y2: y(b),
        stroke: hot ? '#ffda50' : '#7895bf',
        'stroke-width': hot ? 3 : 1.5,
      })
    );
  }
  for (const n of r.nodes)
    svg.append(element('circle', { cx: x(n), cy: y(n), r: 4, fill: '#aceadd', stroke: '#18274e' }));
  return svg;
}
async function preview() {
  const box = el('maps');
  box.replaceChildren();
  const result = await api('compare', {
    text: el('phrase').value,
    seed: Number(el('seed').value),
    candidates: Number(fields.candidates.value),
  });
  if (!result.results) {
    box.textContent = result.intent.said || result.intent.question || 'Уточни тему мира';
    return;
  }
  for (const r of result.results) {
    if (r.missing) {
      const empty = document.createElement('figure');
      empty.textContent = names[r.route.mode] + ' · Подходящей карты нет. Проверь число целей или запас.';
      box.append(empty);
      continue;
    }
    const fig = document.createElement('figure'),
      title = document.createElement('b'),
      caption = document.createElement('figcaption');
    title.textContent = names[r.route.mode] + ' · ' + r.length + ' м';
    caption.textContent =
      (r.detail ? r.detail + '. ' : '') +
      'Карта №' +
      r.seed +
      ' · Проверено ' +
      r.checked +
      '. ' +
      (r.route.mode === 'auto'
        ? r.route.reason + ' → ' + names[r.route.path]
        : r.checked === 1
          ? 'Первый вариант'
          : r.criterion);
    fig.append(title, svgMap(r), caption);
    const a = document.createElement('a');
    a.target = '_blank';
    a.rel = 'noopener';
    a.href =
      '/lab?world=journey&preview=' +
      result.theme +
      '&seed=' +
      r.seed +
      '&' +
      new URLSearchParams(r.variation);
    a.textContent = 'Пройти карту →';
    fig.append(a);
    box.append(fig);
  }
}
el('login').onsubmit = (e) => {
  e.preventDefault();
  run(async () => {
    token = el('secret').value.trim();
    el('secret').value = '';
    load(await api('settings'));
    el('login').hidden = true;
    el('panel').hidden = el('logout').hidden = false;
    await preview();
  });
};
el('logout').onclick = () => location.reload();
el('refresh').onclick = () => run(async () => metrics(await api('settings')));
el('preview').onsubmit = (e) => {
  e.preventDefault();
  run(preview);
};
config.oninput = () => (el('saveState').textContent = 'Есть неприменённые изменения');
config.onsubmit = (e) => {
  e.preventDefault();
  run(async () => {
    const next = {};
    for (const [k, v] of Object.entries(active)) {
      const f = fields[k];
      next[k] = typeof v === 'boolean' ? f.checked : typeof v === 'number' ? Number(f.value) : f.value;
    }
    load(await api('settings', next));
    await preview();
  });
};

// The owner explicitly opens this queue. Never show private, unsubmitted drawings.
async function reviewHeroes() {
  const box = el('heroQueue');
  box.replaceChildren();
  const { palette, drawings } = await api('heroes');
  if (!drawings.length) box.textContent = 'Нет рисунков для проверки.';
  for (const { id, fingerprint, pixels } of drawings) {
    const card = document.createElement('figure');
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    canvas.width = canvas.height = 192;
    canvas.setAttribute('aria-label', 'Герой ' + fingerprint.slice(0, 8));
    for (let i = 0; i < pixels.length; i++) {
      const x = i % 16, y = Math.floor(i / 16);
      ctx.fillStyle = pixels[i] === '.' ? ((x + y) % 2 ? '#f3f5fa' : '#cdd5e9') : palette[Number(pixels[i])];
      ctx.fillRect(x * 12, y * 12, 12, 12);
    }
    card.append(canvas);
    for (const [decision, label] of [['approved','Одобрить'], ['rejected','Оставить личным']]) {
      const choice = document.createElement('button');
      choice.textContent = label;
      choice.onclick = () => run(async () => {
        await api('heroes', { id, fingerprint, decision });
        await reviewHeroes();
      });
      card.append(choice);
    }
    box.append(card);
  }
}
el('reviewHeroes').onclick = () => run(reviewHeroes);

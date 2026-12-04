/* /films/ page: charts and ranked list, drawn from assets/json/films.json.
   Plain ES5 on purpose (the production build minifies it). No dependencies.
   All data goes into the page through textContent / setAttribute, never innerHTML.
   Styles come from assets/eats/eats.css (shared look) plus assets/films/films.css. */
(function () {
  'use strict';

  var root = document.getElementById('films-root');
  if (!root) { return; }

  var SVG_NS = 'http://www.w3.org/2000/svg';
  var LIST_STEP = 25;
  var BANDS = [
    { label: 'All', lo: 0, hi: 5 },
    { label: '5★', lo: 5, hi: 5 },
    { label: '4–4.5★', lo: 4, hi: 4.5 },
    { label: '3–3.5★', lo: 3, hi: 3.5 },
    { label: '2.5★ and below', lo: 0, hi: 2.5 }
  ];
  var S = { d: null, band: 0, q: '', showAll: false };

  /* ---------------------------------------------------------------- helpers */
  function byId(id) { return document.getElementById(id); }
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) { n.className = cls; }
    if (text !== undefined && text !== null) { n.textContent = text; }
    return n;
  }
  function svg(tag, attrs) {
    var n = document.createElementNS(SVG_NS, tag);
    var k;
    for (k in attrs) { if (Object.prototype.hasOwnProperty.call(attrs, k)) { n.setAttribute(k, attrs[k]); } }
    return n;
  }
  function svgText(str, attrs) { var t = svg('text', attrs); t.textContent = str; return t; }
  function clear(n) { while (n.firstChild) { n.removeChild(n.firstChild); } }
  function signed(x, d) { return (x < 0 ? '−' : '+') + Math.abs(x).toFixed(d === undefined ? 2 : d); }
  function plain(x, d) { return (x < 0 ? '−' : '') + Math.abs(x).toFixed(d === undefined ? 2 : d); }
  function lc(s) { return String(s).toLowerCase(); }
  function pct(x) { return Math.round(x * 100) + '%'; }
  function starText(r) { return (r % 1 ? String(r) : r + '.0'); }

  /* ------------------------------------------------------------------ stats */
  function renderStats() {
    var b = S.d.analysis.basics, host = byId('films-stats');
    var tiles = [
      [b.n, 'films rated'], [b.mean.toFixed(2), 'average stars (out of 5)'],
      [pct(b.share4), 'rated 4★ or higher'], ['≈' + b.hours, 'hours of film']
    ];
    clear(host);
    tiles.forEach(function (t) {
      var box = el('div', 'eats-stat');
      box.appendChild(el('div', 'eats-stat-num', String(t[0])));
      box.appendChild(el('div', 'eats-stat-label', t[1]));
      host.appendChild(box);
    });
    byId('films-hours-note').textContent = 'Hours add up the runtimes of the ' + b.hours_n + ' films with a known runtime (' + b.n_meta +
      ' of ' + b.n + ' films matched a public film record).';
  }

  /* -------------------------------------------------------------- histogram */
  function renderDist() {
    var a = S.d.analysis, dist = a.dist, b = a.basics, host = byId('films-dist'), maxN = 0;
    dist.forEach(function (r) { maxN = Math.max(maxN, r.n); });
    var W = 640, H = 230, ml = 30, mr = 8, mt = 22, mb = 34, pw = W - ml - mr, ph = H - mt - mb, bw = pw / dist.length;
    var ymax = Math.ceil(maxN / 20) * 20;
    clear(host);
    var s = svg('svg', { 'class': 'eats-svg', viewBox: '0 0 ' + W + ' ' + H, role: 'img',
      'aria-label': 'Bar chart of how many films I gave each star rating from 0.5 to 5. The most common rating is ' + starText(b.mode) + ' stars.' });
    [0, ymax / 2, ymax].forEach(function (v) {
      var yy = mt + ph - (v / ymax) * ph;
      s.appendChild(svg('line', { 'class': 'eats-grid', x1: ml, x2: W - mr, y1: yy, y2: yy }));
      s.appendChild(svgText(String(v), { 'class': 'eats-tick', x: ml - 6, y: yy + 3, 'text-anchor': 'end' }));
    });
    dist.forEach(function (r, i) {
      var h = r.n / ymax * ph, x = ml + i * bw + bw * 0.14, y = mt + ph - h;
      var g = svg('g', {});
      var tip = svg('title', {});
      tip.textContent = starText(r.stars) + ' stars: ' + r.n + ' films';
      g.appendChild(tip);
      g.appendChild(svg('rect', { 'class': 'eats-k-res', x: x, y: y, width: bw * 0.72, height: Math.max(h, 0) }));
      g.appendChild(svgText(String(r.n), { 'class': 'eats-tick', x: x + bw * 0.36, y: y - 5, 'text-anchor': 'middle' }));
      s.appendChild(g);
      s.appendChild(svgText(starText(r.stars), { 'class': 'eats-tick', x: x + bw * 0.36, y: H - 16, 'text-anchor': 'middle' }));
    });
    // dashed marker at the mean: stars map onto the bar centres (0.5 -> first bar, 5 -> last)
    var mx = ml + ((b.mean - 0.5) / 0.5) * bw + bw * 0.5;
    s.appendChild(svg('line', { 'class': 'eats-ref', x1: mx, x2: mx, y1: mt - 8, y2: mt + ph, 'stroke-dasharray': '4 3' }));
    s.appendChild(svgText('mean ' + b.mean.toFixed(2), { 'class': 'eats-tick', x: mx + 5, y: mt - 10, 'text-anchor': 'start' }));
    s.appendChild(svgText('stars given', { 'class': 'eats-axis-title', x: (ml + W - mr) / 2, y: H - 2, 'text-anchor': 'middle' }));
    host.appendChild(s);
    byId('films-dist-lede').textContent = 'Out of ' + b.n + ' films, the average is ' + b.mean.toFixed(2) + ' stars and the most common rating is ' +
      starText(b.mode) + '. ' + pct(b.share4) + ' got 4★ or more, only ' + b.share5 + ' got the full 5★, and ' + pct(b.share_le2) +
      ' got 2★ or less. The ratings bunch in the middle: a generous rater, but a 5★ is rare.';
  }

  /* --------------------------------------------------------------- forest */
  function forest(host, rows, o) {
    clear(host);
    var dom = o.domain, W = 400, p = 10;
    function x(v) { return p + (v - dom.lo) / (dom.hi - dom.lo) * (W - 2 * p); }
    var ticks = [], t;
    for (t = Math.ceil(dom.lo / o.step - 1e-9) * o.step; t <= dom.hi + 1e-9; t += o.step) { ticks.push(Math.round(t * 1000) / 1000); }

    rows.forEach(function (r) {
      var H = 28;
      var row = el('div', 'eats-forest-row');
      var nm = el('div', 'eats-forest-name', r.name);
      if (r.unit) { nm.appendChild(el('span', 'eats-forest-unit', r.unit)); }
      row.appendChild(nm);
      var right = el('div');
      var s = svg('svg', { 'class': 'eats-svg', viewBox: '0 0 ' + W + ' ' + H, role: 'img', 'aria-label': r.aria });
      s.appendChild(svg('line', { 'class': 'eats-ref', x1: x(o.ref), x2: x(o.ref), y1: 0, y2: H }));
      var cls = (r.lo > o.ref || r.hi < o.ref) ? 'eats-ci-sig' : 'eats-ci-null';
      s.appendChild(svg('line', { 'class': cls + ' eats-ci-line', x1: x(r.lo), x2: x(r.hi), y1: H / 2, y2: H / 2 }));
      s.appendChild(svg('circle', { 'class': cls, cx: x(r.b), cy: H / 2, r: 4.4 }));
      right.appendChild(s);
      right.appendChild(el('div', 'eats-note', r.caption));
      row.appendChild(right);
      host.appendChild(row);
    });

    var axisRow = el('div', 'eats-forest-row');
    axisRow.appendChild(el('div', 'eats-forest-name', ''));
    var ax = el('div');
    var s2 = svg('svg', { 'class': 'eats-svg', viewBox: '0 0 ' + W + ' 24', 'aria-hidden': 'true' });
    s2.appendChild(svg('line', { 'class': 'eats-axis-line', x1: p, x2: W - p, y1: 3, y2: 3 }));
    ticks.forEach(function (tv) {
      s2.appendChild(svg('line', { 'class': 'eats-axis-line', x1: x(tv), x2: x(tv), y1: 3, y2: 7 }));
      s2.appendChild(svgText(o.tickLabel(tv), { 'class': 'eats-tick', x: x(tv), y: 19, 'text-anchor': 'middle' }));
    });
    ax.appendChild(s2);
    ax.appendChild(el('div', 'eats-note', o.axisTitle));
    axisRow.appendChild(ax);
    host.appendChild(axisRow);
  }

  function starDomain(rows, ref) {
    var lo = ref, hi = ref;
    rows.forEach(function (r) { lo = Math.min(lo, r.lo); hi = Math.max(hi, r.hi); });
    return { lo: Math.floor((lo - 0.05) * 2) / 2, hi: Math.ceil((hi + 0.05) * 2) / 2 };
  }

  function groupRows(list) {
    return list.map(function (r) {
      return { name: r.label, unit: 'n = ' + r.n, b: r.mean, lo: r.lo, hi: r.hi,
        caption: 'mean ' + r.mean.toFixed(2) + ' [' + r.lo.toFixed(2) + ', ' + r.hi.toFixed(2) + ']',
        aria: r.label + ': average ' + r.mean.toFixed(2) + ' stars across ' + r.n + ' films' };
    });
  }

  /* ----------------------------------------------------------------- decades */
  function renderDecades() {
    var a = S.d.analysis, mean = a.basics.mean, rows = groupRows(a.decades);
    forest(byId('films-decades'), rows, { ref: mean, domain: starDomain(rows, mean), step: 0.5,
      tickLabel: function (v) { return v.toFixed(1); }, axisTitle: '← lower    average stars    higher →   (line = my overall average, ' + mean.toFixed(2) + ')' });
  }

  /* ------------------------------------------------------------------ genres */
  function renderGenres() {
    var a = S.d.analysis, mean = a.basics.mean, rows = groupRows(a.genres);
    rows.forEach(function (r) { r.unit += ' films'; });
    forest(byId('films-genres'), rows, { ref: mean, domain: starDomain(rows, mean), step: 0.5,
      tickLabel: function (v) { return v.toFixed(1); }, axisTitle: '← lower    average stars    higher →   (line = my overall average, ' + mean.toFixed(2) + ')' });
    byId('films-genres-lede').textContent = 'A film can have several genres (a crime drama counts under both), so the groups overlap, and genres come from public film records, so only the ' +
      a.basics.n_meta + ' matched films are counted. Groups need at least 15 films. Dots are average stars with 95% confidence intervals; fuchsia means the interval clears my overall average of ' +
      mean.toFixed(2) + '.';
  }

  /* --------------------------------------------------------------- directors */
  function renderDirectors() {
    var rows = S.d.analysis.directors.slice().sort(function (a, b) { return (b.mean - a.mean) || (b.n - a.n) || (a.name < b.name ? -1 : 1); }),
      host = byId('films-directors');
    clear(host);
    rows.forEach(function (r) {
      var row = el('div', 'eats-row');
      row.appendChild(el('div', 'eats-row-label', r.name));
      var tr = el('div', 'eats-track');
      var line = el('div', 'eats-bar-line');
      var b = el('div', 'eats-bar eats-bar-ranked');
      b.style.width = (r.mean / 5 * 84) + '%';
      line.appendChild(b);
      line.appendChild(el('span', null, r.mean.toFixed(2) + ' · ' + r.n + ' films'));
      tr.appendChild(line);
      row.appendChild(tr);
      host.appendChild(row);
    });
  }


  /* --------------------------------------------------- the best and the worst */
  function renderExtremes() {
    var d = S.d, e = d.analysis.extremes, top = [], bot = [];
    d.films.forEach(function (f) {
      if (f.r >= e.top_min) { top.push(f); }
      if (f.r <= e.bottom_max) { bot.push(f); }
    });
    bot.sort(function (a, b) { return (a.r - b.r) || (a.y - b.y); });
    byId('films-ext-lede').textContent = 'The ' + e.n_top + ' films I gave ' + starText(e.top_min) + '★ or more, set against the ' + e.n_bottom +
      ' I gave ' + starText(e.bottom_max) + '★ or less: what do the two ends have in common, and where do they differ?';

    var vs = byId('films-ext-vs');
    clear(vs);
    [['median release year', e.median_year, '', ''], ['median runtime in minutes', e.median_runtime, '', ' min']].forEach(function (t) {
      var box = el('div', 'eats-stat');
      box.appendChild(el('div', 'eats-stat-num', t[1].top + t[2] + ' vs ' + t[1].bottom + t[2]));
      box.appendChild(el('div', 'eats-stat-label', t[0] + ': top vs. bottom (all films: ' + t[1].all + t[3] + ')'));
      vs.appendChild(box);
    });

    var key = byId('films-ext-key');
    clear(key);
    var k1 = el('span'); k1.appendChild(el('span', 'eats-swatch')); k1.lastChild.style.background = 'var(--eats-hot)';
    k1.appendChild(document.createTextNode('share of my top films'));
    var k2 = el('span'); k2.appendChild(el('span', 'eats-swatch')); k2.lastChild.style.cssText = 'border:1px dashed var(--global-text-color-light);box-sizing:border-box';
    k2.appendChild(document.createTextNode('share of my bottom films'));
    key.appendChild(k1); key.appendChild(k2);

    var host = byId('films-ext-bars');
    clear(host);
    function bar(kind, k, n) {
      var line = el('div', 'eats-bar-line'), b = el('div', 'eats-bar ' + kind);
      b.style.width = (k / n * 84) + '%';
      line.appendChild(b);
      line.appendChild(el('span', null, Math.round(k / n * 100) + '% (' + k + '/' + n + ')'));
      return line;
    }
    e.rows.forEach(function (r) {
      var row = el('div', 'eats-row');
      row.appendChild(el('div', 'eats-row-label', r.label));
      var tr = el('div', 'eats-track');
      tr.appendChild(bar('eats-bar-ranked', r.top_k, r.top_n));
      tr.appendChild(bar('eats-bar-want', r.bot_k, r.bot_n));
      row.appendChild(tr);
      host.appendChild(row);
    });

    var ul = byId('films-ext-takes'), clearGaps = e.rows.filter(function (r) { return r.p < 0.05; });
    clear(ul);
    clearGaps.forEach(function (r) {
      var li = el('li', 'is-sig');
      li.appendChild(el('b', null, r.label + ': '));
      li.appendChild(document.createTextNode(Math.round(r.top_k / r.top_n * 100) + '% of my top films vs. ' + Math.round(r.bot_k / r.bot_n * 100) +
        '% of my bottom ones (Fisher exact ' + (r.p < 0.001 ? 'p < 0.001' : 'p = ' + r.p.toFixed(3)) + ').'));
      ul.appendChild(li);
    });
    function dirLine(list, word) {
      if (!list.length) { return ''; }
      return 'Two or more of my ' + word + ' films: ' + list.map(function (x) { return x[0] + ' (' + x[1] + ')'; }).join(', ') + '. ';
    }
    var li2 = el('li', '');
    li2.appendChild(el('b', null, 'Directors: '));
    li2.appendChild(document.createTextNode((dirLine(e.dirs_top, 'top') + dirLine(e.dirs_bottom, 'bottom')) || 'No director shows up twice at either end.'));
    ul.appendChild(li2);
    var topM = e.rows[0] ? e.rows[0].top_n : 0, botM = e.rows[0] ? e.rows[0].bot_n : 0;
    byId('films-ext-note').textContent = 'Genre and language shares only count films with a public record (' + topM + ' of ' + e.n_top + ' top, ' + botM + ' of ' + e.n_bottom +
      ' bottom); the unmatched ones are mostly TV docuseries and stand-up specials, which tend to sit at the low end, so the bottom group is undercounted there. ' +
      'These are unadjusted comparisons of small groups across many categories, so read the p-values as suggestive.';

    function mini(hostId, headId, list, title) {
      byId(headId).textContent = title + ' (' + list.length + ')';
      var ol = byId(hostId);
      clear(ol);
      list.forEach(function (f) {
        var li = el('li', null, f.n);
        li.appendChild(el('span', 'eats-sub', ' ' + f.y + ' · ' + starText(f.r) + '★'));
        ol.appendChild(li);
      });
    }
    mini('films-top', 'films-top-h', top, 'Top: ' + starText(e.top_min) + '★ and up');
    mini('films-bot', 'films-bot-h', bot, 'Bottom: ' + starText(e.bottom_max) + '★ and below');
  }

  /* ----------------------------------------------------------------- scatter */
  function scatter(host, pts, curve, o) {
    clear(host);
    var W = 440, H = 300, ml = 38, mr = 10, mt = 10, mb = 44;
    function sx(v) { return ml + (v - o.xmin) / (o.xmax - o.xmin) * (W - ml - mr); }
    function sy(v) { return mt + (1 - (v - 0.5) / 4.5) * (H - mt - mb); }
    var s = svg('svg', { 'class': 'eats-svg', viewBox: '0 0 ' + W + ' ' + H, role: 'img', 'aria-label': o.aria });
    [1, 2, 3, 4, 5].forEach(function (v) {
      s.appendChild(svg('line', { 'class': 'eats-grid', x1: ml, x2: W - mr, y1: sy(v), y2: sy(v) }));
      s.appendChild(svgText(String(v), { 'class': 'eats-tick', x: ml - 6, y: sy(v) + 3, 'text-anchor': 'end' }));
    });
    o.xticks.forEach(function (t) {
      s.appendChild(svg('line', { 'class': 'eats-axis-line', x1: sx(t.v), x2: sx(t.v), y1: H - mb, y2: H - mb + 4 }));
      s.appendChild(svgText(t.label, { 'class': 'eats-tick', x: sx(t.v), y: H - mb + 15, 'text-anchor': 'middle' }));
    });
    pts.forEach(function (p, i) {
      /* ratings come in half-star steps, so spread the dots vertically a little (fixed pattern, not random) */
      var hash = Math.sin((i + 1) * 12.9898) * 43758.5453;
      var jit = (hash - Math.floor(hash) - 0.5) * 0.34;
      s.appendChild(svg('circle', { 'class': 'eats-pt', cx: sx(p[0]), cy: sy(p[1] + jit), r: 2.8 }));
    });
    var up = [], dn = [], ln = [];
    curve.forEach(function (c) {
      up.push(sx(c[0]).toFixed(1) + ',' + sy(c[3]).toFixed(1));
      dn.unshift(sx(c[0]).toFixed(1) + ',' + sy(c[2]).toFixed(1));
      ln.push(sx(c[0]).toFixed(1) + ',' + sy(c[1]).toFixed(1));
    });
    s.appendChild(svg('polygon', { 'class': 'eats-band', points: up.concat(dn).join(' ') }));
    s.appendChild(svg('polyline', { 'class': 'eats-curve', points: ln.join(' ') }));
    s.appendChild(svgText(o.xlabel, { 'class': 'eats-axis-title', x: (ml + W - mr) / 2, y: H - 6, 'text-anchor': 'middle' }));
    s.appendChild(svgText('stars', { 'class': 'eats-axis-title', x: 0, y: 0, 'text-anchor': 'middle',
      transform: 'translate(10,' + ((mt + H - mb) / 2) + ') rotate(-90)' }));
    host.appendChild(s);
  }

  function rhoText(sp) { return 'Spearman ρ = ' + plain(sp.rho, 2) + ' (n = ' + sp.n + ')'; }

  function renderScatters() {
    var d = S.d, a = d.analysis, films = d.films, yrPts = [], rtPts = [];
    films.forEach(function (f) {
      yrPts.push([f.y, f.r]);
      if (f.t) { rtPts.push([f.t, f.r]); }
    });
    scatter(byId('films-scatter-year'), yrPts, a.curves.year, {
      xmin: 1920, xmax: 2030, xlabel: 'year the film came out',
      xticks: [1930, 1950, 1970, 1990, 2010].map(function (v) { return { v: v, label: String(v) }; }),
      aria: 'Scatter plot of star rating against release year with a smoothed curve that falls from older to newer films. ' + rhoText(a.spearman.year) + '.'
    });
    byId('films-scatter-year-note').textContent = rhoText(a.spearman.year) + (a.spearman.year.rho < 0 ?
      ': the newer the film, the lower I tend to rate it.' : ': the newer the film, the higher I tend to rate it.');
    scatter(byId('films-scatter-runtime'), rtPts, a.curves.runtime, {
      xmin: 60, xmax: 220, xlabel: 'runtime (minutes)',
      xticks: [60, 90, 120, 150, 180, 210].map(function (v) { return { v: v, label: String(v) }; }),
      aria: 'Scatter plot of star rating against runtime with a smoothed curve that rises slightly. ' + rhoText(a.spearman.runtime) + '.'
    });
    byId('films-scatter-runtime-note').textContent = rhoText(a.spearman.runtime) + (Math.abs(a.spearman.runtime.rho) < 0.2 ? ' (a weak link)' : '') +
      (a.spearman.runtime.rho > 0 ? ': longer films tend to score a bit higher.' : ': longer films tend to score a bit lower.');
  }

  /* ------------------------------------------------------------------- model */
  function renderModel() {
    var a = S.d.analysis, rows = a.coef.map(function (c) {
      return { name: c.label, unit: c.unit, b: c.b, lo: c.lo, hi: c.hi,
        caption: signed(c.b) + ' [' + plain(c.lo) + ', ' + plain(c.hi) + '] stars',
        aria: c.label + ': ' + signed(c.b) + ' stars, 95% confidence interval ' + plain(c.lo) + ' to ' + plain(c.hi) };
    });
    var lim = 0.2;
    rows.forEach(function (r) { lim = Math.max(lim, Math.abs(r.lo), Math.abs(r.hi)); });
    lim = Math.ceil(lim / 0.2) * 0.2;
    forest(byId('films-forest'), rows, { ref: 0, domain: { lo: -lim, hi: lim }, step: 0.4,
      tickLabel: function (v) { return v === 0 ? '0' : signed(v, 1); },
      axisTitle: '← rated lower    stars, holding the others fixed    rated higher →' });

    var extra = {
      age10: 'Part of this is selection, not just taste: the old films I watch are the ones that survived as classics, while the new ones are whatever turned up on a Friday night.',
      foreign: 'Smaller than the raw gap (' + signed(a.language.diff) + ' stars) because the foreign-language films I watch also skew old. Based on only ' +
        a.language.foreign.n + ' films, so treat the size loosely.',
      runtime30: 'Measured against a film of average length.'
    };
    var ul = byId('films-takes');
    clear(ul);
    a.coef.forEach(function (c) {
      var sig = c.lo > 0 || c.hi < 0, li = el('li', sig ? 'is-sig' : '');
      li.appendChild(el('b', null, c.label + ': '));
      var tail = '';
      if (!sig && c.n1 !== null && c.n1 < 60) { tail = ' With only ' + c.n1 + ' such films I can’t rule out an effect of about ±' + Math.max(Math.abs(c.lo), Math.abs(c.hi)).toFixed(1) + ' stars.'; }
      else if (!sig) { tail = ' Interval runs from ' + plain(c.lo) + ' to ' + signed(c.hi) + ', so I can’t tell.'; }
      li.appendChild(document.createTextNode(signed(c.b) + ' stars (' + c.unit + '; 95% CI ' + plain(c.lo) + ' to ' + signed(c.hi) + '). ' +
        (sig ? 'A clear signal.' : 'Not distinguishable from zero.') + tail + (extra[c.key] && (sig || c.key === 'runtime30') ? ' ' + extra[c.key] : '')));
      ul.appendChild(li);
    });

    var f = a.fit;
    byId('films-fit').textContent = 'Putting all ' + a.coef.length + ' things in one model (' + f.n + ' films with full records), predictions on held-out films (10-fold cross-validation, repeated) explain about ' +
      Math.round(f.r2_cv * 100) + '% of the variation in my ratings (±' + Math.round(f.r2_cv_sd * 100) + ' across folds; ' + Math.round(f.r2_in * 100) +
      '% in-sample), and the predicted order correlates ' + f.rho_cv.toFixed(2) + ' with the real one. Film age alone gets about ' + Math.round(f.r2_cv_age * 100) +
      '%. Most of why I rate a film what I rate it is not in this data: who directed it, the mood I was in, whether I saw it in a cinema.';
  }

  /* -------------------------------------------------------------------- list */
  function filtered() {
    var q = lc(S.q).replace(/^\s+|\s+$/g, ''), b = BANDS[S.band], d = S.d;
    return d.films.filter(function (f) {
      if (f.r < b.lo || f.r > b.hi) { return false; }
      if (q) {
        var hay = lc(f.n + ' ' + (f.d || '') + ' ' + (f.g || []).map(function (i) { return d.genres[i]; }).join(' ') + ' ' + f.y);
        if (hay.indexOf(q) < 0) { return false; }
      }
      return true;
    });
  }

  function countInBand(b) {
    var n = 0;
    S.d.films.forEach(function (f) { if (f.r >= b.lo && f.r <= b.hi) { n += 1; } });
    return n;
  }

  function renderTabs() {
    var host = byId('films-tabs');
    clear(host);
    BANDS.forEach(function (b, i) {
      var on = i === S.band;
      var btn = el('button', 'eats-chip' + (on ? ' is-active' : ''), b.label + ' ' + countInBand(b));
      btn.type = 'button';
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
      btn.addEventListener('click', function () { S.band = i; S.showAll = false; renderTabs(); renderList(); });
      host.appendChild(btn);
    });
  }

  function renderList() {
    var rows = filtered(), ol = byId('films-list'), more = byId('films-more'), d = S.d;
    clear(ol); clear(more);
    if (!rows.length) {
      ol.appendChild(el('li', 'eats-empty', 'Nothing matches.'));
      return;
    }
    var shown = S.showAll ? rows : rows.slice(0, LIST_STEP);
    shown.forEach(function (f) {
      var li = el('li', 'eats-item films-item');
      li.appendChild(el('span', 'eats-rank', starText(f.r) + '★'));
      var box = el('span', 'eats-place', f.n + (f.h ? ' ♥' : ''));
      var bits = [String(f.y)];
      if (f.d) { bits.push(f.d); }
      if (f.g) { bits.push(f.g.map(function (i) { return d.genres[i]; }).join(', ')); }
      if (f.t) { bits.push(f.t + ' min'); }
      if (f.x) { bits.push('foreign-language'); }
      box.appendChild(el('span', 'eats-sub', bits.join(' · ')));
      li.appendChild(box);
      ol.appendChild(li);
    });
    if (rows.length > LIST_STEP) {
      var b = el('button', 'eats-chip', S.showAll ? 'Show fewer' : 'Show all ' + rows.length);
      b.type = 'button';
      b.addEventListener('click', function () { S.showAll = !S.showAll; renderList(); });
      more.appendChild(b);
    }
  }

  function initList() {
    byId('films-q').addEventListener('input', function (e) { S.q = e.target.value; S.showAll = false; renderList(); });
    renderTabs(); renderList();
  }

  /* -------------------------------------------------------------------- boot */
  function start(d) {
    S.d = d;
    renderStats();
    renderDirectors();
    renderDist();
    renderScatters();
    renderExtremes();
    renderDecades();
    renderGenres();
    initList();
    renderModel();
  }

  fetch(root.getAttribute('data-src'))
    .then(function (r) { if (!r.ok) { throw new Error('HTTP ' + r.status); } return r.json(); })
    .then(start)
    .catch(function (e) {
      root.insertBefore(el('p', 'eats-fallback', 'Could not load the data (' + e.message + ').'), root.firstChild);
    });
}());

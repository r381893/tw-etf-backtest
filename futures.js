// 期貨 2 倍 vs 3 倍回測：加權指數日報酬＋逐年逆價差，口數以微台（1 點 10 元）計。
(function (root) {
  const PT = 10, DAYS = 245, BUST = 0.02;

  // 收盤確認訊號：連續 n 天站上均線 +up% 翻多；連續 n 天跌破 dn% 翻空
  function signal(c, len, up, dn, days) {
    const out = new Array(c.length).fill(null);
    let sum = 0, s = null, k = 0;
    for (let i = 0; i < c.length; i++) {
      sum += c[i]; if (i >= len) sum -= c[i - len];
      if (i < len - 1) continue;
      const ma = sum / len, isUp = c[i] >= ma * (1 + up / 100), isDn = c[i] < ma * (1 - dn / 100);
      if (s === null) s = isUp;
      else if ((!s && isUp) || (s && isDn)) { if (++k >= days) { s = !s; k = 0; } }
      else k = 0;
      out[i] = s;
    }
    return out;
  }

  // sig=null 代表買進不賣。回傳每日資產（元）
  function simulate(d, c, st, o) {
    let eq = o.cap, lots = 0, bust = null, bustAt = -1, maxLev = 0, flips = 0;
    const nav = [], low = [];
    const size = i => Math.max(0, Math.round(o.lev * eq / (c[i] * PT)));
    for (let i = st; i < c.length; i++) {
      const newMonth = i > st && d[i].slice(0, 7) !== d[i - 1].slice(0, 7);
      let dip = Infinity;
      if (i > st && lots) {
        if (o.low) { dip = eq + lots * PT * (o.low[i] - c[i - 1]); if (dip < (o.floor || 0) || dip <= lots * PT * o.low[i] * BUST) { bust = d[i]; bustAt = i - st; eq = Math.max(0, dip); lots = 0; } }
      }
      if (i > st && lots) {
        eq += lots * PT * c[i - 1] * (c[i] / c[i - 1] - 1 + o.carry(d[i]) / 100 / DAYS);
        if (newMonth) eq -= lots * PT * c[i] * 2 * o.cost / 100;      // 每月轉倉一次：平舊、開新
        const notional = lots * PT * c[i];
        if (eq <= notional * BUST || eq < (o.floor || 0)) { bust = d[i]; bustAt = i - st; eq = Math.max(0, eq); lots = 0; }
        else maxLev = Math.max(maxLev, notional / eq);
      }
      if (!bust) {
        const want = o.sig ? !!o.sig[i - 1] : true;                    // 昨天收盤的訊號，今天收盤執行
        let n = lots;
        if (!want) n = 0;
        else if (!lots || o.rebal === 'day' || (o.rebal === 'month' && newMonth)) n = size(i);
        if (n !== lots) {
          if (i > st && (!n || !lots)) flips++;
          eq -= Math.abs(n - lots) * PT * c[i] * o.cost / 100; lots = n;
        }
      }
      nav.push(eq); low.push(Math.max(0, Math.min(eq, dip)));
    }
    return { nav, low, bust, bustAt, maxLev, flips, lots };
  }

  function measure(d, nav, low = nav) {
    let pk = nav[0], mdd = 0, at = d[0], lossAmt = 0; const dd = [];
    nav.forEach((v, i) => { if (v > pk) pk = v; const x = low[i] / pk - 1; dd.push(x * 100); if (x < mdd) { mdd = x; at = d[i]; } lossAmt = Math.max(lossAmt, pk - v); });
    const yrs = (new Date(d[d.length - 1]) - new Date(d[0])) / 864e5 / 365.25;
    const years = {}; let prev = nav[0];
    nav.forEach((v, i) => { const y = d[i].slice(0, 4); if (i === nav.length - 1 || d[i + 1].slice(0, 4) !== y) { years[y] = prev > 0 ? v / prev - 1 : null; prev = v; } });
    return { end: nav[nav.length - 1], cagr: Math.pow(nav[nav.length - 1] / nav[0], 1 / yrs) - 1, mdd, at, dd, years, yrs, lossAmt };
  }
  const api = { signal, simulate, measure, PT };
  if (typeof module !== 'undefined') { module.exports = api; return; }
  root.FUT = api;

  // ---------- 畫面 ----------
  const $ = id => document.getElementById(id), L = root.TAIEX_LONG;
  const css = k => getComputedStyle(document.documentElement).getPropertyValue(k).trim();
  const view = { v: 'split', u: 'money', l: 'log' };
  let eqC, ddC, R;
  const wan = x => { const w = x / 1e4; return w >= 1e4 ? (w / 1e4).toFixed(2) + ' 億' : Math.round(w).toLocaleString() + ' 萬'; };
  const pct = (x, n = 1) => x === null ? '—' : (x * 100).toFixed(n) + '%';
  const td = x => `<td class="${x === null ? '' : x >= 0 ? 'pos' : 'neg'}">${pct(x)}</td>`;

  function tab(k) {
    for (const [n, p, b] of [['etf', 'pageEtf', 'tabEtf'], ['futures', 'pageFut', 'tabFut']]) { $(p).hidden = n !== k; $(b).classList.toggle('on', n === k); }
    try { history.replaceState(null, '', '#' + k); } catch (e) {}
    if (k === 'futures') calc(); else if (typeof run === 'function') run();
  }
  api.tab = tab;

  function calc() {
    const d = L.data.map(r => r[0]), c = L.data.map(r => r[1]);
    const num = id => Number($(id).value);
    for (const id of ['fLevA', 'fLevB', 'fCapA', 'fCapB']) if (!(num(id) > 0)) { alert('槓桿和投入金額要大於 0'); return; }
    const from = $('fFrom').value || d[0], to = $('fTo').value || L.end;
    let en = d.length - 1; while (en >= 0 && d[en] > to) en--;
    let st = d.findIndex(x => x >= from); if (st >= 0) st = Math.max(st, num('fMa'), 1);
    if (st < 0 || en - st < 20) { alert(`期間太短或超出範圍。資料有 ${L.start}～${L.end}，至少要選 20 個交易日。`); return; }
    const dd = d.slice(0, en + 1), cc = c.slice(0, en + 1);
    const sig = signal(c, num('fMa'), num('fUp'), num('fDn'), num('fDays'));
    const carry = $('fCarry').value === 'zero' ? () => 0 : x => { const v = L.carry[x.slice(0, 4)]; return v === undefined ? L.carryDefault : v; };
    const floor = num('fFloor') * 1e4;
    if (Math.min(num('fCapA'), num('fCapB')) * 1e4 < floor) { alert('投入金額比爆倉門檻還低，一開始就下不了一口。'); return; }
    const base = { floor, carry, cost: num('fCost'), rebal: $('fRebal').value };
    const D = dd.slice(st), one = (k, s) => { const o = simulate(dd, cc, st, { ...base, low: L.data.map(r => r[2]), lev: num('fLev' + k), cap: num('fCap' + k) * 1e4, sig: s ? sig : null }); return { ...o, ...measure(D, o.nav, o.low), cap: num('fCap' + k) * 1e4 }; };
    const nA = num('fLevA') + ' 倍', nB = num('fLevB') + ' 倍';
    const As = one('A', 1), Ah = one('A', 0), Bs = one('B', 1), Bh = one('B', 0);
    const sum = (x, y) => { const nav = x.nav.map((v, i) => v + y.nav[i]); return { nav, ...measure(D, nav, x.low.map((v, i) => v + y.low[i])), cap: x.cap + y.cap }; };
    const Ss = sum(As, Bs), Sh = sum(Ah, Bh), inv = Ss.cap, I = (() => { const nav = cc.slice(st).map(v => v / c[st] * inv); return { nav, ...measure(D, nav, L.data.slice(st, en + 1).map(r => r[2] / c[st] * inv)), cap: inv }; })();
    R = { D, nA, nB, As, Ah, Bs, Bh, Ss, Sh, I };

    const card = (k, m) => `<div class="stat"><div class="k">${k}</div><div class="v ${m.bust ? 'neg' : ''}">${m.bust ? '爆倉' : wan(m.end)}</div><div class="s">${m.bust ? `投入 ${wan(m.cap)}・${m.bust} 爆倉，剩 ${wan(m.end)}` : `投入 ${wan(m.cap)}・年化 ${pct(m.cagr)}・最大回檔 ${pct(m.mdd, 0)}`}</div></div>`;
    $('fStats').innerHTML = card(nA + ' 我的策略', As) + card(nA + ' 買進不賣', Ah) + card(nB + ' 我的策略', Bs) + card(nB + ' 買進不賣', Bh);

    const cols = [[nA + ' 策略', As], [nA + ' 抱著', Ah], [nB + ' 策略', Bs], [nB + ' 抱著', Bh], ['合計 策略', Ss], ['合計 抱著', Sh]];
    const row = (n, f) => `<tr><td>${n}</td>${cols.map(x => f(x[1])).join('')}</tr>`, cell = s => `<td>${s}</td>`, X = '<td class="neg">爆倉</td>';
    const worst = m => Object.entries(m.years).filter(e => e[1] !== null).sort((a, b) => a[1] - b[1])[0];
    $('fTable').innerHTML = `<thead><tr><th>項目</th>${cols.map(x => `<th>${x[0]}</th>`).join('')}</tr></thead><tbody>`
      + row('投入', m => cell(wan(m.cap))) + row('最後資產', m => m.bust ? `<td class="neg"><b>爆倉</b>（剩 ${wan(m.end)}）</td>` : cell('<b>' + wan(m.end) + '</b>')) + row('年化報酬', m => m.bust ? X : td(m.cagr))
      + row('最大回檔', m => m.bust ? X : td(m.mdd)) + row('回檔最深那天', m => m.bust ? X : cell(m.at)) + row('最慘的一年', m => { if (m.bust) return X; const w = worst(m); return `<td class="${w[1] < 0 ? 'neg' : ''}">${w[0]}：${pct(w[1], 0)}</td>`; })
      + row('年化 ÷ 回檔', m => m.bust ? X : cell(m.mdd ? (m.cagr / -m.mdd).toFixed(2) : '—')) + row('最高實際槓桿', m => cell(m.maxLev ? m.maxLev.toFixed(1) + ' 倍' : '—'))
      + row('進出次數', m => cell(m.flips === undefined ? '—' : m.flips)) + row('爆倉日', m => m.maxLev === undefined ? cell('—') : m.bust ? `<td class="neg"><b>${m.bust}</b></td>` : cell('沒有')) + '</tbody>';

    const last = c.length - 1, lotsOf = k => Math.round(num('fLev' + k) * num('fCap' + k) * 1e4 / (c[last] * PT));
    $('fNote').innerHTML = `期間 ${D[0]}～${D[D.length - 1]}（${Ss.yrs.toFixed(1)} 年）。以 ${d[last]} 加權 ${Math.round(c[last]).toLocaleString()} 點換算：${nA}投入 ${wan(As.cap)} ≈ <b>${lotsOf('A')} 口微台</b>，${nB}投入 ${wan(Bs.cap)} ≈ <b>${lotsOf('B')} 口微台</b>。當天收盤的策略訊號是<b>${sig[last] ? '多方' : '空方'}</b>。`;

    $('fYears').innerHTML = `<thead><tr><th>年度</th><th>加權</th>${cols.map(x => `<th>${x[0]}</th>`).join('')}</tr></thead><tbody>`
      + Object.keys(I.years).reverse().map(y => `<tr><td>${y}</td>${td(I.years[y])}${cols.map(x => { const k = x[1].bust && x[1].bust.slice(0, 4); return !k || y < k ? td(x[1].years[y]) : y === k ? X : '<td>—</td>'; }).join('')}</tr>`).join('') + '</tbody>';
    draw();
  }

  function draw() {
    const COL = { A: css('--s1'), B: css('--s2'), S: css('--s3'), I: css('--bench') }, { D, nA, nB } = R, base = view.u === 'base', log = view.l === 'log';
    const S = view.v === 'split'
      ? [[nA + ' 我的策略', R.As, COL.A, 0], [nA + ' 買進不賣', R.Ah, COL.A, 1], [nB + ' 我的策略', R.Bs, COL.B, 0], [nB + ' 買進不賣', R.Bh, COL.B, 1]]
      : [['合計 我的策略', R.Ss, COL.S, 0], ['合計 買進不賣', R.Sh, COL.S, 1], ['同樣的錢放加權（不開槓桿）', R.I, COL.I, 0]];
    $('fTitle').textContent = base ? '淨值走勢（起始都設為 100）' : '資產走勢（萬元）';
    const mk = (f) => S.map(([label, m, col, dash]) => ({ label, data: m.bust ? f(m).map((v, i) => i > m.bustAt ? null : v) : f(m), borderColor: col, backgroundColor: 'transparent', borderWidth: dash ? 1.2 : 1.6, borderDash: dash ? [5, 4] : [], pointStyle: 'line', pointRadius: 0, pointHitRadius: 6, tension: 0 }));
    const opts = (fmt, y) => ({
      responsive: true, maintainAspectRatio: false, animation: false, interaction: { mode: 'index', intersect: false },
      plugins: { legend: { labels: { color: css('--ink'), usePointStyle: true, pointStyleWidth: 30, boxHeight: 8, font: { size: 13 } } }, tooltip: { callbacks: { label: i => ` ${i.dataset.label}：${fmt(i.parsed.y)}` } } },
      scales: { x: { ticks: { color: css('--muted'), maxTicksLimit: innerWidth < 700 ? 4 : 8, maxRotation: 0, callback(v) { return this.getLabelForValue(v).slice(0, 7); } }, grid: { color: css('--grid') } }, y }
    });
    const f1 = v => base ? Math.round(v).toLocaleString() : wan(v * 1e4);
    const nice = v => { const m = v / Math.pow(10, Math.floor(Math.log10(v) + 1e-9)); return [1, 2, 5].some(k => Math.abs(m - k) < 1e-6); };
    if (eqC) eqC.destroy(); if (ddC) ddC.destroy();
    eqC = new Chart($('fEq'), { type: 'line', data: { labels: D, datasets: mk(m => m.nav.map(v => { const x = base ? v / m.cap * 100 : v / 1e4; return log && x <= 0 ? null : x; })) },
      options: opts(f1, { type: log ? 'logarithmic' : 'linear', ticks: { color: css('--muted'), callback: v => !log || nice(v) ? f1(v) : null }, grid: { color: css('--grid') } }) });
    ddC = new Chart($('fDd'), { type: 'line', data: { labels: D, datasets: mk(m => m.dd) }, options: opts(v => v.toFixed(1) + '%', { max: 0, ticks: { color: css('--muted'), callback: v => v + '%' }, grid: { color: css('--grid') } }) });
  }

  if (!L) { $('tabFut').hidden = true; return; }
  // 快選期間；手動改日期後自動切到「自己挑日期」
  const ago = n => (+L.end.slice(0, 4) - n) + L.end.slice(4).replace('02-29', '02-28');
  const PRE = [['自己挑日期', ''], ['2005 年起（含金融海嘯）', '2005-01-01'], ['全部（1997/7 起）', L.start], ['近 20 年', ago(20)], ['近 10 年', ago(10)], ['近 5 年', ago(5)], ['近 3 年', ago(3)], ['近 1 年', ago(1)],
    ['網路泡沫 2000～2002', '2000-01-01', '2002-12-31'], ['金融海嘯 2007/10～2009', '2007-10-01', '2009-12-31'], ['空頭年 2022', '2022-01-01', '2022-12-31']];
  PRE.forEach((p, i) => $('fPreset').add(new Option(p[0], i)));
  const preset = i => { $('fPreset').value = i; if (PRE[i][1]) { $('fFrom').value = PRE[i][1]; $('fTo').value = PRE[i][2] || L.end; } };
  for (const id of ['fFrom', 'fTo']) { $(id).min = L.start; $(id).max = L.end; $(id).onchange = () => { $('fPreset').value = 0; if ($('fFrom').value >= L.start && $('fTo').value >= L.start) calc(); }; }
  preset(1);
  $('fPreset').onchange = e => { const i = +e.target.value; preset(i); if (i) calc(); else $('fFrom').focus(); };
  $('fCarryTxt').textContent = Object.entries(L.carry).map(([y, v]) => `${y} 年 ${v > 0 ? '+' : ''}${v}%`).join('、');
  $('tabFut').onclick = () => tab('futures'); $('tabEtf').onclick = () => tab('etf');
  $('fRun').onclick = calc; for (const id of ['fRebal', 'fCarry']) $(id).onchange = calc;
  $('fView').onclick = e => { const b = e.target.closest('button'); if (!b) return; const k = ['v', 'u', 'l'].find(x => b.dataset[x]); view[k] = b.dataset[k]; $('fView').querySelectorAll(`[data-${k}]`).forEach(x => x.classList.toggle('on', x === b)); draw(); };
  // 字體載好、或系統切換深淺色時，重畫圖表
  const redraw = () => { if (!$('pageFut').hidden) { if (R) draw(); } else if (typeof run === 'function' && !/^twse$/.test($('dataSource').value)) run(); };
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(redraw);
  matchMedia('(prefers-color-scheme: light)').addEventListener('change', redraw);
  if (location.hash === '#futures') tab('futures');
})(typeof window !== 'undefined' ? window : globalThis);

// 加權、0050、00631L 抱著、00631L 策略：四種方向比較（2014-10-31 正二上市起）。
(function (root) {
  // 昨天收盤的訊號、今天收盤成交；停牌日不交易。cost＝單趟成本（手續費＋證交稅＋滑價，買賣各算一次）
  function strategy(px, sig, halt, cap, cost) {
    let cash = cap, u = 0, trades = 0, held = 0; const nav = [];
    px.forEach((p, i) => {
      const want = sig[i];
      if (!halt[i]) {
        if (want && !u) { u = cash / (p * (1 + cost)); cash = 0; trades++; }
        else if (!want && u) { cash = u * p * (1 - cost); u = 0; trades++; }
      }
      if (u) held++;
      nav.push(cash + u * p);
    });
    return { nav, trades, held: held / px.length };
  }
  if (typeof module !== 'undefined') { module.exports = { strategy }; return; }

  const $ = id => document.getElementById(id), E = root.ETF_DATA, T = root.TAIEX_LONG, F = root.FUT;
  if (!E || !T || !F) return;
  const css = k => getComputedStyle(document.documentElement).getPropertyValue(k).trim();
  const wan = x => { const w = x / 1e4; return w >= 1e4 ? (w / 1e4).toFixed(2) + ' 億' : Math.round(w).toLocaleString() + ' 萬'; };
  const pct = (x, n = 1) => (x * 100).toFixed(n) + '%', td = x => `<td class="${x >= 0 ? 'pos' : 'neg'}">${pct(x)}</td>`;
  const D = E.data, halt = new Set(E.halt); let R, eqC, ddC, log = true;

  function calc() {
    const num = id => Number($(id).value), from = $('eFrom').value, to = $('eTo').value, cap = num('eCap') * 1e4;
    const rows = D.filter(r => r[0] >= from && r[0] <= to);
    if (rows.length < 20) { alert(`期間太短或超出範圍。資料有 ${E.start}～${E.end}，至少要選 20 個交易日。`); return; }
    if (!(cap > 0)) { alert('投入金額要大於 0'); return; }
    const close = T.data.map(r => r[1]), at = new Map(T.data.map((r, i) => [r[0], i]));
    const sig = F.signal(close, num('eMa'), num('eUp'), num('eDn'), num('eDays')), days = rows.map(r => r[0]), ix = days.map(d => at.get(d));
    const hold = a => ({ nav: a.map(v => v / a[0] * cap) });
    const st = strategy(rows.map(r => r[2]), ix.map(i => sig[i - 1]), days.map(d => halt.has(d)), cap, Math.max(0, num('eCost')) / 100);
    const S = [['加權（含息）', hold(rows.map(r => r[3])), '--bench'], ['0050 抱著', hold(rows.map(r => r[1])), '--s3'], ['00631L 抱著', hold(rows.map(r => r[2])), '--s1'], ['00631L 策略', st, '--s2']]
      .map(([name, o, color]) => ({ name, color, ...o, ...F.measure(days, [cap, ...o.nav.slice(1)]) }));
    R = { days, S };
    $('stats').innerHTML = S.map(s => `<div class="stat"><div class="k"><span class="dot" style="background:var(${s.color})"></span>${s.name}</div><div class="v">${wan(s.end)}</div><div class="s">年化 ${pct(s.cagr)}・最大回檔 ${pct(s.mdd, 0)}</div></div>`).join('');
    const row = (n, f) => `<tr><td>${n}</td>${S.map(f).join('')}</tr>`, c = x => `<td>${x}</td>`, worst = s => Object.entries(s.years).sort((a, b) => a[1] - b[1])[0];
    $('resultTable').innerHTML = `<thead><tr><th>項目</th>${S.map(s => `<th>${s.name}</th>`).join('')}</tr></thead><tbody>` + row('投入', () => c(wan(cap))) + row('最後資產', s => c('<b>' + wan(s.end) + '</b>'))
      + row('總報酬', s => td(s.end / cap - 1)) + row('年化報酬', s => td(s.cagr)) + row('最大回檔', s => td(s.mdd)) + row('回檔最深那天', s => c(s.at)) + row('最慘的一年', s => { const w = worst(s); return `<td class="${w[1] < 0 ? 'neg' : ''}">${w[0]}：${pct(w[1], 0)}</td>`; })
      + row('年化 ÷ 回檔', s => c(s.mdd ? (s.cagr / -s.mdd).toFixed(2) : '—')) + row('進出次數', s => c(s.trades === undefined ? '—' : s.trades)) + row('持有天數比例', s => c(s.held === undefined ? '100%' : pct(s.held, 0))) + '</tbody>';
    $('eYears').innerHTML = `<thead><tr><th>年度</th>${S.map(s => `<th>${s.name}</th>`).join('')}</tr></thead><tbody>` + Object.keys(S[0].years).reverse().map(y => `<tr><td>${y}</td>${S.map(s => td(s.years[y])).join('')}</tr>`).join('') + '</tbody>';
    $('eNote').textContent = `期間 ${days[0]}～${days[days.length - 1]}（${S[0].yrs.toFixed(1)} 年）。`;
    draw();
  }
  function draw() {
    if (!R) return;
    const mut = css('--muted'), grid = { color: css('--grid') }, f = v => wan(v), nice = v => { const m = v / Math.pow(10, Math.floor(Math.log10(v) + 1e-9)); return [1, 2, 5].some(k => Math.abs(m - k) < 1e-6); };
    const ds = k => R.S.map(s => ({ label: s.name, data: s[k], borderColor: css(s.color), backgroundColor: 'transparent', borderWidth: s.trades === undefined ? 1.5 : 2.2, pointStyle: 'line', pointRadius: 0, pointHitRadius: 6 }));
    const opt = (fmt, y) => ({ responsive: true, maintainAspectRatio: false, animation: false, interaction: { mode: 'index', intersect: false },
      plugins: { legend: { labels: { color: css('--ink'), usePointStyle: true, pointStyleWidth: 30, boxHeight: 8, font: { size: 13 } } }, tooltip: { callbacks: { label: i => ` ${i.dataset.label}：${fmt(i.parsed.y)}` } } },
      scales: { x: { ticks: { color: mut, maxTicksLimit: innerWidth < 700 ? 4 : 8, maxRotation: 0, callback(v) { return this.getLabelForValue(v).slice(0, 7); } }, grid }, y } });
    if (eqC) eqC.destroy(); if (ddC) ddC.destroy();
    eqC = new Chart($('equityChart'), { type: 'line', data: { labels: R.days, datasets: ds('nav') }, options: opt(f, { type: log ? 'logarithmic' : 'linear', ticks: { color: mut, callback: v => !log || nice(v) ? f(v) : null }, grid }) });
    ddC = new Chart($('ddChart'), { type: 'line', data: { labels: R.days, datasets: ds('dd') }, options: opt(v => v.toFixed(1) + '%', { max: 0, ticks: { color: mut, callback: v => v + '%' }, grid }) });
  }

  const ago = n => (+E.end.slice(0, 4) - n) + E.end.slice(4).replace('02-29', '02-28');
  const PRE = [['自己挑日期'], ['2014/10/31 起（正二上市）', E.start], ['近 10 年', ago(10)], ['近 5 年', ago(5)], ['近 3 年', ago(3)], ['近 1 年', ago(1)], ['空頭年 2022', '2022-01-01', '2022-12-31']];
  PRE.forEach((p, i) => $('ePre').add(new Option(p[0], i)));
  const set = i => { $('ePre').value = i; if (PRE[i][1]) { $('eFrom').value = PRE[i][1]; $('eTo').value = PRE[i][2] || E.end; } };
  for (const id of ['eFrom', 'eTo']) { $(id).min = E.start; $(id).max = E.end; $(id).onchange = () => { $('ePre').value = 0; if ($('eFrom').value >= E.start && $('eTo').value >= E.start) calc(); }; }
  $('ePre').onchange = e => { set(+e.target.value); if (+e.target.value) calc(); else $('eFrom').focus(); };
  $('run').onclick = calc;
  $('eLog').onclick = e => { const b = e.target.closest('button'); if (!b) return; log = b.dataset.l === 'log'; $('eLog').querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); draw(); };
  set(1);
  root.ETF = { show: () => R ? draw() : calc() };
  if (!$('pageEtf').hidden) calc();
})(typeof window !== 'undefined' ? window : globalThis);

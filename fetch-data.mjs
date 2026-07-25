// 從證交所抓取「發行量加權股價指數」每日收盤，輸出 twii-data.js 供網頁載入。
// 刻意輸出成 .js 而非 .json：用 <script> 載入才能在 file:// 直接開啟時也正常運作。
// 用法：node fetch-data.mjs [月數]（預設 36）

const MONTHS = Number(process.argv[2] ?? 36);
const OUT = new URL('./twii-data.js', import.meta.url);
const ENDPOINT = 'https://www.twse.com.tw/rwd/zh/afterTrading/FMTQIK';

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function fetchMonth(year, month, attempt = 1) {
  const stamp = `${year}${String(month).padStart(2, '0')}01`;
  const res = await fetch(`${ENDPOINT}?date=${stamp}&response=json`, {
    headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json' },
  });
  if (!res.ok) {
    // 429/5xx 多半是限流，退避後重試
    if (attempt <= 4) {
      const wait = 1000 * 2 ** (attempt - 1);
      console.warn(`  ${stamp} 回應 ${res.status}，${wait}ms 後重試 (${attempt}/4)`);
      await sleep(wait);
      return fetchMonth(year, month, attempt + 1);
    }
    throw new Error(`${stamp} 連續失敗：HTTP ${res.status}`);
  }
  const json = await res.json();
  if (json.stat !== 'OK' || !Array.isArray(json.data)) return [];
  return json.data.map(row => {
    const [rocY, mm, dd] = row[0].split('/').map(Number);
    return {
      date: `${rocY + 1911}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`,
      close: Number(row[4].replace(/,/g, '')),
    };
  }).filter(r => Number.isFinite(r.close));
}

const now = new Date();
const rows = [];

for (let offset = MONTHS - 1; offset >= 0; offset--) {
  const m = new Date(now.getFullYear(), now.getMonth() - offset, 1);
  const year = m.getFullYear();
  const month = m.getMonth() + 1;
  process.stdout.write(`抓取 ${year}/${String(month).padStart(2, '0')} ... `);
  const monthRows = await fetchMonth(year, month);
  rows.push(...monthRows);
  console.log(`${monthRows.length} 筆（累計 ${rows.length}）`);
  await sleep(400);
}

const today = now.toISOString().slice(0, 10);
const unique = [...new Map(rows.map(r => [r.date, r])).values()]
  .filter(r => r.date <= today)
  .sort((a, b) => a.date.localeCompare(b.date));

if (unique.length < 30) throw new Error(`有效資料過少（${unique.length} 筆），請稍後重試`);

const payload = {
  name: '發行量加權股價指數',
  source: '臺灣證券交易所 FMTQIK',
  updated: today,
  start: unique[0].date,
  end: unique[unique.length - 1].date,
  data: unique.map(r => [r.date, r.close]),
};

const js = `// 由 fetch-data.mjs 自動產生，請勿手動編輯。資料來源：臺灣證券交易所。\n`
  + `window.TWII = ${JSON.stringify(payload)};\n`;

await import('node:fs/promises').then(fs => fs.writeFile(OUT, js, 'utf8'));

console.log(`\n完成：${unique.length} 個交易日，${payload.start} ～ ${payload.end}`);
console.log(`輸出：${OUT.pathname}`);

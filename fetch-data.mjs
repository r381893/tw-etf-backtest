// 從證交所抓取 2020 起的加權指數、0050、00631L，輸出 market-data.js。
// 支援斷點續跑：中斷後再執行會接著抓。
// 用法：node fetch-data.mjs [起始年月 YYYY-MM]（預設 2020-01）

import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';

const START = process.argv[2] ?? '2020-01';
const OUT = new URL('./market-data.js', import.meta.url);
const CACHE_DIR = new URL('./.cache/', import.meta.url);
const sleep = ms => new Promise(r => setTimeout(r, ms));

const SERIES = [
  {
    key: 'T0050',
    name: '0050 元大台灣50',
    source: '臺灣證券交易所 STOCK_DAY',
    url: date => `https://www.twse.com.tw/exchangeReport/STOCK_DAY?response=json&date=${date}&stockNo=0050`,
    parse: row => Number(String(row[6]).replace(/,/g, '')),
  },
  {
    key: 'T00631L',
    name: '00631L 元大台灣50正2',
    source: '臺灣證券交易所 STOCK_DAY',
    url: date => `https://www.twse.com.tw/exchangeReport/STOCK_DAY?response=json&date=${date}&stockNo=00631L`,
    parse: row => Number(String(row[6]).replace(/,/g, '')),
  },
  {
    key: 'TWII',
    name: '發行量加權股價指數',
    source: '臺灣證券交易所 FMTQIK',
    url: date => `https://www.twse.com.tw/rwd/zh/afterTrading/FMTQIK?date=${date}&response=json`,
    parse: row => Number(String(row[4]).replace(/,/g, '')),
  },
];

function monthList(startYM) {
  const [sy, sm] = startYM.split('-').map(Number);
  const now = new Date();
  const out = [];
  let y = sy, m = sm;
  while (y < now.getFullYear() || (y === now.getFullYear() && m <= now.getMonth() + 1)) {
    out.push({ y, m, stamp: `${y}${String(m).padStart(2, '0')}01` });
    m += 1;
    if (m > 12) { m = 1; y += 1; }
  }
  return out;
}

async function fetchJson(url, attempt = 1) {
  const res = await fetch(url, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36',
      Accept: 'application/json,text/plain,*/*',
      Referer: 'https://www.twse.com.tw/',
    },
  });
  if (!res.ok) {
    if (attempt <= 6) {
      const wait = 1500 * 2 ** (attempt - 1);
      console.warn(`    HTTP ${res.status}，${wait}ms 後重試 (${attempt}/6)`);
      await sleep(wait);
      return fetchJson(url, attempt + 1);
    }
    throw new Error(`連續失敗：HTTP ${res.status}`);
  }
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    if (attempt <= 6) {
      const wait = 2000 * attempt;
      console.warn(`    非 JSON 回應，${wait}ms 後重試 (${attempt}/6)`);
      await sleep(wait);
      return fetchJson(url, attempt + 1);
    }
    throw new Error('無法解析 JSON');
  }
}

function cachePath(key, stamp) {
  return new URL(`./${key}-${stamp}.json`, CACHE_DIR);
}

async function fetchMonth(series, stamp) {
  const file = cachePath(series.key, stamp);
  if (existsSync(file)) {
    return JSON.parse(await readFile(file, 'utf8'));
  }
  const json = await fetchJson(series.url(stamp));
  let rows = [];
  if (json.stat === 'OK' && Array.isArray(json.data)) {
    rows = json.data.map(row => {
      const [rocY, mm, dd] = String(row[0]).split('/').map(Number);
      const close = series.parse(row);
      return {
        date: `${rocY + 1911}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`,
        close,
      };
    }).filter(r => Number.isFinite(r.close) && r.close > 0);
  }
  await writeFile(file, JSON.stringify(rows), 'utf8');
  return rows;
}

async function fetchSeries(series, months) {
  const rows = [];
  for (const { y, m, stamp } of months) {
    const cached = existsSync(cachePath(series.key, stamp));
    process.stdout.write(`  ${series.key} ${y}/${String(m).padStart(2, '0')}${cached ? ' (快取)' : ''} ... `);
    const monthRows = await fetchMonth(series, stamp);
    rows.push(...monthRows);
    console.log(`${monthRows.length} 筆（累計 ${rows.length}）`);
    if (!cached) await sleep(500);
  }
  const today = new Date().toISOString().slice(0, 10);
  const unique = [...new Map(rows.map(r => [r.date, r])).values()]
    .filter(r => r.date <= today)
    .sort((a, b) => a.date.localeCompare(b.date));
  if (unique.length < 30) throw new Error(`${series.key} 有效資料過少（${unique.length}）`);
  return {
    name: series.name,
    source: series.source,
    start: unique[0].date,
    end: unique[unique.length - 1].date,
    data: unique.map(r => [r.date, r.close]),
  };
}

await mkdir(CACHE_DIR, { recursive: true });
const months = monthList(START);
const today = new Date().toISOString().slice(0, 10);
console.log(`起始 ${START}，共 ${months.length} 個月 × ${SERIES.length} 檔（有快取可續跑）\n`);

const market = { updated: today, start: START };
for (const series of SERIES) {
  console.log(`=== ${series.name} ===`);
  market[series.key] = await fetchSeries(series, months);
  console.log(`完成 ${series.key}：${market[series.key].data.length} 日，${market[series.key].start} ～ ${market[series.key].end}\n`);
}

const js = `// 由 fetch-data.mjs 自動產生，請勿手動編輯。資料來源：臺灣證券交易所。\n`
  + `window.MARKET = ${JSON.stringify(market)};\n`
  + `// 相容舊版\n`
  + `window.TWII = Object.assign({ updated: window.MARKET.updated }, window.MARKET.TWII);\n`;

await writeFile(OUT, js, 'utf8');
console.log(`輸出：${OUT.pathname}`);

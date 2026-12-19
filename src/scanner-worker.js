'use strict';
const { parentPort, workerData } = require('worker_threads');
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const { RULES, classify } = require('./rules');

const root = workerData.root;
const TOP_N = workerData.topN || 2000;
const STRIP = workerData.strip || ''; // 仅开发测试：把模拟目录当作磁盘根
const CONCURRENCY = 48;

/** 按大小的最小堆，只保留最大的 N 个 */
class TopHeap {
  constructor(n) { this.n = n; this.a = []; }
  get min() { return this.a.length ? this.a[0][1] : -1; }
  push(item) {
    const a = this.a;
    if (a.length < this.n) { a.push(item); this._up(a.length - 1); }
    else if (item[1] > a[0][1]) { a[0] = item; this._down(0); }
  }
  _up(i) { const a = this.a; while (i > 0) { const p = (i - 1) >> 1; if (a[p][1] <= a[i][1]) break; [a[p], a[i]] = [a[i], a[p]]; i = p; } }
  _down(i) {
    const a = this.a, n = a.length;
    for (;;) { let m = i; const l = 2 * i + 1, r = l + 1;
      if (l < n && a[l][1] < a[m][1]) m = l; if (r < n && a[r][1] < a[m][1]) m = r;
      if (m === i) break; [a[m], a[i]] = [a[i], a[m]]; i = m; }
  }
  sorted() { return this.a.slice().sort((x, y) => y[1] - x[1]); }
}

const heaps = { del: new TopHeap(TOP_N), keep: new TopHeap(TOP_N) };
const totals = { del: { size: 0, count: 0 }, keep: { size: 0, count: 0 }, low: { size: 0, count: 0 }, mid: { size: 0, count: 0 } };
const byRule = RULES.map(() => ({ size: 0, count: 0 }));
let files = 0, bytes = 0, dirs = 0, denied = 0;
const deniedSamples = [];
const statFailed = [];
let current = root;
let cancelled = false;

parentPort.on('message', (m) => { if (m === 'cancel') cancelled = true; });

function addFile(full, size, mtime) {
  files++; bytes += size;
  const ri = classify(STRIP ? full.slice(STRIP.length) : full);
  const rule = RULES[ri];
  const k = rule.kind;
  totals[k].size += size; totals[k].count++;
  if (k === 'del') { totals[rule.risk].size += size; totals[rule.risk].count++; }
  byRule[ri].size += size; byRule[ri].count++;
  const h = heaps[k];
  if (h.a.length < h.n || size > h.min) h.push([full, size, mtime, ri]);
}

async function handleEntry(dir, d, queue) {
  const full = path.join(dir, d.name);
  let isDir = d.isDirectory(), isFile = d.isFile();
  if (d.isSymbolicLink()) {
    // Windows 上 OneDrive 等“云文件”也会被标成重解析点，用 lstat 再确认一次
    let st;
    try { st = await fs.promises.lstat(full); } catch { return; }
    if (st.isSymbolicLink()) return; // 真正的符号链接/联接，跳过避免重复统计
    if (st.isDirectory()) { queue.push(full); return; }
    if (st.isFile()) { addFile(full, st.size, st.mtimeMs); }
    return;
  }
  if (isDir) { queue.push(full); return; }
  if (isFile) {
    try { const st = await fs.promises.lstat(full); addFile(full, st.size, st.mtimeMs); }
    catch (e) { if (statFailed.length < 200) statFailed.push(full); }
  }
}

async function processDir(dir, queue) {
  if (cancelled) return;
  current = dir;
  let ents;
  try { ents = await fs.promises.readdir(dir, { withFileTypes: true }); }
  catch (e) {
    if (dir !== root) { denied++; if (deniedSamples.length < 30) deniedSamples.push(dir); }
    else throw e;
    return;
  }
  dirs++;
  // 分批处理，避免单个超大目录一次开太多句柄
  for (let i = 0; i < ents.length; i += 256) {
    if (cancelled) return;
    await Promise.all(ents.slice(i, i + 256).map((d) => handleEntry(dir, d, queue)));
  }
}

function walk() {
  const queue = [root];
  let active = 0;
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (err) => { if (settled) return; settled = true; err ? reject(err) : resolve(); };
    const pump = () => {
      while (!cancelled && active < CONCURRENCY && queue.length) {
        const d = queue.pop();
        active++;
        processDir(d, queue).then(() => { active--; tick(); }, (e) => { active--; finish(e); });
      }
    };
    const tick = () => { if ((cancelled || !queue.length) && active === 0) finish(); else pump(); };
    pump(); tick();
  });
}

/** Windows 下 pagefile.sys 等被系统占用的文件无法 stat，用 PowerShell 取大小 */
function psSizes(paths) {
  return new Promise((resolve) => {
    if (process.platform !== 'win32' || !paths.length) return resolve([]);
    const list = paths.map((p) => "'" + p.replace(/'/g, "''") + "'").join(',');
    const script = `$ErrorActionPreference='SilentlyContinue';[Console]::OutputEncoding=[Text.Encoding]::UTF8;@(${list})|%{ $i=Get-Item -LiteralPath $_ -Force; if($i){ '{0}|{1}|{2}' -f $i.FullName,$i.Length,([DateTimeOffset]$i.LastWriteTimeUtc).ToUnixTimeMilliseconds() } }`;
    const enc = Buffer.from(script, 'utf16le').toString('base64');
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', enc], { windowsHide: true, timeout: 30000, maxBuffer: 4 << 20 }, (err, out) => {
      if (err || !out) return resolve([]);
      resolve(out.split(/\r?\n/).filter(Boolean).map((l) => { const [p, s, t] = l.split('|'); return [p, Number(s) || 0, Number(t) || 0]; }));
    });
  });
}

(async () => {
  const t0 = Date.now();
  const timer = setInterval(() => {
    parentPort.postMessage({ type: 'progress', files, bytes, dirs, denied, current });
  }, 200);
  try {
    await walk();
    if (!cancelled && statFailed.length) {
      for (const [p, s, t] of await psSizes(statFailed)) addFile(p, s, t);
    }
    clearInterval(timer);
    parentPort.postMessage({
      type: 'done', cancelled,
      del: heaps.del.sorted(), keep: heaps.keep.sorted(),
      totals, byRule, files, bytes, dirs, denied, deniedSamples,
      elapsed: Date.now() - t0
    });
  } catch (e) {
    clearInterval(timer);
    parentPort.postMessage({ type: 'error', message: String(e && e.message || e) });
  }
})();

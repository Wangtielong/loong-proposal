#!/usr/bin/env node
// =====================================================================================================
// nb3_gen.mjs — Zero-Dependency Nano Banana 3 (`gemini-nano-banana-3`) Image Generation Runner
// Vendor-neutral: speaks standard Google Gemini API (`generateContent`), supporting:
//   1. Official Google AI Studio (`GEMINI_API_KEY`)
//   2. Any user-configured Gemini-compatible relay (`GEMINI_BASE_URL` + `GEMINI_API_KEY` or `NB3_BASE_URL` + `NB3_API_KEY`)
// Reads keys from: process.env -> ./.env -> ~/.config/loong-proposal/.env
// NEVER logs or exposes API keys.
//
// Single:
//   node scripts/nb3_gen.mjs --prompt "..." --out assets/refs/sofa.png --size 4:3 --res 2K --think high [--ref base.png]
// Batch:
//   node scripts/nb3_gen.mjs renders_nb3/nb3_day_jobs.json [--force] [--dry-run]
// =====================================================================================================
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

function loadEnvVal(name) {
  if (process.env[name]?.trim()) return process.env[name].trim();
  const files = [
    path.resolve('.env'),
    path.join(os.homedir(), '.config/loong-proposal/.env'),
  ];
  const re = new RegExp(`^\\s*${name}\\s*=\\s*(.+)\\s*$`, 'm');
  for (const f of files) {
    if (!fs.existsSync(f)) continue;
    const m = fs.readFileSync(f, 'utf8').match(re);
    if (m) return m[1].trim().replace(/^['"]|['"]$/g, '');
  }
  return '';
}

const API_BASE = (loadEnvVal('GEMINI_BASE_URL') || loadEnvVal('NB3_BASE_URL') || 'https://generativelanguage.googleapis.com/v1beta').replace(/\/+$/, '');
const API_KEY = loadEnvVal('GEMINI_API_KEY') || loadEnvVal('NB3_API_KEY');

const MODELS = {
  nb3: 'gemini-nano-banana-3',
  'nb2.1': 'gemini-nano-banana-2.1',
  nbpro: 'gemini-3-pro-image-preview',
};

function resolveModelId(m) {
  if (!m || m === 'nb3') return MODELS.nb3;
  if (/lite/i.test(m)) throw new Error(`禁止使用 Lite 模型 (${m})，建筑空间透视与材质要求使用 Nano Banana 3 (nb3)。`);
  return MODELS[m] || m;
}

function guessMime(p) {
  const c = p.split('?')[0].toLowerCase();
  if (c.endsWith('.jpg') || c.endsWith('.jpeg')) return 'image/jpeg';
  if (c.endsWith('.webp')) return 'image/webp';
  return 'image/png';
}

async function buildGeminiPayload(job, loadRefs = true) {
  const parts = [{ text: job.prompt }];
  const refs = [].concat(job.ref || []);
  for (const ref of refs) {
    if (!loadRefs) {
      parts.push({ inlineData: { mimeType: guessMime(ref), data: `<ref:${ref}>` } });
      continue;
    }
    if (/^https?:\/\//i.test(ref)) {
      const r = await fetch(ref);
      if (!r.ok) throw new Error(`下载参考图失败 (${r.status}): ${ref}`);
      const buf = Buffer.from(await r.arrayBuffer());
      parts.push({ inlineData: { mimeType: (r.headers.get('content-type') || guessMime(ref)).split(';')[0], data: buf.toString('base64') } });
    } else {
      const fp = path.resolve(ref);
      if (!fs.existsSync(fp)) throw new Error(`找不到本地参考图: ${fp}`);
      parts.push({ inlineData: { mimeType: guessMime(fp), data: fs.readFileSync(fp).toString('base64') } });
    }
  }
  const imageConfig = {};
  if (job.size && job.size !== 'auto') imageConfig.aspectRatio = job.size;
  imageConfig.imageSize = job.res || '2K';
  if (job.background) imageConfig.background = job.background;

  const generationConfig = { responseModalities: ['TEXT', 'IMAGE'], imageConfig };
  const th = String(job.think || 'high').toUpperCase();
  if (['MINIMAL', 'MEDIUM', 'HIGH'].includes(th)) {
    generationConfig.thinkingConfig = { thinkingLevel: th };
  }
  return { contents: [{ role: 'user', parts }], generationConfig };
}

async function generateImage(job) {
  if (!API_KEY) {
    throw new Error('未检测到 GEMINI_API_KEY / NB3_API_KEY。请先按 docs/nano-banana-setup.md 在 ~/.config/loong-proposal/.env 中配置，或改用零代码网页端手动生图模式。');
  }
  const modelId = resolveModelId(job.model);
  const payload = await buildGeminiPayload(job, true);
  const res = await fetch(`${API_BASE}/models/${encodeURIComponent(modelId)}:generateContent`, {
    method: 'POST',
    headers: { 'x-goog-api-key': API_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const text = await res.text();
  let data = null;
  try { data = JSON.parse(text); } catch {}
  if (!res.ok) {
    const msg = data?.error ? JSON.stringify(data.error) : text.slice(0, 500);
    throw new Error(`Gemini API 调用失败 (${res.status}): ${msg}`);
  }
  for (const cand of data?.candidates || []) {
    for (const part of cand?.content?.parts || []) {
      const inl = part.inlineData || part.inline_data;
      if (inl?.data) return Buffer.from(inl.data, 'base64');
    }
  }
  throw new Error(`API 未返回图像数据 (finishReason=${data?.candidates?.[0]?.finishReason || 'unknown'})`);
}

async function runOne(job, { force = false, dryRun = false } = {}) {
  const outAbs = path.resolve(job.out);
  if (!force && fs.existsSync(outAbs) && fs.statSync(outAbs).size > 1024) {
    console.log(`⏭️ 已存在，跳过: ${job.out}（如需重绘请加 --force）`);
    return;
  }
  if (dryRun) {
    const preview = await buildGeminiPayload(job, false);
    console.log(`[DRY-RUN] -> ${job.out} (${job.size || '16:9'}, ${job.res || '2K'}, refs=${(job.ref || []).length})`);
    console.log(JSON.stringify(preview, null, 2).slice(0, 600) + '\n...');
    return;
  }
  console.log(`🎨 正在生成: ${job.out} (${resolveModelId(job.model)} · ${job.size || '16:9'} · ${job.res || '2K'} · refs=${(job.ref || []).length})...`);
  const buf = await generateImage(job);
  fs.mkdirSync(path.dirname(outAbs), { recursive: true });
  fs.writeFileSync(outAbs, buf);
  console.log(`✅ 完成: ${job.out} (${(buf.length / 1024).toFixed(0)} KB)`);
}

const argv = process.argv.slice(2);
if (!argv.length || argv.includes('--help')) {
  console.log('用法:\n  单张: node scripts/nb3_gen.mjs --prompt "..." --out out.jpg [--size 16:9] [--res 2K] [--think high] [--ref a.png]\n  批量: node scripts/nb3_gen.mjs renders_nb3/nb3_day_jobs.json [--force] [--dry-run]');
  process.exit(0);
}

const force = argv.includes('--force');
const dryRun = argv.includes('--dry-run');
const jsonFile = argv.find(a => !a.startsWith('--') && a.endsWith('.json'));

if (jsonFile) {
  const jobs = JSON.parse(fs.readFileSync(path.resolve(jsonFile), 'utf8'));
  let idx = 0;
  const workers = Array.from({ length: Math.min(2, jobs.length) }, async () => {
    while (idx < jobs.length) {
      const j = jobs[idx++];
      await runOne(j, { force, dryRun });
    }
  });
  await Promise.all(workers);
} else {
  const job = { model: 'nb3', size: '16:9', res: '2K', think: 'high', ref: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--prompt') job.prompt = argv[++i];
    else if (a === '--out') job.out = argv[++i];
    else if (a === '--model') job.model = argv[++i];
    else if (a === '--size') job.size = argv[++i];
    else if (a === '--res') job.res = argv[++i];
    else if (a === '--think') job.think = argv[++i];
    else if (a === '--background') job.background = argv[++i];
    else if (a === '--ref') job.ref.push(argv[++i]);
  }
  if (!job.prompt || !job.out) {
    console.error('❌ 单张模式必须提供 --prompt 和 --out 参数');
    process.exit(2);
  }
  await runOne(job, { force, dryRun });
}

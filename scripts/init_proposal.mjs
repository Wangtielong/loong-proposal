#!/usr/bin/env node
// =====================================================================================================
// init_proposal.mjs — Non-destructively mounts the frozen Loong Proposal engine onto a cad-to-3d project
// Usage: node <skillDir>/scripts/init_proposal.mjs <targetWhiteModelProjectDir>
// =====================================================================================================
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const skillDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tplDir = path.join(skillDir, 'templates');
const projectDir = path.resolve(process.argv[2] || '.');

if (!fs.existsSync(path.join(projectDir, 'data/white.json'))) {
  console.error(`❌ 目标目录 ${projectDir} 下未找到 data/white.json！`);
  console.error('请先确认白模项目路径（由 cad-to-3d 生成的文件夹）。');
  process.exit(2);
}

function copyDir(src, dst, { overwrite = true } = {}) {
  fs.mkdirSync(dst, { recursive: true });
  for (const ent of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, ent.name), d = path.join(dst, ent.name);
    if (ent.isDirectory()) copyDir(s, d, { overwrite });
    else if (overwrite || !fs.existsSync(d)) fs.copyFileSync(s, d);
  }
}

// 1. Copy frozen proposal.html, upgraded js/ engine, and css/ (preserves user's original index.html and data/white.json!)
fs.copyFileSync(path.join(tplDir, 'proposal.html'), path.join(projectDir, 'proposal.html'));
copyDir(path.join(tplDir, 'css'), path.join(projectDir, 'css'), { overwrite: true });
copyDir(path.join(tplDir, 'js'), path.join(projectDir, 'js'), { overwrite: true });

// 2. Ensure asset & output directories exist (and ensure empty debug/cad_<F>.json fallback so static servers never log 404)
for (const sub of ['docs', 'assets/cover_mood', 'assets/refs', 'renders_nb3', 'debug']) {
  fs.mkdirSync(path.join(projectDir, sub), { recursive: true });
}
try {
  const w = JSON.parse(fs.readFileSync(path.join(projectDir, 'data/white.json'), 'utf8'));
  for (const fk of Object.keys(w.floors || {})) {
    const cf = path.join(projectDir, `debug/cad_${fk}.json`);
    if (!fs.existsSync(cf)) fs.writeFileSync(cf, '{"layers":{}}\n');
  }
} catch {}

// 3. Copy structured proposal-brief.md template if not already created
const briefDst = path.join(projectDir, 'docs/proposal-brief.md');
if (!fs.existsSync(briefDst)) {
  fs.copyFileSync(path.join(tplDir, 'proposal-brief.template.md'), briefDst);
}

// 4. Ensure .gitignore protects .env so beginner API keys are NEVER committed!
const giPath = path.join(projectDir, '.gitignore');
const giNeed = ['.env', '.env.*', '_raw/'];
let gi = fs.existsSync(giPath) ? fs.readFileSync(giPath, 'utf8') : '';
let changed = false;
for (const item of giNeed) {
  if (!gi.split(/\r?\n/).includes(item)) {
    gi = gi.replace(/\s*$/, '\n') + item + '\n';
    changed = true;
  }
}
if (changed) fs.writeFileSync(giPath, gi.trimStart());

console.log(`✅ Loong Proposal 冻结提案渲染壳已无损挂载至：${projectDir}`);
console.log(`   - 网页提案入口 : ${path.join(projectDir, 'proposal.html')}（原白模 index.html 与 data/white.json 完好保留）`);
console.log(`   - 提案总纲模板 : ${briefDst}`);
console.log(`   - 下一步：先与业主/设计师完成多轮追问并填完 docs/proposal-brief.md，切勿跳过追问直接写 proposal.json！`);

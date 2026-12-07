/* 把项目级 .codebuddy/mcp.json 合并到 CodeBuddy 用户级 MCP 配置（幂等，不覆盖其它 server） */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = path.join(root, '.codebuddy', 'mcp.json');
const home = process.env.USERPROFILE || process.env.HOME || os.homedir();
const targetDir = path.join(home, '.codebuddy');
const target = path.join(targetDir, 'mcp.json');
const checkOnly = process.argv.includes('--check');

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')); // 容忍 Windows 编辑器写入的 BOM
}

const project = readJson(source);
const entries = Object.entries(project.mcpServers || {});
if (!entries.length) {
  console.error('项目配置源没有 mcpServers，跳过');
  process.exit(1);
}

let user = { mcpServers: {} };
if (fs.existsSync(target)) user = readJson(target);
user.mcpServers = user.mcpServers || {};

const changes = [];
for (const [name, cfg] of entries) {
  if (JSON.stringify(user.mcpServers[name]) === JSON.stringify(cfg)) continue;
  changes.push({ name, cfg, existed: !!user.mcpServers[name] });
}

if (checkOnly) {
  console.log('目标配置: ' + target);
  console.log('待合并: ' + (changes.length ? changes.map(c => c.name + (c.existed ? '(更新)' : '(新增)')).join(', ') : '无，已是最新'));
  process.exit(0);
}

if (!changes.length) {
  console.log('已是最新，无需改动: ' + target);
} else {
  fs.mkdirSync(targetDir, { recursive: true });
  if (fs.existsSync(target)) fs.copyFileSync(target, target + '.bak.' + Date.now());
  for (const c of changes) user.mcpServers[c.name] = c.cfg;
  fs.writeFileSync(target, JSON.stringify(user, null, 2) + '\n');
  console.log('已合并 ' + changes.map(c => c.name).join(', ') + ' -> ' + target);
  console.log('其它 server 保留: ' + Object.keys(user.mcpServers).filter(n => !project.mcpServers[n]).join(', '));
}
console.log('接下来在 IDE「我的 MCP」确认连接状态，必要时点「连接」或重载会话。');

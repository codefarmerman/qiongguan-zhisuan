#!/usr/bin/env node
/**
 * 跨平台运行 Python 脚本：依次尝试 python3、python、py（Windows 启动器）。
 * 用法：node scripts/py.js <脚本路径> [参数...]
 */
const { spawnSync } = require('child_process');
const args = process.argv.slice(2);
const candidates = process.platform === 'win32' ? ['python', 'py', 'python3'] : ['python3', 'python'];
for (const cmd of candidates) {
  const probe = spawnSync(cmd, ['--version'], { encoding: 'utf-8' });
  if (probe.status === 0 && /Python 3/.test(`${probe.stdout}${probe.stderr}`)) {
    const r = spawnSync(cmd, args, { stdio: 'inherit', env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' } });
    process.exit(r.status === null ? 1 : r.status);
  }
}
console.error('未找到 Python 3，请先安装 Python 3.10 及以上版本。');
process.exit(1);

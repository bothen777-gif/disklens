// 用原生 makensis 编译 installer/installer.nsi（不依赖 wine），并打一个免安装 zip
const { execFileSync } = require('child_process');
const path = require('path');
const fs = require('fs');
const root = path.join(__dirname, '..');
const { version } = require('../package.json');
const src = path.join(root, 'dist', 'win-unpacked');
if (!fs.existsSync(src)) throw new Error('先运行 electron-builder --win --dir');
const out = path.join(root, 'dist', `DiskLens-Setup-${version}.exe`);
let makensis = 'makensis';
if (process.platform === 'win32') {
  const cands = ['C:\\Program Files (x86)\\NSIS\\makensis.exe', 'C:\\Program Files\\NSIS\\makensis.exe'];
  makensis = cands.find((c) => fs.existsSync(c)) || 'makensis.exe';
}
execFileSync(makensis, ['-V2', '-INPUTCHARSET', 'UTF8', `-DVERSION=${version}`, `-DSRCDIR=${src}`, `-DOUTFILE=${out}`, 'installer.nsi'],
  { cwd: path.join(root, 'installer'), stdio: 'inherit' });
console.log('安装程序：', out);

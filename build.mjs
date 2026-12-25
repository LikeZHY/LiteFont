#!/usr/bin/env node
// LiteFont 零依赖打包脚本: 规范化换行符 -> (可选)编译 Zygisk arm64-v8a.so -> 生成可刷入 Zip + SHA256
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const MODULE_DIR = path.join(ROOT, 'module');
const DIST_DIR = path.join(ROOT, 'dist');

// 读取版本号
const propText = fs.readFileSync(path.join(MODULE_DIR, 'module.prop'), 'utf8');
const version = (propText.match(/^version=(.+)$/m)?.[1] || 'v1.0.0').trim();
const outZip = path.join(DIST_DIR, `LiteFont_${version}.zip`);

// 1. 若设置了 ANDROID_NDK_HOME，则重新编译 arm64-v8a.so
const ndkHome = process.env.ANDROID_NDK_HOME;
if (ndkHome) {
  const isWin = process.platform === 'win32';
  const hostTag = isWin ? 'windows-x86_64' : process.platform === 'darwin' ? 'darwin-x86_64' : 'linux-x86_64';
  const clang = path.join(
    ndkHome,
    'toolchains', 'llvm', 'prebuilt', hostTag, 'bin',
    isWin ? 'clang++.exe' : 'aarch64-linux-android30-clang++',
  );
  if (fs.existsSync(clang)) {
    const outSo = path.join(MODULE_DIR, 'zygisk', 'arm64-v8a.so');
    fs.mkdirSync(path.dirname(outSo), { recursive: true });
    console.log('[*] 编译 zygisk/arm64-v8a.so ...');
    const targetArgs = isWin ? ['--target=aarch64-linux-android30'] : [];
    execFileSync(clang, [
      ...targetArgs,
      '-shared', '-fPIC', '-Os', '-std=c++17',
      '-nostdlib++',
      '-fno-exceptions', '-fno-rtti', '-fno-threadsafe-statics',
      '-fvisibility=hidden', '-fvisibility-inlines-hidden',
      '-ffunction-sections', '-fdata-sections',
      '-Wall', '-Wextra',
      '-Wl,--as-needed', '-Wl,--gc-sections', '-Wl,--strip-all', '-Wl,-z,max-page-size=16384',
      path.join(ROOT, 'native', 'src', 'litefont.cpp'),
      '-llog', '-o', outSo,
    ], { stdio: 'inherit' });
  }
}

// 2. 校验 zygisk/arm64-v8a.so 存在
const soPath = path.join(MODULE_DIR, 'zygisk', 'arm64-v8a.so');
if (!fs.existsSync(soPath)) {
  console.error('[✗] 缺少 module/zygisk/arm64-v8a.so，请设置 ANDROID_NDK_HOME 后重新编译');
  process.exit(1);
}

// 3. 使用 Python zipfile 打包（保证 POSIX 路径分隔符、规范 LF 换行与脚本执行位）
fs.mkdirSync(DIST_DIR, { recursive: true });
const pyPack = `
import os, zipfile

module_dir = ${JSON.stringify(MODULE_DIR)}
out_zip = ${JSON.stringify(outZip)}
text_exts = ('.sh', '.awk', '.prop', '.html', '.css', '.js', '.keep')
exec_files = ('apply.sh', 'action.sh', 'uninstall.sh', 'META-INF/com/google/android/update-binary')

with zipfile.ZipFile(out_zip, 'w', compression=zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
    for root, dirs, files in os.walk(module_dir):
        dirs.sort()
        files.sort()
        for f in files:
            full = os.path.join(root, f)
            rel = os.path.relpath(full, module_dir).replace(os.sep, '/')
            with open(full, 'rb') as fp:
                data = fp.read()
            if rel.endswith(text_exts) or rel.endswith('update-binary') or rel.endswith('updater-script'):
                data = data.replace(b'\\r\\n', b'\\n')
            zi = zipfile.ZipInfo(rel, date_time=(2026, 12, 22, 0, 0, 0))
            zi.compress_type = zipfile.ZIP_DEFLATED
            mode = 0o755 if rel in exec_files else 0o644
            zi.external_attr = (mode & 0xFFFF) << 16
            zf.writestr(zi, data)
print('PACKED_OK')
`;
execFileSync('python', ['-c', pyPack], { stdio: 'inherit' });

// 4. 生成 SHA256
const buf = fs.readFileSync(outZip);
const sha = createHash('sha256').update(buf).digest('hex');
const shaPath = `${outZip}.sha256`;
fs.writeFileSync(shaPath, `${sha}  ${path.basename(outZip)}\n`, 'utf8');

console.log(`[✓] 产物: ${outZip} (${(buf.length / 1024).toFixed(1)} KB)`);
console.log(`[✓] SHA256: ${sha}`);

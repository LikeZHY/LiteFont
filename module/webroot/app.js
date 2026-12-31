// LiteFont Material You WebUI — 零框架原生交互脚本
(() => {
  'use strict';

  const MODDIR = '/data/adb/modules/LiteFont';
  const FONTS_DIR = `${MODDIR}/FONTS`;
  const CONFIG_FILE = `${FONTS_DIR}/config.env`;
  const WEIGHTS = [
    [100, 'Thin · 淡体'],
    [200, 'ExtraLight · 特细'],
    [300, 'Light · 细体'],
    [400, 'Regular · 标准'],
    [500, 'Medium · 适中'],
    [600, 'SemiBold · 次粗'],
    [700, 'Bold · 粗体'],
    [800, 'ExtraBold · 特粗'],
    [900, 'Black · 浓体'],
  ];

  const SLOT_META = {
    main:  { label: '主字体', empty: '未设置 · 完整映射简繁与默认英文（绝不裁剪）' },
    en:    { label: '独立英文 & 数字', empty: '留空 · 完整跟随主字体' },
    mono:  { label: '等宽字体', empty: '留空 · 使用系统原生 DroidSansMono' },
    emoji: { label: 'Emoji 表情', empty: '留空 · 使用系统原生 NotoColorEmoji' },
  };

  const state = {
    isMock: typeof window.ksu === 'undefined',
    dirty: false,
    activeTab: 'config',
    slots: { main: null, en: null, mono: null, emoji: null },
    slotHeaders: { main: '', en: '', mono: '', emoji: '' },
    fontMeta: { main: null, en: null, mono: null, emoji: null },
    lastApplied: '',
    version: 'v1.0.8',
    zygisk: { ok: false, text: '未检测到 Zygisk' },
    mount: { ok: false, type: 'standard', isVfs: false, text: '未知挂载' },
    umountActive: false,
    config: {
      WGHT_MODE: 0,
      WGHT_MIN: 100,
      WGHT_MAX: 900,
      WGHT_OFFSET: 0,
      WGHT_MAP: { 100: 100, 200: 200, 300: 300, 400: 400, 500: 500, 600: 600, 700: 700, 800: 800, 900: 900 },
      PATCH_FALLBACK: 0,
      PATCH_OPSANS: 1,
      PATCH_ROBOTO: 0,
    },
    preview: {
      source: 'selected', // 'selected' | 'system'
      loadedSig: '',
      loading: false,
      error: '',
      loadedSlots: { main: false, en: false, mono: false, emoji: false },
      rev: 0,
    },
    picker: {
      slot: 'main',
      dir: '/sdcard',
      entries: [],
      seq: 0,
    },
  };

  const PREVIEW_FAMILIES = {
    main: 'LFPreviewMain',
    en: 'LFPreviewEn',
    mono: 'LFPreviewMono',
    emoji: 'LFPreviewEmoji',
  };
  const registeredPreviewFaces = [];

  // ---------- KernelSU exec 封装 ----------
  let cbSeq = 0;

  function shellQuote(str) {
    return `'${String(str).replace(/'/g, `'\\''`)}'`;
  }

  function exec(cmd) {
    if (state.isMock) {
      return mockExec(cmd);
    }
    return new Promise((resolve) => {
      const cbName = `__lf_cb_${Date.now()}_${++cbSeq}`;
      window[cbName] = (errno, stdout, stderr) => {
        delete window[cbName];
        resolve({ errno: Number(errno) || 0, stdout: String(stdout || ''), stderr: String(stderr || '') });
      };
      try {
        window.ksu.exec(cmd, '{}', cbName);
      } catch (e) {
        delete window[cbName];
        resolve({ errno: 1, stdout: '', stderr: String(e) });
      }
    });
  }

  function mockExec(cmd) {
    if (cmd.includes('__LF_STATUS__')) {
      return Promise.resolve({
        errno: 0,
        stdout: [
          'VERSION=v1.0.8',
          'ZYGISK=builtin',
          'SO_OK=1',
          'MOUNT=nomount',
          'IS_VFS=1',
          'UMOUNT=0',
          'LAST_APPLIED=2026-12-31 18:30:00',
          'SLOT_main=20093424:1798160000',
          'SLOT_en=0:0',
          'SLOT_mono=0:0',
          'SLOT_emoji=0:0',
          'CONFIG_BEGIN',
          'WGHT_MODE=0',
          'WGHT_MIN=100',
          'WGHT_MAX=900',
          'WGHT_OFFSET=0',
          'PATCH_FALLBACK=0',
          'PATCH_OPSANS=1',
          'PATCH_ROBOTO=0',
          'CONFIG_END',
        ].join('\n'),
        stderr: '',
      });
    }
    if (cmd.includes('__LF_LIST__')) {
      return Promise.resolve({
        errno: 0,
        stdout: 'D|0|Fonts\nF|14820352|MiSans-VF.ttf\nF|22775460|OPPO-Sans-4.ttf\nF|278120|JetBrainsMono-Regular.ttf',
        stderr: '',
      });
    }
    if (cmd.includes('apply.sh')) {
      return Promise.resolve({
        errno: 0,
        stdout: '=== LiteFont 开始应用 ===\n[*] 应用全局主字体 (完整中英统一映射，零裁剪)...\n[✓] 已安装: SysSans-Hans-Regular.ttf\n[✓] 已安装: SysFont-Regular.ttf\n[*] 零 XML 覆写模式: 完整保留系统原生字体配置\n=== LiteFont 应用完成，重启手机后完全生效 ===',
        stderr: '',
      });
    }
    return Promise.resolve({ errno: 0, stdout: '', stderr: '' });
  }

  // ---------- 工具函数 ----------
  const $ = (id) => document.getElementById(id);

  function fmtSize(bytes) {
    const n = Number(bytes) || 0;
    if (n <= 0) return '';
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
    const mb = n / (1024 * 1024);
    return `${mb >= 10 ? mb.toFixed(1) : mb.toFixed(2)} MB`;
  }

  let toastTimer = null;
  function showToast(msg) {
    const el = $('toast');
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.add('hidden'), 2400);
  }

  function serializeMap(m) {
    return WEIGHTS.map(([w]) => `${w}:${m[w] ?? w}`).join(',');
  }

  function parseMap(str) {
    const out = {};
    WEIGHTS.forEach(([w]) => { out[w] = w; });
    String(str || '').split(',').forEach((p) => {
      const [k, v] = p.split(':').map((x) => parseInt(x, 10));
      if (k >= 100 && k <= 900 && v >= 1 && v <= 1000) out[k] = v;
    });
    return out;
  }

  // ---------- SFNT 字体头部极速元数据解析 (按块 lseek 读取，零大文件内存占用) ----------
  function b64ToBytes(b64) {
    try {
      const bin = atob(String(b64 || '').trim());
      const out = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
      return out;
    } catch (_) {
      return new Uint8Array(0);
    }
  }

  function parseNameTable(bytes) {
    if (bytes.byteLength < 6) return '';
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const count = dv.getUint16(2, false);
    const strOff = dv.getUint16(4, false);
    const decUtf16 = typeof TextDecoder !== 'undefined' ? new TextDecoder('utf-16be') : null;
    let best = '';
    let bestScore = -1;

    for (let i = 0; i < count && 6 + (i + 1) * 12 <= dv.byteLength; i++) {
      const p = 6 + i * 12;
      const pid = dv.getUint16(p, false);
      const lid = dv.getUint16(p + 4, false);
      const nid = dv.getUint16(p + 6, false);
      const len = dv.getUint16(p + 8, false);
      const off = dv.getUint16(p + 10, false);
      if (nid !== 16 && nid !== 1 && nid !== 4) continue;
      if (len === 0 || strOff + off + len > dv.byteLength) continue;

      let idWeight = nid === 16 ? 30 : nid === 1 ? 20 : 10;
      let langWeight = 0;
      if (pid === 3 || pid === 0) {
        if (lid === 0x0804) langWeight = 9;
        else if (lid === 0x0404 || lid === 0x0c04) langWeight = 7;
        else if (lid === 0x0409 || pid === 0) langWeight = 5;
        else langWeight = 2;
      } else if (pid === 1) {
        langWeight = 3;
      } else {
        continue;
      }
      const score = idWeight + langWeight;
      if (score <= bestScore) continue;

      const raw = bytes.subarray(strOff + off, strOff + off + len);
      let text = '';
      if (pid === 3 || pid === 0) {
        if (decUtf16) text = decUtf16.decode(raw);
      } else {
        for (let j = 0; j < raw.length; j++) text += String.fromCharCode(raw[j]);
      }
      text = text.replace(/[\x00-\x1f]/g, '').trim();
      if (text) {
        best = text;
        bestScore = score;
      }
    }
    return best;
  }

  let inspectSeq = 0;
  async function inspectSlotFonts() {
    const mySeq = ++inspectSeq;
    if (state.isMock || window.__LF_MOCK_META__) {
      const m = window.__LF_MOCK_META__ || {
        name: 'MiSans VF',
        isTtc: false,
        wght: { min: 150, def: 330, max: 700 },
        hheaRatio: 1.326,
      };
      state.fontMeta.main = state.slots.main
        ? { sig: `${state.slots.main.size}:${state.slots.main.mtime}`, ...m }
        : null;
      renderAll();
      return;
    }

    const plans = [];
    const cmdParts = [];

    for (const slot of ['main', 'en', 'mono', 'emoji']) {
      const info = state.slots[slot];
      if (!info) {
        state.fontMeta[slot] = null;
        continue;
      }
      const sig = `${info.size}:${info.mtime}`;
      if (state.fontMeta[slot] && state.fontMeta[slot].sig === sig) continue;

      const hdr = b64ToBytes(state.slotHeaders[slot]);
      if (hdr.byteLength < 12) continue;
      const dv = new DataView(hdr.buffer, hdr.byteOffset, hdr.byteLength);
      const sfnt = dv.getUint32(0, false);

      if (sfnt === 0x74746366) {
        state.fontMeta[slot] = { sig, isTtc: true, name: '', wght: null, hheaRatio: 0 };
        continue;
      }
      if (sfnt !== 0x00010000 && sfnt !== 0x4f54544f && sfnt !== 0x74727565) {
        state.fontMeta[slot] = { sig, isTtc: false, invalid: true, name: '', wght: null, hheaRatio: 0 };
        continue;
      }

      const numTables = Math.min(dv.getUint16(4, false), Math.floor((hdr.byteLength - 12) / 16));
      const tables = {};
      for (let i = 0; i < numTables; i++) {
        const p = 12 + i * 16;
        const tag = String.fromCharCode(dv.getUint8(p), dv.getUint8(p + 1), dv.getUint8(p + 2), dv.getUint8(p + 3));
        if (tag === 'head' || tag === 'hhea' || tag === 'fvar' || tag === 'name') {
          tables[tag] = { off: dv.getUint32(p + 8, false), len: dv.getUint32(p + 12, false) };
        }
      }

      const fpath = shellQuote(`${FONTS_DIR}/${slot}.ttf`);
      const caps = { head: 64, hhea: 48, fvar: 512, name: 16384 };
      const reqs = {};
      for (const tag of ['head', 'hhea', 'fvar', 'name']) {
        if (!tables[tag] || tables[tag].len === 0) continue;
        const off = tables[tag].off;
        const capLen = Math.min(tables[tag].len, caps[tag]);
        const blk = Math.floor(off / 4096);
        const subOff = off % 4096;
        const cnt = Math.max(1, Math.ceil((subOff + capLen) / 4096));
        reqs[tag] = { subOff, capLen };
        cmdParts.push(`echo "__SLICE_${slot}_${tag}__"`);
        cmdParts.push(`dd if=${fpath} bs=4096 skip=${blk} count=${cnt} 2>/dev/null | base64 | tr -d '\\r\\n '`);
        cmdParts.push('echo ""');
      }
      plans.push({ slot, sig, reqs });
    }

    if (plans.length === 0) {
      renderAll();
      return;
    }

    const res = await exec(cmdParts.join('\n'));
    if (mySeq !== inspectSeq) return;

    const slices = {};
    let curKey = '';
    for (const raw of res.stdout.split(/\r?\n/)) {
      const line = raw.trim();
      if (!line) continue;
      if (line.startsWith('__SLICE_') && line.endsWith('__')) {
        curKey = line.slice(8, -2);
        slices[curKey] = '';
      } else if (curKey) {
        slices[curKey] += line;
      }
    }

    for (const plan of plans) {
      const getTbl = (tag) => {
        const r = plan.reqs[tag];
        if (!r) return null;
        const buf = b64ToBytes(slices[`${plan.slot}_${tag}`] || '');
        if (buf.byteLength <= r.subOff) return null;
        return buf.subarray(r.subOff, Math.min(buf.byteLength, r.subOff + r.capLen));
      };

      let upm = 0;
      let hheaRatio = 0;
      let wght = null;
      let name = '';

      const headBuf = getTbl('head');
      if (headBuf && headBuf.byteLength >= 20) {
        upm = new DataView(headBuf.buffer, headBuf.byteOffset, headBuf.byteLength).getUint16(18, false);
      }
      const hheaBuf = getTbl('hhea');
      if (hheaBuf && hheaBuf.byteLength >= 10 && upm > 0) {
        const hdv = new DataView(hheaBuf.buffer, hheaBuf.byteOffset, hheaBuf.byteLength);
        const asc = hdv.getInt16(4, false);
        const desc = hdv.getInt16(6, false);
        const lg = hdv.getInt16(8, false);
        hheaRatio = (asc - desc + Math.max(0, lg)) / upm;
      }
      const fvarBuf = getTbl('fvar');
      if (fvarBuf && fvarBuf.byteLength >= 16) {
        const fdv = new DataView(fvarBuf.buffer, fvarBuf.byteOffset, fvarBuf.byteLength);
        const axOff = fdv.getUint16(4, false);
        const axCnt = fdv.getUint16(8, false);
        const axSz = fdv.getUint16(10, false);
        if (axSz >= 20) {
          for (let i = 0; i < axCnt && axOff + (i + 1) * axSz <= fdv.byteLength; i++) {
            const p = axOff + i * axSz;
            const t = String.fromCharCode(fdv.getUint8(p), fdv.getUint8(p + 1), fdv.getUint8(p + 2), fdv.getUint8(p + 3));
            if (t === 'wght') {
              wght = {
                min: Math.round(fdv.getInt32(p + 4, false) / 65536),
                def: Math.round(fdv.getInt32(p + 8, false) / 65536),
                max: Math.round(fdv.getInt32(p + 12, false) / 65536),
              };
              break;
            }
          }
        }
      }
      const nameBuf = getTbl('name');
      if (nameBuf) name = parseNameTable(nameBuf);

      state.fontMeta[plan.slot] = { sig: plan.sig, isTtc: false, name, wght, hheaRatio };
    }
    renderAll();
  }

  // ---------- 读取设备状态 ----------
  async function loadStatus() {
    const cmd = `
echo "__LF_STATUS__"
VER=$(grep -m1 '^version=' ${shellQuote(MODDIR + '/module.prop')} 2>/dev/null | cut -d= -f2-)
echo "VERSION=\${VER:-v1.0.0}"
Z="none"
if [ -f /data/adb/ksu/.builtin_zygisk ]; then Z="builtin"
elif [ -d /data/adb/modules/zygisksu ] && [ ! -f /data/adb/modules/zygisksu/disable ]; then Z="zygisknext"
elif [ -d /data/adb/modules/rezygisk ] && [ ! -f /data/adb/modules/rezygisk/disable ]; then Z="rezygisk"
elif [ -d /data/adb/modules/neozygisk ] && [ ! -f /data/adb/modules/neozygisk/disable ]; then Z="neozygisk"
elif [ -f /data/adb/magisk.db ]; then Z="magisk"
fi
echo "ZYGISK=$Z"
[ -f ${shellQuote(MODDIR + '/zygisk/arm64-v8a.so')} ] && echo "SO_OK=1" || echo "SO_OK=0"
M="standard"
if [ -L /data/adb/metamodule ]; then
  M=$(basename "$(readlink -f /data/adb/metamodule 2>/dev/null)")
elif [ -d /data/adb/modules/nomount ] && [ ! -f /data/adb/modules/nomount/disable ]; then
  M="nomount"
fi
echo "MOUNT=$M"
IS_VFS=0
if [ "$M" = "nomount" ]; then
  IS_VFS=1
elif [ "$M" = "hybrid_mount" ] && grep -q 'OverlayFS: 0.*Magic Mount: 0' /data/adb/modules/hybrid_mount/module.prop 2>/dev/null; then
  IS_VFS=1
fi
echo "IS_VFS=$IS_VFS"
UM=0
if command -v ksud >/dev/null 2>&1 && ksud feature list 2>/dev/null | grep -qE 'ENABLED.*kernel_umount'; then
  UM=1
elif [ "$(cat /data/adb/zygisksu/denylist_enforce 2>/dev/null)" = "1" ] || [ "$(cat /data/adb/zygisksu/denylist_enforce 2>/dev/null)" = "2" ]; then
  UM=1
elif { [ -d /data/adb/modules/zygisk_shamiko ] && [ ! -f /data/adb/modules/zygisk_shamiko/disable ]; } || { [ -d /data/adb/modules/nohello ] && [ ! -f /data/adb/modules/nohello/disable ]; }; then
  UM=1
fi
echo "UMOUNT=$UM"
LAST=$(cat ${shellQuote(FONTS_DIR + '/.last_applied')} 2>/dev/null)
echo "LAST_APPLIED=$LAST"
PDIR=${shellQuote(MODDIR + '/webroot/_preview')}
mkdir -p "$PDIR" 2>/dev/null && chmod 0755 "$PDIR" 2>/dev/null
for s in main en mono emoji; do
  f=${shellQuote(FONTS_DIR)}/"$s.ttf"
  pf="$PDIR/$s.ttf"
  if [ -f "$f" ]; then
    sz=$(stat -c '%s' "$f" 2>/dev/null || wc -c < "$f" 2>/dev/null)
    mt=$(stat -c '%Y' "$f" 2>/dev/null || echo 1)
    ino_s=$(stat -c '%i' "$f" 2>/dev/null || echo '')
    ino_p=$(stat -c '%i' "$pf" 2>/dev/null || echo '')
    if [ -z "$ino_s" ] || [ "$ino_s" != "$ino_p" ]; then
      tmp="$PDIR/.$s.sync.$$"
      rm -f "$tmp"
      if ln "$f" "$tmp" 2>/dev/null || cp -f "$f" "$tmp" 2>/dev/null; then
        chmod 0644 "$tmp" 2>/dev/null
        mv -f "$tmp" "$pf" 2>/dev/null || rm -f "$tmp"
      fi
    fi
    hdr=$(dd if="$f" bs=1024 count=1 2>/dev/null | base64 | tr -d '\\r\\n ')
    echo "SLOT_$s=\${sz:-1}:\${mt:-1}"
    echo "HDR_$s=$hdr"
  else
    rm -f "$pf" 2>/dev/null
    echo "SLOT_$s=0:0"
  fi
done
echo "CONFIG_BEGIN"
[ -f ${shellQuote(CONFIG_FILE)} ] && cat ${shellQuote(CONFIG_FILE)} 2>/dev/null
echo "CONFIG_END"
`;
    const res = await exec(cmd);
    const lines = res.stdout.split(/\r?\n/);
    let inCfg = false;
    let soOk = false;
    let zygiskType = 'none';
    let mountType = 'standard';
    let isVfs = false;
    let umountActive = false;

    for (const raw of lines) {
      const line = raw.trim();
      if (line === 'CONFIG_BEGIN') { inCfg = true; continue; }
      if (line === 'CONFIG_END') { inCfg = false; continue; }
      const eq = line.indexOf('=');
      if (eq < 0) continue;
      const k = line.slice(0, eq).trim();
      const v = line.slice(eq + 1).trim();

      if (inCfg) {
        if (k === 'WGHT_MODE') state.config.WGHT_MODE = parseInt(v, 10) || 0;
        else if (k === 'WGHT_MIN') state.config.WGHT_MIN = parseInt(v, 10) || 100;
        else if (k === 'WGHT_MAX') state.config.WGHT_MAX = parseInt(v, 10) || 900;
        else if (k === 'WGHT_OFFSET') state.config.WGHT_OFFSET = parseInt(v, 10) || 0;
        else if (k === 'WGHT_MAP') state.config.WGHT_MAP = parseMap(v);
        else if (k === 'PATCH_FALLBACK') state.config.PATCH_FALLBACK = parseInt(v, 10) || 0;
        else if (k === 'PATCH_OPSANS') state.config.PATCH_OPSANS = v === '0' ? 0 : 1;
        else if (k === 'PATCH_ROBOTO') state.config.PATCH_ROBOTO = parseInt(v, 10) === 1 ? 1 : 0;
      } else {
        if (k === 'VERSION') state.version = v || 'v1.0.0';
        else if (k === 'ZYGISK') zygiskType = v;
        else if (k === 'SO_OK') soOk = v === '1';
        else if (k === 'MOUNT') mountType = v;
        else if (k === 'IS_VFS') isVfs = v === '1';
        else if (k === 'UMOUNT') umountActive = v === '1';
        else if (k === 'LAST_APPLIED') state.lastApplied = v;
        else if (k.startsWith('SLOT_')) {
          const slot = k.slice(5);
          const [szStr, mtStr] = v.split(':');
          const sz = parseInt(szStr, 10) || 0;
          const mtime = parseInt(mtStr, 10) || 0;
          state.slots[slot] = sz > 0 ? { size: sz, mtime } : null;
          if (sz <= 0) state.slotHeaders[slot] = '';
        } else if (k.startsWith('HDR_')) {
          const slot = k.slice(4);
          state.slotHeaders[slot] = v;
        }
      }
    }

    const zNames = {
      builtin: 'Zygisk 预热就绪（内置）',
      zygisknext: 'Zygisk 预热就绪（Next）',
      rezygisk: 'Zygisk 预热就绪（ReZygisk）',
      neozygisk: 'Zygisk 预热就绪（Neo）',
      magisk: 'Zygisk 预热就绪（Magisk）',
    };
    if (soOk && zNames[zygiskType]) {
      state.zygisk = { ok: true, text: zNames[zygiskType] };
    } else if (!soOk) {
      state.zygisk = { ok: false, text: '缺少 arm64-v8a.so' };
    } else {
      state.zygisk = { ok: false, text: '未检测到 Zygisk' };
    }

    state.mount = mountType === 'nomount'
      ? { ok: true, type: 'nomount', isVfs: true, text: 'NoMount VFS 兼容' }
      : mountType === 'meta-overlayfs'
        ? { ok: true, type: 'meta-overlayfs', isVfs: false, text: 'meta-overlayfs 镜像同步' }
        : { ok: true, type: mountType, isVfs, text: `挂载：${mountType}` };
    state.umountActive = umountActive;

    renderAll();
    inspectSlotFonts();
    if (state.activeTab === 'preview' && state.preview.source === 'selected') {
      ensurePreviewFontsLoaded();
    }
  }

  // ---------- 保存 config.env ----------
  async function saveConfig() {
    const c = state.config;
    const content = [
      `WGHT_MODE=${c.WGHT_MODE}`,
      `WGHT_MIN=${c.WGHT_MIN}`,
      `WGHT_MAX=${c.WGHT_MAX}`,
      `WGHT_OFFSET=${c.WGHT_OFFSET}`,
      `WGHT_MAP=${serializeMap(c.WGHT_MAP)}`,
      `PATCH_FALLBACK=${c.PATCH_FALLBACK}`,
      `PATCH_OPSANS=${c.PATCH_OPSANS}`,
      `PATCH_ROBOTO=${c.PATCH_ROBOTO}`,
    ].join('\n');

    const tmp = `${FONTS_DIR}/.config.env.tmp.$$`;
    const cmd = `mkdir -p ${shellQuote(FONTS_DIR)} && printf '%s\\n' ${shellQuote(content)} > ${shellQuote(tmp)} && chmod 0644 ${shellQuote(tmp)} && mv -f ${shellQuote(tmp)} ${shellQuote(CONFIG_FILE)}`;
    const res = await exec(cmd);
    if (res.errno !== 0) {
      showToast('保存配置失败');
      return false;
    }
    return true;
  }

  // ---------- 渲染 UI ----------
  function renderAll() {
    $('verPill').textContent = state.version;

    // Hero 状态卡
    const hero = $('heroCard');
    hero.classList.remove('state-pending', 'state-empty');
    if (!state.slots.main) {
      hero.classList.add('state-empty');
      $('heroStatus').textContent = '尚未选择主字体';
      $('heroSub').textContent = '点下方「主字体 → 选择」即可挑一个 .ttf 开始';
    } else if (state.dirty) {
      hero.classList.add('state-pending');
      $('heroStatus').textContent = '配置已修改，待应用';
      $('heroSub').textContent = '点击下方「应用并重启」让新配置完整生效';
    } else if (state.lastApplied) {
      $('heroStatus').textContent = '字体配置已就绪';
      $('heroSub').textContent = `上次应用：${state.lastApplied}`;
    } else {
      hero.classList.add('state-pending');
      $('heroStatus').textContent = '已选主字体，尚未应用';
      $('heroSub').textContent = '点击下方按钮执行原子安装';
    }

    const chipZ = $('chipZygisk');
    chipZ.textContent = state.zygisk.text;
    chipZ.className = `status-chip ${state.zygisk.ok ? 'ok' : 'warn'}`;

    const chipM = $('chipMount');
    chipM.textContent = state.mount.text;
    chipM.className = 'status-chip ok';

    const c = state.config;
    const isIdentityWght =
      c.WGHT_MODE === 0 ||
      (c.WGHT_MODE === 1 && c.WGHT_MIN === 100 && c.WGHT_MAX === 900) ||
      (c.WGHT_MODE === 2 && c.WGHT_OFFSET === 0) ||
      (c.WGHT_MODE === 3 && WEIGHTS.every(([w]) => (c.WGHT_MAP[w] ?? w) === w));

    const chipX = $('chipXml');
    if (isIdentityWght && c.PATCH_FALLBACK === 0) {
      chipX.textContent = '零 XML 覆写';
      chipX.className = 'status-chip ok';
    } else {
      const parts = [];
      if (!isIdentityWght) {
        if (c.WGHT_MODE === 1) parts.push(`区间 ${c.WGHT_MIN}-${c.WGHT_MAX}`);
        else if (c.WGHT_MODE === 2) parts.push(`字重 ${c.WGHT_OFFSET >= 0 ? '+' : ''}${c.WGHT_OFFSET}`);
        else if (c.WGHT_MODE === 3) parts.push('自定义 9 档');
      }
      if (c.PATCH_FALLBACK === 1) parts.push('Fallback');
      chipX.textContent = `原生修补：${parts.join(' · ')}`;
      chipX.className = 'status-chip';
    }

    // OverlayFS + 模块卸载 (Umount) 冲突提醒
    const umountEl = $('umountTip');
    if (!state.mount.isVfs && state.umountActive) {
      $('umountTipText').textContent = '检测到非 VFS 挂载（OverlayFS）且开启了「模块卸载（Umount）」：请在 Root 管理器中对「系统桌面」与「系统界面」单独关闭卸载模块，并保持下方「同步替换一加英文 (OPSans-En)」开启，避免多任务标题等动态字重场景出现字符错位乱码。';
      umountEl.classList.remove('hidden');
    } else {
      umountEl.classList.add('hidden');
    }

    // 字体格式 / 垂直度量健康度提醒
    const healthEl = $('fontHealthTip');
    const mainMeta = state.fontMeta.main;
    if (state.slots.main && mainMeta) {
      if (mainMeta.isTtc) {
        $('fontHealthTipText').textContent = '当前主字体实为 .ttc 字体集合（含多个子字族），系统默认仅读取首个子字族且预览页无法直接加载，建议先提取为单 .ttf 字体。';
        healthEl.classList.remove('hidden');
      } else if (mainMeta.hheaRatio >= 1.38) {
        $('fontHealthTipText').textContent = `当前主字体垂直度量偏大（hhea 行高比 ${mainMeta.hheaRatio.toFixed(2)}×），在锁屏大时钟或部分固定高度标题栏可能出现上下边缘裁切（属字体文件自身度量表问题）。`;
        healthEl.classList.remove('hidden');
      } else {
        healthEl.classList.add('hidden');
      }
    } else {
      healthEl.classList.add('hidden');
    }

    // 超大主字体温和提示 (> 35 MB 且未配置独立英文)
    const tipEl = $('largeFontTip');
    const mainSz = state.slots.main ? state.slots.main.size : 0;
    if (mainSz > 35 * 1024 * 1024 && !state.slots.en) {
      $('largeFontTipText').textContent = `当前主字体较大（${fmtSize(mainSz)}），未配独立英文时将同时覆盖默认西文槽位；若个别 App（如 Gemini）出现掉帧或内存偏高，可按需搭配轻量 en.ttf。`;
      tipEl.classList.remove('hidden');
    } else {
      tipEl.classList.add('hidden');
    }

    // 槽位卡片 (展示解析出的真实字体名与可变字重范围)
    for (const slot of ['main', 'en', 'mono', 'emoji']) {
      const card = document.querySelector(`.slot-card[data-slot="${slot}"]`);
      const meta = $(`meta-${slot}`);
      const clearBtn = card.querySelector(`[data-clear="${slot}"]`);
      const info = state.slots[slot];
      const fm = state.fontMeta[slot];
      if (info) {
        card.classList.add('configured');
        const parts = [];
        if (fm && fm.name) parts.push(fm.name);
        else parts.push(`${slot}.ttf`);
        parts.push(fmtSize(info.size));
        if (fm) {
          if (fm.isTtc) parts.push('TTC 集合');
          else if (fm.wght) parts.push(`${fm.wght.min}–${fm.wght.max}`);
          else if (!fm.invalid && slot !== 'emoji') parts.push('静态');
        }
        meta.textContent = parts.join(' · ');
        clearBtn.classList.remove('hidden');
      } else {
        card.classList.remove('configured');
        meta.textContent = SLOT_META[slot].empty;
        clearBtn.classList.add('hidden');
      }
    }

    // 高级配置状态同步
    const wghtOn = c.WGHT_MODE !== 0;
    $('swWght').checked = wghtOn;
    $('wghtPanel').classList.toggle('hidden', !wghtOn);
    $('swOpsans').checked = c.PATCH_OPSANS === 1;
    $('swRoboto').checked = c.PATCH_ROBOTO === 1;
    $('swFallback').checked = c.PATCH_FALLBACK === 1;

    // 字重面板顶部的当前主字体可变轴提示 / 静态字体预警
    const axisBar = $('wghtAxisBar');
    const axisBtn = $('btnApplyFontAxis');
    if (wghtOn && state.slots.main && mainMeta && !mainMeta.invalid) {
      if (mainMeta.isTtc) {
        axisBar.classList.add('is-warn');
        $('wghtAxisText').textContent = '当前主字体为 .ttc 集合，可变字重轴修补可能无法生效。';
        axisBtn.classList.add('hidden');
        axisBar.classList.remove('hidden');
      } else if (!mainMeta.wght) {
        axisBar.classList.add('is-warn');
        $('wghtAxisText').textContent = `当前主字体（${mainMeta.name || 'main.ttf'}）为静态单字重字体，不含 wght 可变轴，微调不会改变粗细。`;
        axisBtn.classList.add('hidden');
        axisBar.classList.remove('hidden');
      } else {
        axisBar.classList.remove('is-warn');
        const { min, def, max } = mainMeta.wght;
        $('wghtAxisText').textContent = `${mainMeta.name || '当前主字体'} 原生轴：wght ${min}–${max}（默认 ${def}）`;
        const canMatch = !(c.WGHT_MODE === 1 && c.WGHT_MIN === min && c.WGHT_MAX === max);
        axisBtn.textContent = `匹配 ${min}–${max}`;
        axisBtn.classList.toggle('hidden', !canMatch);
        axisBar.classList.remove('hidden');
      }
    } else {
      axisBar.classList.add('hidden');
    }

    const activeMode = wghtOn ? c.WGHT_MODE : 2;
    document.querySelectorAll('#wghtSeg .seg-btn').forEach((b) => {
      b.classList.toggle('active', Number(b.dataset.mode) === activeMode);
    });
    $('wghtMode1').classList.toggle('hidden', activeMode !== 1);
    $('wghtMode2').classList.toggle('hidden', activeMode !== 2);
    $('wghtMode3').classList.toggle('hidden', activeMode !== 3);

    $('rngOffset').value = c.WGHT_OFFSET;
    const mapped400 = Math.max(1, Math.min(1000, 400 + c.WGHT_OFFSET));
    $('valOffset').textContent = `${c.WGHT_OFFSET >= 0 ? '+' : ''}${c.WGHT_OFFSET}（常规 400 → ${mapped400}）`;

    $('rngMin').value = c.WGHT_MIN;
    $('valMin').textContent = String(c.WGHT_MIN);
    $('rngMax').value = c.WGHT_MAX;
    $('valMax').textContent = String(c.WGHT_MAX);

    WEIGHTS.forEach(([w]) => {
      const inp = $(`cmap-${w}`);
      if (inp) inp.value = c.WGHT_MAP[w] ?? w;
    });

    // 折叠区摘要
    const sum = [];
    if (isIdentityWght) sum.push('零 XML 覆写');
    else if (c.WGHT_MODE === 2) sum.push(`整体偏移 ${c.WGHT_OFFSET >= 0 ? '+' : ''}${c.WGHT_OFFSET}`);
    else if (c.WGHT_MODE === 1) sum.push(`区间 ${c.WGHT_MIN}–${c.WGHT_MAX}`);
    else sum.push('自定义 9 档');
    if (c.PATCH_ROBOTO === 1) sum.push('含 Roboto');
    if (c.PATCH_FALLBACK === 1) sum.push('修补 Fallback');
    $('advSummary').textContent = sum.join(' · ');

    if (state.isMock) {
      $('heroSub').textContent += '（桌面预览模式）';
    }
    updatePreview();
  }

  // ---------- 文件浏览器 ----------
  async function openPicker(slot) {
    state.picker.slot = slot;
    $('pickerTitle').textContent = `选择${SLOT_META[slot].label}`;
    $('pickerSearch').value = '';
    $('pickerBackdrop').classList.remove('hidden');
    await browseDir(state.picker.dir);
  }

  function closePicker() {
    $('pickerBackdrop').classList.add('hidden');
  }

  async function browseDir(dir) {
    const cleanDir = dir.replace(/\/+$/, '') || '/';
    const seq = ++state.picker.seq;
    state.picker.dir = cleanDir;
    $('pickerPath').textContent = cleanDir;
    $('pickerList').innerHTML = '<div class="empty-tip">读取目录中…</div>';

    // 零 basename 子进程 fork：cd 后直接利用 shell 内建判断目录，并对匹配的字体批量单次 stat
    const cmd = `
DIR=${shellQuote(cleanDir)}
cd "$DIR" 2>/dev/null || exit 1
echo "__LF_LIST__"
for name in *; do
  [ -d "$name" ] && printf 'D|0|%s\\n' "$name"
done
set --
for name in *.[tT][tT][fF] *.[oO][tT][fF]; do
  [ -f "$name" ] && set -- "$@" "$name"
done
if [ "$#" -gt 0 ]; then
  stat -c 'F|%s|%n' -- "$@" 2>/dev/null || {
    for name in "$@"; do
      sz=$(wc -c < "$name" 2>/dev/null)
      printf 'F|%s|%s\\n' "\${sz:-0}" "$name"
    done
  }
fi
`;
    const res = await exec(cmd);
    if (seq !== state.picker.seq) return;

    const entries = [];
    for (const line of res.stdout.split(/\r?\n/)) {
      if (!line || line === '__LF_LIST__') continue;
      const p1 = line.indexOf('|');
      if (p1 < 0) continue;
      const p2 = line.indexOf('|', p1 + 1);
      if (p2 < 0) continue;
      const type = line.slice(0, p1);
      const size = parseInt(line.slice(p1 + 1, p2), 10) || 0;
      const name = line.slice(p2 + 1);
      if (!name) continue;
      entries.push({ type, name, size });
    }
    entries.sort((a, b) => {
      if (a.type !== b.type) return a.type === 'D' ? -1 : 1;
      return a.name.localeCompare(b.name, 'zh-CN');
    });
    state.picker.entries = entries;
    renderPickerList();
  }

  function renderPickerList() {
    const q = $('pickerSearch').value.trim().toLowerCase();
    const list = $('pickerList');
    const filtered = state.picker.entries.filter((e) => !q || e.name.toLowerCase().includes(q));

    if (filtered.length === 0) {
      list.innerHTML = '<div class="empty-tip">此目录下暂无匹配的 .ttf / .otf 字体文件</div>';
      return;
    }

    const frag = document.createDocumentFragment();
    for (const item of filtered) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'file-row';
      btn.innerHTML = `
        <span class="file-icon">${item.type === 'D' ? '📁' : 'Aa'}</span>
        <span class="file-name"></span>
        <span class="file-size">${item.type === 'D' ? '›' : fmtSize(item.size)}</span>
      `;
      btn.querySelector('.file-name').textContent = item.name;
      btn.addEventListener('click', () => {
        const full = `${state.picker.dir === '/' ? '' : state.picker.dir}/${item.name}`;
        if (item.type === 'D') {
          browseDir(full);
        } else {
          importFont(state.picker.slot, full, item.size);
        }
      });
      frag.appendChild(btn);
    }
    list.innerHTML = '';
    list.appendChild(frag);
  }

  async function importFont(slot, srcPath, size) {
    closePicker();
    showToast(`正在导入 ${SLOT_META[slot].label}…`);
    const dest = `${FONTS_DIR}/${slot}.ttf`;
    const tmp = `${FONTS_DIR}/.${slot}.import.$$`;
    const pdir = `${MODDIR}/webroot/_preview`;
    const pdest = `${pdir}/${slot}.ttf`;
    const ptmp = `${pdir}/.${slot}.tmp.$$`;
    const cmd = `mkdir -p ${shellQuote(FONTS_DIR)} ${shellQuote(pdir)} && chmod 0755 ${shellQuote(pdir)} && cp -f ${shellQuote(srcPath)} ${shellQuote(tmp)} && chmod 0644 ${shellQuote(tmp)} && mv -f ${shellQuote(tmp)} ${shellQuote(dest)} && rm -f ${shellQuote(ptmp)} && (ln ${shellQuote(dest)} ${shellQuote(ptmp)} 2>/dev/null || cp -f ${shellQuote(dest)} ${shellQuote(ptmp)}) && chmod 0644 ${shellQuote(ptmp)} && mv -f ${shellQuote(ptmp)} ${shellQuote(pdest)} && dd if=${shellQuote(dest)} bs=1024 count=1 2>/dev/null | base64 | tr -d '\\r\\n '`;
    const res = await exec(cmd);
    if (res.errno !== 0) {
      showToast(`导入失败：${res.stderr || '权限不足'}`);
      return;
    }
    const nowSec = Math.floor(Date.now() / 1000);
    state.slots[slot] = { size: size || 1, mtime: nowSec };
    state.slotHeaders[slot] = res.stdout.trim();
    state.fontMeta[slot] = null;
    state.dirty = true;
    invalidatePreviewFonts();
    renderAll();
    inspectSlotFonts();
    showToast(`已导入 ${SLOT_META[slot].label}，可先去预览页查看效果`);
  }

  async function clearSlot(slot) {
    const target = `${FONTS_DIR}/${slot}.ttf`;
    const ptarget = `${MODDIR}/webroot/_preview/${slot}.ttf`;
    const res = await exec(`rm -f ${shellQuote(target)} ${shellQuote(ptarget)}`);
    if (res.errno !== 0) {
      showToast('清除失败');
      return;
    }
    state.slots[slot] = null;
    state.slotHeaders[slot] = '';
    state.fontMeta[slot] = null;
    state.dirty = true;
    invalidatePreviewFonts();
    renderAll();
    showToast(`已清除 ${SLOT_META[slot].label}`);
  }

  // ---------- 应用与重启 ----------
  async function runApply(autoReboot) {
    $('btnApply').disabled = true;
    $('btnApplyReboot').disabled = true;

    const ok = await saveConfig();
    if (!ok) {
      $('btnApply').disabled = false;
      $('btnApplyReboot').disabled = false;
      return;
    }

    $('logBox').textContent = '正在执行原子安装，请稍候…\n';
    $('btnLogReboot').classList.add('hidden');
    $('logBackdrop').classList.remove('hidden');

    const res = await exec(`sh ${shellQuote(MODDIR + '/apply.sh')} ${shellQuote(MODDIR)} 2>&1`);
    $('logBox').textContent = res.stdout || res.stderr || '(无输出)';

    $('btnApply').disabled = false;
    $('btnApplyReboot').disabled = false;

    if (res.errno === 0) {
      state.dirty = false;
      await loadStatus();
      $('btnLogReboot').classList.remove('hidden');
      if (autoReboot && !state.isMock) {
        $('logBox').textContent += '\n\n[*] 1.5 秒后自动重启设备…';
        setTimeout(() => exec('svc power reboot || reboot'), 1500);
      } else if (autoReboot && state.isMock) {
        $('logBox').textContent += '\n\n[预览模式] 已跳过真实重启';
      }
    } else {
      $('logBox').textContent += `\n\n[✗] 执行返回错误码: ${res.errno}`;
    }
  }

  // ---------- 预览页渲染与流式 FontFace 加载 ----------
  function isIdentityWghtConfig() {
    const c = state.config;
    return (
      c.WGHT_MODE === 0 ||
      (c.WGHT_MODE === 1 && c.WGHT_MIN === 100 && c.WGHT_MAX === 900) ||
      (c.WGHT_MODE === 2 && c.WGHT_OFFSET === 0) ||
      (c.WGHT_MODE === 3 && WEIGHTS.every(([w]) => (c.WGHT_MAP[w] ?? w) === w))
    );
  }

  function mapWeightForPreview(w) {
    const c = state.config;
    const clamp = (v) => Math.max(1, Math.min(1000, Math.round(v)));
    if (c.WGHT_MODE === 1) {
      const lo = Math.min(c.WGHT_MIN, c.WGHT_MAX);
      const hi = Math.max(c.WGHT_MIN, c.WGHT_MAX);
      if (lo <= 400 && hi >= 400) {
        if (w <= 400) return clamp(lo + ((400 - lo) * (w - 100)) / 300);
        return clamp(400 + ((hi - 400) * (w - 400)) / 500);
      }
      return clamp(lo + ((hi - lo) * (w - 100)) / 800);
    }
    if (c.WGHT_MODE === 2) return clamp(w + c.WGHT_OFFSET);
    if (c.WGHT_MODE === 3) return clamp(c.WGHT_MAP[w] ?? w);
    return w;
  }

  function currentPreviewSig() {
    return ['main', 'en', 'mono', 'emoji']
      .map((s) => (state.slots[s] ? `${s}:${state.slots[s].size}:${state.slots[s].mtime}` : `${s}:0`))
      .join('|') + `|r${state.preview.rev}`;
  }

  function clearRegisteredPreviewFaces() {
    while (registeredPreviewFaces.length > 0) {
      const face = registeredPreviewFaces.pop();
      try { document.fonts.delete(face); } catch (_) {}
    }
    state.preview.loadedSlots = { main: false, en: false, mono: false, emoji: false };
  }

  function invalidatePreviewFonts() {
    state.preview.rev += 1;
    state.preview.loadedSig = '';
    state.preview.error = '';
    clearRegisteredPreviewFaces();
  }

  async function ensurePreviewFontsLoaded() {
    if (state.preview.source !== 'selected') return;
    if (!state.slots.main) {
      clearRegisteredPreviewFaces();
      state.preview.loadedSig = '';
      state.preview.error = '';
      updatePreview();
      return;
    }

    const sig = currentPreviewSig();
    if (state.preview.loadedSig === sig && state.preview.loadedSlots.main) {
      updatePreview();
      return;
    }
    if (state.preview.loading) return;

    if (state.isMock) {
      state.preview.loadedSig = sig;
      state.preview.loadedSlots = { main: true, en: !!state.slots.en, mono: !!state.slots.mono, emoji: !!state.slots.emoji };
      updatePreview();
      return;
    }

    state.preview.loading = true;
    state.preview.error = '';
    updatePreview();

    clearRegisteredPreviewFaces();
    const activeSlots = ['main', 'en', 'mono', 'emoji'].filter((s) => !!state.slots[s]);
    let failedMain = false;

    for (const slot of activeSlots) {
      const fam = PREVIEW_FAMILIES[slot];
      const v = `${state.slots[slot].mtime || 1}_${state.preview.rev}`;
      try {
        const face = new FontFace(fam, `url('_preview/${slot}.ttf?v=${v}')`, { weight: '100 900' });
        await face.load();
        document.fonts.add(face);
        registeredPreviewFaces.push(face);
        state.preview.loadedSlots[slot] = true;
      } catch (err) {
        state.preview.loadedSlots[slot] = false;
        if (slot === 'main') failedMain = true;
      }
    }

    state.preview.loading = false;
    state.preview.loadedSig = failedMain ? '' : sig;
    state.preview.error = failedMain ? '已选字体加载失败，已自动回退显示系统当前字体' : '';
    updatePreview();
  }

  function initPreview() {
    const table = $('weightTable');
    table.innerHTML = '';
    for (const [w, label] of WEIGHTS) {
      const row = document.createElement('div');
      row.className = 'weight-row';
      row.innerHTML = `<div class="weight-tag" data-tag-w="${w}">${w} · ${label}</div><div class="weight-text" data-w="${w}"></div>`;
      table.appendChild(row);
    }
    updatePreview();
  }

  function updatePreview() {
    const size = Number($('rngFontSize').value) || 18;
    const wght = Number($('rngVarWght').value) || 400;
    const text = $('txtSample').value || '春风拂槛露华浓 0123456789 LiteFont';
    const useSelected = state.preview.source === 'selected';
    const loaded = state.preview.loadedSlots;
    const wghtCustom = useSelected && !isIdentityWghtConfig();

    document.querySelectorAll('#previewSourceSeg .seg-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.src === state.preview.source);
    });

    // 状态说明
    const statusEl = $('previewStatus');
    if (!useSelected) {
      statusEl.textContent = '当前显示手机系统已生效字体，可与「已选新字体」随时切换对比';
    } else if (!state.slots.main) {
      statusEl.textContent = '尚未选择主字体，当前回退显示系统字体';
    } else if (state.preview.loading) {
      statusEl.textContent = `正在流式加载已选新字体（${fmtSize(state.slots.main.size)}）…`;
    } else if (state.preview.error) {
      statusEl.textContent = state.preview.error;
    } else if (loaded.main) {
      const tags = [`主字体 ${fmtSize(state.slots.main.size)}`];
      if (loaded.en) tags.push('独立英文');
      if (loaded.mono) tags.push('等宽');
      if (loaded.emoji) tags.push('Emoji');
      if (wghtCustom) tags.push('已叠加字重微调');
      statusEl.textContent = `正在实时预览未重启的新字体：${tags.join(' · ')}`;
    } else {
      statusEl.textContent = '点选此页自动加载已选新字体（硬链零拷贝，不占额外空间）';
    }

    // 计算当前字体栈
    let bodyFamily = 'system-ui, -apple-system, sans-serif';
    let monoFamily = 'monospace';
    let emojiFamily = 'system-ui, -apple-system, sans-serif';
    if (useSelected && loaded.main) {
      bodyFamily = loaded.en
        ? `"${PREVIEW_FAMILIES.en}", "${PREVIEW_FAMILIES.main}", system-ui, sans-serif`
        : `"${PREVIEW_FAMILIES.main}", system-ui, sans-serif`;
      monoFamily = loaded.mono
        ? `"${PREVIEW_FAMILIES.mono}", "${PREVIEW_FAMILIES.main}", monospace`
        : 'monospace';
      if (loaded.emoji) emojiFamily = `"${PREVIEW_FAMILIES.emoji}", system-ui, sans-serif`;
    }

    $('valFontSize').textContent = `${size} px`;
    $('valVarWght').textContent = String(wght);

    const stage = $('liveStage');
    stage.textContent = text;
    stage.style.fontFamily = bodyFamily;
    stage.style.fontSize = `${size}px`;
    stage.style.fontWeight = String(wght);
    stage.style.fontVariationSettings = `"wght" ${wght}`;

    $('weightTableTitle').textContent = useSelected && loaded.main
      ? (wghtCustom ? '标准 9 档字重对照（已选新字体 · 叠加字重微调）' : '标准 9 档字重对照（已选新字体）')
      : '标准 9 档字重对照（当前系统生效字体）';

    for (const [w, label] of WEIGHTS) {
      const effW = wghtCustom ? mapWeightForPreview(w) : w;
      const tagEl = document.querySelector(`#weightTable [data-tag-w="${w}"]`);
      const textEl = document.querySelector(`#weightTable [data-w="${w}"]`);
      if (tagEl) {
        tagEl.innerHTML = wghtCustom && effW !== w
          ? `${w} · ${label}<span class="weight-map-pill">→ wght ${effW}</span>`
          : `${w} · ${label}`;
      }
      if (textEl) {
        textEl.textContent = text;
        textEl.style.fontFamily = bodyFamily;
        textEl.style.fontSize = `${size}px`;
        textEl.style.fontWeight = String(effW);
        // 仅在「已选新字体」模式下显式注入 wght 轴以模拟 XML 映射；
        // 「当前系统字体」模式保持 normal，避免 CSS 覆盖系统 fonts.xml 的 stylevalue 映射
        textEl.style.fontVariationSettings = useSelected && loaded.main
          ? `"wght" ${effW}`
          : 'normal';
      }
    }

    const monoEl = $('monoSample');
    const emojiEl = $('emojiSample');
    if (monoEl) monoEl.style.fontFamily = monoFamily;
    if (emojiEl) emojiEl.style.fontFamily = emojiFamily;
  }

  // ---------- 构建自定义 9 档输入 ----------
  function initCustomGrid() {
    const grid = $('customGrid');
    grid.innerHTML = '';
    for (const [w] of WEIGHTS) {
      const cell = document.createElement('div');
      cell.className = 'custom-cell';
      cell.innerHTML = `<label for="cmap-${w}">${w}</label><input id="cmap-${w}" type="number" min="1" max="1000" step="10" value="${w}" />`;
      cell.querySelector('input').addEventListener('change', (e) => {
        const val = Math.max(1, Math.min(1000, parseInt(e.target.value, 10) || w));
        e.target.value = val;
        state.config.WGHT_MAP[w] = val;
        state.dirty = true;
        renderAll();
      });
      grid.appendChild(cell);
    }
  }

  // ---------- 绑定事件 ----------
  function bindEvents() {
    // 底部导航切换
    document.querySelectorAll('.m3-navbar .nav-item').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tab = btn.dataset.tab;
        state.activeTab = tab;
        document.querySelectorAll('.m3-navbar .nav-item').forEach((b) => b.classList.toggle('active', b === btn));
        document.querySelectorAll('.page').forEach((p) => p.classList.toggle('active', p.id === `page-${tab}`));
        if (tab === 'preview' && state.preview.source === 'selected') {
          ensurePreviewFontsLoaded();
        }
      });
    });

    // 预览来源切换 (已选新字体 / 当前系统字体)
    document.querySelectorAll('#previewSourceSeg .seg-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.preview.source = btn.dataset.src;
        updatePreview();
        if (state.preview.source === 'selected') {
          ensurePreviewFontsLoaded();
        }
      });
    });

    $('btnRefresh').addEventListener('click', () => {
      loadStatus().then(() => showToast('已刷新状态'));
    });

    // 槽位选择 & 清除
    document.querySelectorAll('[data-pick]').forEach((btn) => {
      btn.addEventListener('click', () => openPicker(btn.dataset.pick));
    });
    document.querySelectorAll('[data-clear]').forEach((btn) => {
      btn.addEventListener('click', () => clearSlot(btn.dataset.clear));
    });

    // 高级配置折叠
    $('advToggle').addEventListener('click', () => {
      const card = $('advCard');
      const open = card.classList.toggle('open');
      $('advBody').classList.toggle('hidden', !open);
      $('advToggle').setAttribute('aria-expanded', String(open));
    });

    // 字重微调开关与模式
    $('swWght').addEventListener('change', (e) => {
      state.config.WGHT_MODE = e.target.checked ? 2 : 0;
      state.dirty = true;
      renderAll();
    });

    document.querySelectorAll('#wghtSeg .seg-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.config.WGHT_MODE = Number(btn.dataset.mode);
        state.dirty = true;
        renderAll();
      });
    });

    $('rngOffset').addEventListener('input', (e) => {
      state.config.WGHT_OFFSET = Number(e.target.value);
      state.dirty = true;
      renderAll();
    });

    $('rngMin').addEventListener('input', (e) => {
      state.config.WGHT_MIN = Number(e.target.value);
      if (state.config.WGHT_MIN > state.config.WGHT_MAX) state.config.WGHT_MAX = state.config.WGHT_MIN;
      state.dirty = true;
      renderAll();
    });

    $('rngMax').addEventListener('input', (e) => {
      state.config.WGHT_MAX = Number(e.target.value);
      if (state.config.WGHT_MAX < state.config.WGHT_MIN) state.config.WGHT_MIN = state.config.WGHT_MAX;
      state.dirty = true;
      renderAll();
    });

    $('btnResetMap').addEventListener('click', () => {
      WEIGHTS.forEach(([w]) => { state.config.WGHT_MAP[w] = w; });
      state.dirty = true;
      renderAll();
    });

    $('btnApplyFontAxis').addEventListener('click', () => {
      const w = state.fontMeta.main && state.fontMeta.main.wght;
      if (!w) return;
      state.config.WGHT_MODE = 1;
      state.config.WGHT_MIN = Math.max(50, Math.min(500, Math.round(w.min / 10) * 10));
      state.config.WGHT_MAX = Math.max(500, Math.min(1000, Math.round(w.max / 10) * 10));
      state.dirty = true;
      renderAll();
      showToast(`已套用字体原生区间 ${state.config.WGHT_MIN}–${state.config.WGHT_MAX}`);
    });

    $('swOpsans').addEventListener('change', (e) => {
      state.config.PATCH_OPSANS = e.target.checked ? 1 : 0;
      state.dirty = true;
      renderAll();
    });

    $('swRoboto').addEventListener('change', (e) => {
      state.config.PATCH_ROBOTO = e.target.checked ? 1 : 0;
      state.dirty = true;
      renderAll();
    });

    $('swFallback').addEventListener('change', (e) => {
      state.config.PATCH_FALLBACK = e.target.checked ? 1 : 0;
      state.dirty = true;
      renderAll();
    });

    // 应用按钮
    $('btnApply').addEventListener('click', () => runApply(false));
    $('btnApplyReboot').addEventListener('click', () => runApply(true));

    // 文件选择器事件
    $('btnClosePicker').addEventListener('click', closePicker);
    $('pickerBackdrop').addEventListener('click', (e) => {
      if (e.target === $('pickerBackdrop')) closePicker();
    });
    document.querySelectorAll('.quick-paths [data-dir]').forEach((btn) => {
      btn.addEventListener('click', () => browseDir(btn.dataset.dir));
    });
    $('btnParentDir').addEventListener('click', () => {
      const cur = state.picker.dir;
      if (cur === '/' || cur === '/sdcard') return browseDir('/sdcard');
      const parent = cur.slice(0, cur.lastIndexOf('/')) || '/';
      browseDir(parent);
    });
    $('pickerSearch').addEventListener('input', renderPickerList);

    // 日志抽屉事件
    const closeLog = () => $('logBackdrop').classList.add('hidden');
    $('btnCloseLog').addEventListener('click', closeLog);
    $('btnLogDone').addEventListener('click', closeLog);
    $('logBackdrop').addEventListener('click', (e) => {
      if (e.target === $('logBackdrop')) closeLog();
    });
    $('btnLogReboot').addEventListener('click', () => {
      if (state.isMock) return showToast('预览模式已跳过重启');
      exec('svc power reboot || reboot');
    });

    // 预览页控件
    $('rngFontSize').addEventListener('input', updatePreview);
    $('rngVarWght').addEventListener('input', updatePreview);
    $('txtSample').addEventListener('input', updatePreview);
    document.querySelectorAll('.preset-chips [data-sample]').forEach((btn) => {
      btn.addEventListener('click', () => {
        $('txtSample').value = btn.dataset.sample;
        updatePreview();
      });
    });
  }

  // ---------- 启动 ----------
  initCustomGrid();
  initPreview();
  bindEvents();
  loadStatus();
})();

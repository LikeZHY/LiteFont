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
    slots: { main: null, en: null, mono: null, emoji: null },
    lastApplied: '',
    version: 'v1.0.3',
    zygisk: { ok: false, text: '未检测到 Zygisk' },
    mount: { ok: false, text: '未知挂载' },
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
    picker: {
      slot: 'main',
      dir: '/sdcard',
      entries: [],
    },
  };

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
          'VERSION=v1.0.3',
          'ZYGISK=builtin',
          'SO_OK=1',
          'MOUNT=nomount',
          'LAST_APPLIED=2026-12-25 09:30:00',
          'SLOT_main=18423104',
          'SLOT_en=0',
          'SLOT_mono=0',
          'SLOT_emoji=0',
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
        stdout: 'D|Fonts|0\nF|MiSans-VF.ttf|14820352\nF|OPPO-Sans-4.ttf|22775460\nF|JetBrainsMono-Regular.ttf|278120',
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
    return `${(n / (1024 * 1024)).toFixed(2)} MB`;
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
LAST=$(cat ${shellQuote(FONTS_DIR + '/.last_applied')} 2>/dev/null)
echo "LAST_APPLIED=$LAST"
for s in main en mono emoji; do
  f=${shellQuote(FONTS_DIR)}/"$s.ttf"
  if [ -f "$f" ]; then
    sz=$(stat -c '%s' "$f" 2>/dev/null || wc -c < "$f" 2>/dev/null)
    echo "SLOT_$s=\${sz:-1}"
  else
    echo "SLOT_$s=0"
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
        else if (k === 'LAST_APPLIED') state.lastApplied = v;
        else if (k.startsWith('SLOT_')) {
          const slot = k.slice(5);
          const sz = parseInt(v, 10) || 0;
          state.slots[slot] = sz > 0 ? { size: sz } : null;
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
      ? { ok: true, text: 'NoMount VFS 兼容' }
      : { ok: true, text: `挂载：${mountType}` };

    renderAll();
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

    // 超大主字体温和提示 (> 35 MB 且未配置独立英文)
    const tipEl = $('largeFontTip');
    const mainSz = state.slots.main ? state.slots.main.size : 0;
    if (mainSz > 35 * 1024 * 1024 && !state.slots.en) {
      $('largeFontTipText').textContent = `当前主字体较大（${fmtSize(mainSz)}），未配独立英文时将同时覆盖默认西文槽位；若个别 App（如 Gemini）出现掉帧或内存偏高，可按需搭配轻量 en.ttf。`;
      tipEl.classList.remove('hidden');
    } else {
      tipEl.classList.add('hidden');
    }

    // 槽位卡片
    for (const slot of ['main', 'en', 'mono', 'emoji']) {
      const card = document.querySelector(`.slot-card[data-slot="${slot}"]`);
      const meta = $(`meta-${slot}`);
      const clearBtn = card.querySelector(`[data-clear="${slot}"]`);
      const info = state.slots[slot];
      if (info) {
        card.classList.add('configured');
        meta.textContent = `已配置 · ${slot}.ttf (${fmtSize(info.size)})`;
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
    state.picker.dir = cleanDir;
    $('pickerPath').textContent = cleanDir;
    $('pickerList').innerHTML = '<div class="empty-tip">读取目录中…</div>';

    const cmd = `
echo "__LF_LIST__"
DIR=${shellQuote(cleanDir)}
[ -d "$DIR" ] || exit 1
for p in "$DIR"/*; do
  [ -e "$p" ] || continue
  name=$(basename "$p")
  if [ -d "$p" ]; then
    echo "D|$name|0"
  else
    case "$name" in
      *.ttf|*.TTF|*.otf|*.OTF)
        sz=$(stat -c '%s' "$p" 2>/dev/null || wc -c < "$p" 2>/dev/null)
        echo "F|$name|\${sz:-0}"
        ;;
    esac
  fi
done
`;
    const res = await exec(cmd);
    const entries = [];
    for (const line of res.stdout.split(/\r?\n/)) {
      if (!line || line === '__LF_LIST__') continue;
      const parts = line.split('|');
      if (parts.length < 3) continue;
      entries.push({ type: parts[0], name: parts[1], size: parseInt(parts[2], 10) || 0 });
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

    list.innerHTML = '';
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
      list.appendChild(btn);
    }
  }

  async function importFont(slot, srcPath, size) {
    closePicker();
    showToast(`正在导入 ${SLOT_META[slot].label}…`);
    const dest = `${FONTS_DIR}/${slot}.ttf`;
    const tmp = `${FONTS_DIR}/.${slot}.import.$$`;
    const cmd = `mkdir -p ${shellQuote(FONTS_DIR)} && cp -f ${shellQuote(srcPath)} ${shellQuote(tmp)} && chmod 0644 ${shellQuote(tmp)} && mv -f ${shellQuote(tmp)} ${shellQuote(dest)}`;
    const res = await exec(cmd);
    if (res.errno !== 0) {
      showToast(`导入失败：${res.stderr || '权限不足'}`);
      return;
    }
    state.slots[slot] = { size: size || 1 };
    state.dirty = true;
    renderAll();
    showToast(`已导入 ${SLOT_META[slot].label}，记得点击应用`);
  }

  async function clearSlot(slot) {
    const target = `${FONTS_DIR}/${slot}.ttf`;
    const res = await exec(`rm -f ${shellQuote(target)}`);
    if (res.errno !== 0) {
      showToast('清除失败');
      return;
    }
    state.slots[slot] = null;
    state.dirty = true;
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

  // ---------- 预览页渲染 ----------
  function initPreview() {
    const table = $('weightTable');
    table.innerHTML = '';
    for (const [w, label] of WEIGHTS) {
      const row = document.createElement('div');
      row.className = 'weight-row';
      row.innerHTML = `<div class="weight-tag">${w} · ${label}</div><div class="weight-text" data-w="${w}"></div>`;
      table.appendChild(row);
    }
    updatePreview();
  }

  function updatePreview() {
    const size = Number($('rngFontSize').value) || 18;
    const wght = Number($('rngVarWght').value) || 400;
    const text = $('txtSample').value || '春风拂槛露华浓 0123456789 LiteFont';

    $('valFontSize').textContent = `${size} px`;
    $('valVarWght').textContent = String(wght);

    const stage = $('liveStage');
    stage.textContent = text;
    stage.style.fontSize = `${size}px`;
    stage.style.fontWeight = String(wght);
    stage.style.fontVariationSettings = `"wght" ${wght}`;

    document.querySelectorAll('#weightTable .weight-text').forEach((el) => {
      const w = el.dataset.w;
      el.textContent = text;
      el.style.fontSize = `${size}px`;
      el.style.fontWeight = w;
      el.style.fontVariationSettings = `"wght" ${w}`;
    });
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
        document.querySelectorAll('.m3-navbar .nav-item').forEach((b) => b.classList.toggle('active', b === btn));
        document.querySelectorAll('.page').forEach((p) => p.classList.toggle('active', p.id === `page-${tab}`));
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

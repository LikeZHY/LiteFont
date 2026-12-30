<div align="center">

# LiteFont

**极致轻量化的 ColorOS 16 / 17 换字体模块**  
仅 **~34 KB** · 零裁剪主字体 · 默认零 XML 覆写 · 支持 NoMount / `meta-overlayfs` · 内置极简 Zygisk 预热 · Material You WebUI

[![Release](https://img.shields.io/github/v/release/LikeZHY/LiteFont?style=flat-square&color=2b5da3)](https://github.com/LikeZHY/LiteFont/releases)
[![License](https://img.shields.io/github/license/LikeZHY/LiteFont?style=flat-square)](./LICENSE)
[![Android](https://img.shields.io/badge/ColorOS-16%20%2F%2017%20(Android%2016--17)-34a853?style=flat-square)](#兼容性)

</div>

---

## WebUI 预览

<div align="center">
  <table>
    <tr>
      <td align="center"><img src="./docs/assets/webui-config.webp" alt="LiteFont 配置页" width="260" /></td>
      <td align="center"><img src="./docs/assets/webui-preview.webp" alt="LiteFont 实时预览页" width="260" /></td>
    </tr>
    <tr>
      <td align="center"><b>配置页</b>（槽位管理 · 状态检测 · 字重微调）</td>
      <td align="center"><b>预览页</b>（实时字号 · 可变字重 · 9 档对照）</td>
    </tr>
  </table>
</div>

---

## 为什么做 LiteFont？

不少传统换字体模块体积动辄上百 MB（内嵌庞大补充字库、WASM 运行时与静态工具链），并且会用写死的旧版 `fonts.xml` 覆盖系统原生配置，或对未设置独立英文时的主字体强行做 CJK 裁剪，在 Android 16/17、ColorOS 17 或 NoMount 等新环境下容易引发部分应用字体回退错乱、缺字甚至崩溃。

**LiteFont** 回归「干净、克制、稳定」的设计理念：

- **体积极致精简（~28 KB）**：不含任何预置大字体、冗余补充字库、Pyodide 或 Go/HarfBuzz 重型二进制。
- **完整保留主字体，绝不强行裁剪**：未单独配置英文字体时，主字体完整统一映射到简/繁/英全部核心槽位，日韩汉字与特殊符号保持统一风格，不触发裁剪副作用。
- **默认零 XML 覆写，按需最小化修补本机原生 XML**：
  - 不开字重微调时，**100% 不触碰系统 XML**，原汁原味保留 ColorOS 17 原生配置；
  - 开启字重微调（整体偏移 / 区间映射 / 自定义 9 档）或按需开启 `font_fallback.xml` 修补时，纯 POSIX `awk` 直接基于安装时备份的**本机原生 XML** 做最小化定向修改；若修补后与原生无差异则自动跳过覆写。
- **兼容 NoMount 与所有主流元模块**：
  - 每个槽位先生成独立新 inode，再通过硬链共享 + 原子 `mv` 替换，不原地截断已映射文件（避免 VFS 共享 page cache 触发 SIGBUS），8 个目标字体在磁盘上仅占 **1 份**空间；
  - 统一 `umask 022`、`0755/0644` 权限与精确 SELinux 上下文（`u:object_r:system_file:s0` / `u:object_r:system_font_fallback_file:s0`）；
  - 在 NoMount 环境下自动执行 `nm module unload/load` 热刷新 VFS 规则，无 `(deleted)` 失效引用残留。
- **极简 Zygisk 字体预热（~7 KB）**：
  - `arm64-v8a.so` 仅依赖 `[liblog.so]` 与 `[libc.so]`（无 `libc++_shared.so`），16 KB 页对齐；
  - 在 `preAppSpecialize` 按 `preload.list` 精准预热实际被替换的字体路径（跳过未替换的原生等宽/Emoji/Roboto）后立即 `DLCLOSE` 卸载自身，零常驻内存与 Hook 开销，让开启卸载模块 / DenyList 的应用同样正常渲染。
- **可选 `Roboto-Regular.ttf` 同步替换开关**：默认关闭以保留系统 `sans-serif-condensed` 窄体与西文兜底；如需覆盖海外 App / 原生组件英文，可在 WebUI 高级配置一键开启。
- **Material You (M3) 双页原生 WebUI**：
  - 零前端框架、纯原生 HTML/CSS/JS，自动跟随系统浅/深色模式与状态栏/手势条安全区；
  - **配置页**：环境状态卡片（Zygisk / 挂载方案 / XML 模式）、4 个核心槽位 + 内置 `/sdcard` 文件浏览器、折叠式字重微调、实时应用日志；
  - **预览页**：支持**免重启实时预览已选新字体**（硬链零拷贝 + 原生 `FontFace` 流式加载，并可一键切换对比「已选新字体」与「当前系统字体」、实时预览字重微调映射后的 9 档粗细）。

---

## 兼容性

| 项目 | 支持情况 |
| --- | --- |
| **系统** | **仅支持 ColorOS 16 / 17**（Android 16 / 17，已在 OnePlus ColorOS 17.0.2 / SDK 37 实机长期验证；其他品牌 ROM 不做适配保证） |
| **Root 要求** | **仅支持永久 Root**（应用字体后需完整重启生效；**不支持临时 Root 及软重启**） |
| **架构** | `arm64-v8a` |
| **Root 管理器** | KernelSU / SukiSU / APatch（内置 WebUI）；Magisk 20.4+（配合 KsuWebUI Standalone / WebUI X 打开 WebUI，或手动放文件） |
| **挂载方案 / 元模块** | **NoMount**、**`meta-overlayfs`**（自动同步双目录 ext4 镜像与顶级 `system_ext/`）、**Hybrid Mount (`meta-hybrid_mount`)**、**mountify**、**Magic Mount**、Magisk 原生挂载 |
| **Zygisk 环境** | KernelSU/SukiSU 内置 Zygisk、Zygisk Next、ReZygisk、NeoZygisk、Magisk 内置 Zygisk |

---

## 快速上手

### 1. 安装模块

1. 如之前装过其他换字体模块（如 `FontMM`、`FontLoader` 等），建议先**卸载或停用并重启一次**，确保首次安装时备份到干净的原厂 XML。
2. 在系统「设置 → 显示与亮度 → 字体」中保持默认的 **OPPO Sans**（避免主题商店字体抢占优先级）。
3. 前往 [Releases](https://github.com/LikeZHY/LiteFont/releases) 下载最新的 `LiteFont_v*.zip`，在 KernelSU / Magisk / APatch 中刷入并重启。

### 2. 通过 WebUI 配置字体

1. 在 Root 管理器中点击 **LiteFont → WebUI** 打开界面。
2. 点击 **「主字体 → 选择」**，在内置文件浏览器中挑选手机里的 `.ttf` / `.otf` 字体。
3. （可选）按需设置独立英文、等宽或 Emoji 字体；留空则英文完整跟随主字体、等宽/Emoji 保持系统原生。
4. （可选）如需按档位校准可变字体粗细，展开 **「高级配置 · 字重微调与 XML」** 开启微调；ColorOS 下使用模块自定义字重时，请将系统「字体粗细」保持在默认标准档（若仅需整体加粗/变细，建议关闭模块微调、直接使用系统自带滑块）。
5. 点击底部 **「应用并重启」**（完整重启）即可全局生效。

### 3. 手动放置字体（无需 WebUI）

将字体放入 `/data/adb/modules/LiteFont/FONTS/`：

| 文件名 | 槽位用途 |
| --- | --- |
| `main.ttf` | 主字体（必选，默认完整覆盖简/繁/英） |
| `en.ttf` | 独立英文与数字（可选） |
| `mono.ttf` | 等宽字体 `DroidSansMono.ttf`（可选） |
| `emoji.ttf` | Emoji 表情 `NotoColorEmoji.ttf`（可选） |

随后执行 `sh /data/adb/modules/LiteFont/apply.sh` 并重启手机即可生效（推荐直接使用 WebUI 操作）。

---

## 卸载与恢复

LiteFont 全程采用纯 Systemless 方式运行，**不会修改 `/system` 分区或系统字体设置**。在 Root 管理器中卸载模块并重启手机，即可 100% 彻底恢复原厂字体与系统配置，不留任何残留。

---

## 本地构建

```bash
# 直接打包（使用预编译的 module/zygisk/arm64-v8a.so）
node build.mjs

# 如修改了 native/src/litefont.cpp，设置 ANDROID_NDK_HOME 后重新编译并打包
ANDROID_NDK_HOME=/path/to/android-ndk-r27c node build.mjs
```

---

## 目录结构

```text
LiteFont/
├── build.mjs                    # 零依赖打包与 SHA256 生成脚本
├── native/src/
│   ├── litefont.cpp             # 极简 Zygisk 字体预热器
│   └── zygisk.hpp               # Zygisk API v4 头文件
└── module/
    ├── module.prop
    ├── customize.sh             # 安装与原生 XML 备份/升级继承
    ├── apply.sh                 # 原子安装、权限/SELinux 修复与 NoMount 热刷新
    ├── uninstall.sh
    ├── tools/xml-patch.awk      # 纯 POSIX awk 本机 XML 最小化修补器
    ├── zygisk/arm64-v8a.so      # 预编译 6.7 KB 预热库
    └── webroot/                 # Material You (M3) 零框架双页 WebUI
```

---

## 致谢与许可

- Zygisk API 头文件 [`zygisk.hpp`](./native/src/zygisk.hpp) 来自 [topjohnwu/zygisk-module-sample](https://github.com/topjohnwu/zygisk-module-sample)。
- 字体预热思路参考了 [JingMatrix/FontLoader](https://github.com/JingMatrix/FontLoader) 与 ColorOS 字体体系实践。
- 本项目基于 [MIT License](./LICENSE) 开源。

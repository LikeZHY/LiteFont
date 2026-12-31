# LiteFont 更新日志

## v1.0.8
- **新增 SFNT 字体元数据极速解析**：按 4 KB 块定位读取字体表头（零大文件内存占用），直接在槽位卡片显示**字体真实名称、可变 `wght` 轴范围（支持一键套用原生区间）或静态单字重标记**，并自动预警 `.ttc` 集合文件与易引发锁屏/标题裁切的异常垂直度量（`hhea`）；
- **新增「OverlayFS + 模块卸载（Umount）」冲突检测与提醒**：检测到非 VFS 挂载且开启 `kernel_umount` / 排除列表卸载时，在 WebUI 首页自动提示对「系统桌面」与「系统界面」关闭卸载模块，避免动态字重场景出现 Glyph ID 字符错位；
- **完善 Zygisk 预热器**：内置完整 9 个核心路径（新增 `/system/fonts/Roboto-Regular.ttf`），移除 Zygote SELinux 下不可读的 `preload.list` 冗余逻辑，体积更精简；
- **增强 `HybridMount` 兼容性**：开启 XML 修补生成 `system/system_ext` 时自动维护顶级 `system_ext` 软链（恢复零 XML 时同步清理），兼容新老版本 `HybridMount`；
- **文档与界面截图更新**：README 补充高频 FAQ 避坑说明与新版 WebUI 预览图。

## v1.0.7
- **修复 `meta-overlayfs` 挂载下修改字体/字重不生效的问题**（#2）：自动检测 KernelSU `meta-overlayfs` 双目录 ext4 镜像（`/data/adb/metamodule/mnt/LiteFont`），将字体与 XML 原子同步写入镜像并规范化为顶级 `system_ext/` 路径，防止遮蔽 `/system/system_ext` 软链；
- **完善 ColorOS `fonts_base.xml` 与 `fonts_ule.xml` 字重修补**：开启字重微调时自动展开 `fonts_base.xml` 的 `sans-serif` 9 档映射并补齐 `fonts_ule.xml` 的 `weight="400"` 字重轴，同时在 WebUI 提示 ColorOS 系统「字体粗细」滑块会覆盖模块 XML 配置；
- **修复预览页「当前系统字体」字重显示偏差**（#2）：移除该模式下强制注入的 `font-variation-settings`，避免 CSS 绕过系统 `fonts.xml` 的 `stylevalue` 映射；
- **大幅优化内置文件选择器流畅度**（#1）：重构目录遍历脚本消除每文件 `basename` 子进程 fork，配合 `DocumentFragment` 批量渲染与异步竞态保护，解决大目录卡顿延迟；
- **明确兼容范围**：专注支持 **ColorOS 16 / 17** 与 **永久 Root**（完整重启生效，不支持临时 Root / 软重启）。

## v1.0.6
- 移除 `action.sh`，去除模块在 KernelSU / Magisk 列表中的「执行」按钮，统一通过 WebUI 进行字体选择与应用操作，界面更简洁。

## v1.0.5
- 新增 `module.yaml` 与 512×512 商店图标，适配 KernelSU 官方模块商店（不可变 Release）；
- 新增 `updateJson` 在线检查更新支持，KernelSU / Magisk 管理器内可直接检测并更新后续版本。

## v1.0.4
- 预览页支持**免重启实时预览已选新字体**：通过 `webroot/_preview/` 同分区硬链（0 额外磁盘占用）+ 浏览器原生 `FontFace` 流式加载，支持主字体 / 独立英文 / 等宽 / Emoji 4 槽位；
- 预览页顶部新增「已选新字体 / 当前系统字体」一键对比切换，并支持将高级配置中的字重微调实时叠加到 9 档对照表中预览；
- 卸载脚本同步清理 `webroot/_preview/` 预览目录。

## v1.0.3
- WebUI 高级配置新增「同步替换 `Roboto-Regular.ttf`」可选开关（默认关闭，保护系统窄体与西文兜底）；
- Zygisk 预热器优化为仅预热实际替换的核心字体，跳过未替换的原生等宽 / Emoji / Roboto；
- WebUI 新增超大主字体（> 35 MB）温和提示；
- 完善 `WGHT_MODE=1/2/3` 恒等映射自动跳过 XML 覆写。

## v1.0.2
- WebUI 文件选择器默认目录改为 `/sdcard`（内部存储根目录）。

## v1.0.1
- 统一 `umask 022` 与目录 `0755` 权限；
- 新增零改动自动跳过 XML 覆写；
- NoMount 环境下自动热刷新 VFS 规则，消除 `(deleted)` 失效引用。

## v1.0.0
- 首个公开版本：完整保留主字体不裁剪、NoMount 原子替换与硬链省空间、按需最小化修补本机原生 XML、极简 Zygisk 字体预热与 Material You 双页 WebUI。

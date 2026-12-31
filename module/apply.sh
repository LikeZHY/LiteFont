#!/system/bin/sh
# LiteFont apply.sh — 原子应用字体与按需最小化修补本机 XML
# 用法: sh apply.sh [模块目录]
# 设计原则:
#   1. 主字体完整保留、绝不强行裁剪 CJK，避免 12.0 式回退错乱
#   2. 兼容 NoMount / Hybrid Mount VFS: 每个槽位先生成独立新 inode，再硬链 + 原子 rename，不原地截断
#   3. 显式设置 umask 022、0755/0644 与正确的 SELinux 上下文 (system_file / system_font_fallback_file)
#   4. 自动适配 KernelSU meta-overlayfs 双目录 ext4 镜像 (/data/adb/metamodule/mnt/LiteFont) 及顶级 system_ext/
#   5. 默认零 XML 覆写；仅在开启字重微调且实际有改动、或显式勾选 font_fallback 接管时，基于本机原生 XML 定向修补

umask 022

MODDIR="${1:-${0%/*}}"
[ -d "$MODDIR" ] || MODDIR="/data/adb/modules/LiteFont"
NM_BIN="/data/adb/modules/nomount/bin/nm"
META_IMG="/data/adb/metamodule/modules.img"
META_MNT="/data/adb/metamodule/mnt"

FONTS_DIR="$MODDIR/FONTS"
CONFIG_FILE="$FONTS_DIR/config.env"
BACKUP_ORIG="$MODDIR/backup/orig"
PATCH_AWK="$MODDIR/tools/xml-patch.awk"

# 检测是否处于 KernelSU meta-overlayfs 双目录镜像模式
USE_META_OVERLAYFS=0
if [ -f "$META_IMG" ] && [ ! -f "/data/adb/metamodule/disable" ]; then
    USE_META_OVERLAYFS=1
fi

# 检测是否处于 HybridMount 环境 (兼容新老版本的顶级 system_ext -> ./system/system_ext 软链约定)
IS_HYBRID_MOUNT=0
if [ "$USE_META_OVERLAYFS" -eq 0 ]; then
    if [ "${HYBRID_MOUNT:-}" = "true" ] || [ -d "/data/adb/modules/hybrid_mount" ] || [ -d "/data/adb/hybrid-mount" ]; then
        IS_HYBRID_MOUNT=1
    fi
fi

# 决定分区覆写写入根目录:
# - WebUI 运行期 + meta-overlayfs: 直接原子写入 /data/adb/metamodule/mnt/LiteFont (并采用顶级 system_ext/)
# - 刷入期 (customize.sh) + meta-overlayfs: 写入 $MODDIR (采用顶级 system_ext/)，由 metainstall.sh 复制进镜像
# - NoMount / Magisk / 标准挂载: 写入 $MODDIR (采用 system/system_ext/)
OVERLAY_ROOT="$MODDIR"
if [ "$USE_META_OVERLAYFS" -eq 1 ]; then
    if [ "$MODDIR" = "/data/adb/modules/LiteFont" ]; then
        if ! mountpoint -q "$META_MNT" 2>/dev/null; then
            mkdir -p "$META_MNT"
            command -v chcon >/dev/null 2>&1 && chcon u:object_r:ksu_file:s0 "$META_IMG" 2>/dev/null || true
            if ! mount -t ext4 -o loop,rw,noatime "$META_IMG" "$META_MNT" 2>/dev/null; then
                echo "[✗] 无法挂载 meta-overlayfs 模块镜像 ($META_IMG)"
                exit 1
            fi
        fi
        OVERLAY_ROOT="$META_MNT/LiteFont"
        mkdir -p "$OVERLAY_ROOT"
        chmod 0755 "$OVERLAY_ROOT" 2>/dev/null || true
    fi
    SYS_FONT_DIR="$OVERLAY_ROOT/system/fonts"
    SYS_ETC_DIR="$OVERLAY_ROOT/system/etc"
    SYSEXT_ROOT="$OVERLAY_ROOT/system_ext"
    SYSEXT_ETC_DIR="$SYSEXT_ROOT/etc"
    # 清理旧版可能残留在 system/system_ext 的目录，防止 OverlayFS 遮蔽 /system/system_ext 软链
    rm -rf "$OVERLAY_ROOT/system/system_ext" "$MODDIR/system/system_ext" 2>/dev/null || true
else
    SYS_FONT_DIR="$OVERLAY_ROOT/system/fonts"
    SYS_ETC_DIR="$OVERLAY_ROOT/system/etc"
    SYSEXT_ROOT="$OVERLAY_ROOT/system/system_ext"
    SYSEXT_ETC_DIR="$SYSEXT_ROOT/etc"
fi

# 默认配置
WGHT_MODE=0
WGHT_MIN=100
WGHT_MAX=900
WGHT_OFFSET=0
WGHT_MAP="100:100,200:200,300:300,400:400,500:500,600:600,700:700,800:800,900:900"
PATCH_FALLBACK=0
PATCH_OPSANS=1
PATCH_ROBOTO=0

# 临时文件清理
TMP_CLEANUP=""
cleanup() {
    if [ -n "$TMP_CLEANUP" ]; then
        for f in $TMP_CLEANUP; do
            rm -f "$f" 2>/dev/null || true
        done
    fi
}
trap cleanup 0
trap 'cleanup; exit 1' HUP INT TERM

register_tmp() {
    TMP_CLEANUP="$TMP_CLEANUP $1"
}

# 安全读取 config.env (仅接受白名单键，防止注入)
load_config() {
    [ -f "$CONFIG_FILE" ] || return 0
    local line="" k="" v=""
    while IFS= read -r line || [ -n "$line" ]; do
        line="${line%%#*}"
        line="$(printf '%s' "$line" | tr -d '\r')"
        case "$line" in
            *=*)
                k="$(printf '%s' "${line%%=*}" | tr -d ' \t')"
                v="$(printf '%s' "${line#*=}" | tr -d ' \t')"
                case "$k" in
                    WGHT_MODE|WGHT_MIN|WGHT_MAX|PATCH_FALLBACK|PATCH_OPSANS|PATCH_ROBOTO)
                        case "$v" in ''|*[!0-9]*) continue ;; esac
                        eval "$k=\"\$v\""
                        ;;
                    WGHT_OFFSET)
                        case "$v" in ''|*[!0-9+-]*) continue ;; esac
                        WGHT_OFFSET="$v"
                        ;;
                    WGHT_MAP)
                        case "$v" in *[!0-9:,]*) continue ;; esac
                        WGHT_MAP="$v"
                        ;;
                esac
                ;;
        esac
    done <"$CONFIG_FILE"
}

# 修复文件权限与 SELinux 标签
fix_perm_selinux() {
    local target="$1"
    local ctx="${2:-u:object_r:system_file:s0}"
    chmod 0644 "$target" 2>/dev/null || return 1
    if command -v chcon >/dev/null 2>&1; then
        chcon "$ctx" "$target" 2>/dev/null || true
    fi
}

# 原子安装一组共享同一源字体的目标文件:
# 先把源字体复制一份到目标目录内的独立 staging 文件 (创建全新 inode，与 FONTS/ 解耦),
# 再用硬链 + 原子 mv 替换全部目标名，既兼容 NoMount VFS 避免 SIGBUS，又节省数倍存储空间。
atomic_install_group() {
    local src="$1"
    shift
    [ -f "$src" ] || return 1

    mkdir -p "$SYS_FONT_DIR"
    local stage="$SYS_FONT_DIR/.stage-$$-$(date +%s 2>/dev/null || echo 0).ttf"
    register_tmp "$stage"
    rm -f "$stage"

    if ! cp -f "$src" "$stage"; then
        echo "[✗] 复制字体失败: $src"
        return 1
    fi
    fix_perm_selinux "$stage" "u:object_r:system_file:s0" || {
        echo "[✗] 设置字体权限失败"
        return 1
    }

    local name="" tmp="" dest=""
    for name in "$@"; do
        [ -z "$name" ] && continue
        dest="$SYS_FONT_DIR/$name"
        tmp="$SYS_FONT_DIR/.${name}.tmp.$$"
        register_tmp "$tmp"
        rm -f "$tmp"

        # 优先硬链共享新 inode (0 额外占用); 若文件系统不支持硬链则回退复制
        if ! ln "$stage" "$tmp" 2>/dev/null; then
            if ! cp -f "$stage" "$tmp"; then
                echo "[✗] 写入 $name 失败"
                return 1
            fi
            fix_perm_selinux "$tmp" "u:object_r:system_file:s0"
        fi

        if ! mv -f "$tmp" "$dest"; then
            echo "[✗] 原子替换 $name 失败"
            return 1
        fi
        echo "[✓] 已安装: $name"
    done

    rm -f "$stage"
    return 0
}

# 原子写入单个配置文件 (用于 XML)
atomic_write_file() {
    local src_tmp="$1"
    local dest="$2"
    local ctx="${3:-u:object_r:system_file:s0}"

    mkdir -p "$(dirname "$dest")"
    fix_perm_selinux "$src_tmp" "$ctx" || return 1
    mv -f "$src_tmp" "$dest"
}

# 确保本机原生 XML 备份存在 (只在缺失时备份，绝不覆盖已有原生备份)
ensure_orig_xml_backup() {
    mkdir -p "$BACKUP_ORIG"
    local pairs="
/system/etc/fonts.xml:fonts.xml
/system/etc/font_fallback.xml:font_fallback.xml
/system_ext/etc/fonts_base.xml:fonts_base.xml
/system_ext/etc/fonts_ule.xml:fonts_ule.xml
"
    local pair="" src="" dst=""
    for pair in $pairs; do
        src="${pair%%:*}"
        dst="$BACKUP_ORIG/${pair#*:}"
        if [ ! -f "$dst" ] && [ -f "$src" ]; then
            cp -f "$src" "$dst" 2>/dev/null && chmod 0644 "$dst" 2>/dev/null || true
        fi
    done
}

# 安全移除模块内覆写文件: 若 NoMount 正在运行，先撤销对应 VFS 重定向规则再删文件，避免重启前 ENOENT
safe_remove_overlay() {
    local real_path="$1"
    local vpath="$2"
    if [ -n "$vpath" ] && [ -x "$NM_BIN" ]; then
        "$NM_BIN" rule del "$vpath" >/dev/null 2>&1 || true
    fi
    rm -f "$real_path" 2>/dev/null || true
}

# 同步 webroot/_preview/<slot>.ttf 硬链 (0 额外磁盘占用，供 WebUI 预览未重启的新字体)
sync_preview_links() {
    local pdir="$MODDIR/webroot/_preview"
    mkdir -p "$pdir"
    chmod 0755 "$pdir" 2>/dev/null || true
    local s="" src="" dst="" tmp="" ino_s="" ino_d=""
    for s in main en mono emoji; do
        src="$FONTS_DIR/$s.ttf"
        dst="$pdir/$s.ttf"
        if [ -f "$src" ]; then
            ino_s="$(stat -c '%i' "$src" 2>/dev/null || echo '')"
            ino_d="$(stat -c '%i' "$dst" 2>/dev/null || echo '')"
            if [ -z "$ino_s" ] || [ "$ino_s" != "$ino_d" ]; then
                tmp="$pdir/.$s.tmp.$$"
                register_tmp "$tmp"
                rm -f "$tmp"
                if ! ln "$src" "$tmp" 2>/dev/null; then
                    cp -f "$src" "$tmp" 2>/dev/null || continue
                fi
                chmod 0644 "$tmp" 2>/dev/null || true
                mv -f "$tmp" "$dst" 2>/dev/null || rm -f "$tmp"
            fi
        else
            rm -f "$dst" 2>/dev/null || true
        fi
    done
}

# 维护 HybridMount 顶级 system_ext -> ./system/system_ext 兼容软链
sync_hybrid_symlinks() {
    [ "$IS_HYBRID_MOUNT" -eq 1 ] || return 0
    if [ -d "$MODDIR/system/system_ext" ] && [ -d "/system_ext" ] && [ -L "/system/system_ext" ]; then
        if [ ! -e "$MODDIR/system_ext" ] && [ ! -L "$MODDIR/system_ext" ]; then
            ln -s "./system/system_ext" "$MODDIR/system_ext" 2>/dev/null || true
        fi
    else
        if [ -L "$MODDIR/system_ext" ]; then
            rm -f "$MODDIR/system_ext" 2>/dev/null || true
        fi
    fi
}

# 清理所有模块内 XML (恢复零 XML 覆写模式)
clear_module_xmls() {
    safe_remove_overlay "$SYS_ETC_DIR/fonts.xml" "/system/etc/fonts.xml"
    safe_remove_overlay "$SYS_ETC_DIR/font_fallback.xml" "/system/etc/font_fallback.xml"
    safe_remove_overlay "$SYSEXT_ETC_DIR/fonts_base.xml" "/system_ext/etc/fonts_base.xml"
    safe_remove_overlay "$SYSEXT_ETC_DIR/fonts_ule.xml" "/system_ext/etc/fonts_ule.xml"
    rmdir "$SYS_ETC_DIR" 2>/dev/null || true
    rmdir "$SYSEXT_ETC_DIR" "$SYSEXT_ROOT" 2>/dev/null || true
    sync_hybrid_symlinks
}

# 按配置执行本机原生 XML 最小化修补
apply_xml_patches() {
    # 恒等映射时等同于未开启字重微调，自动保持零 XML 覆写
    local eff_wght_mode="$WGHT_MODE"
    if [ "$eff_wght_mode" -eq 1 ] && [ "$WGHT_MIN" -eq 100 ] && [ "$WGHT_MAX" -eq 900 ]; then
        eff_wght_mode=0
    elif [ "$eff_wght_mode" -eq 2 ] && [ "$WGHT_OFFSET" -eq 0 ]; then
        eff_wght_mode=0
    elif [ "$eff_wght_mode" -eq 3 ] && [ "$WGHT_MAP" = "100:100,200:200,300:300,400:400,500:500,600:600,700:700,800:800,900:900" ]; then
        eff_wght_mode=0
    fi

    if [ "$eff_wght_mode" -eq 0 ] && [ "$PATCH_FALLBACK" -eq 0 ]; then
        clear_module_xmls
        echo "[*] 零 XML 覆写模式: 完整保留系统原生字体配置"
        return 0
    fi

    if [ ! -f "$PATCH_AWK" ]; then
        echo "[!] 缺少 tools/xml-patch.awk，跳过 XML 修补"
        return 1
    fi

    ensure_orig_xml_backup

    if [ "$eff_wght_mode" -ne 0 ]; then
        echo "[*] 应用可变字重微调 (模式=$eff_wght_mode, 偏移=$WGHT_OFFSET, 区间=$WGHT_MIN-$WGHT_MAX)..."
        local xml_list="
fonts.xml:$SYS_ETC_DIR/fonts.xml:/system/etc/fonts.xml
fonts_base.xml:$SYSEXT_ETC_DIR/fonts_base.xml:/system_ext/etc/fonts_base.xml
fonts_ule.xml:$SYSEXT_ETC_DIR/fonts_ule.xml:/system_ext/etc/fonts_ule.xml
"
        local item="" orig_name="" rest="" dest="" vpath="" orig="" tmp=""
        for item in $xml_list; do
            orig_name="${item%%:*}"
            rest="${item#*:}"
            dest="${rest%%:*}"
            vpath="${rest#*:}"
            orig="$BACKUP_ORIG/$orig_name"
            if [ ! -f "$orig" ]; then
                echo "[-] 本机无原生 $orig_name，跳过"
                continue
            fi
            mkdir -p "$(dirname "$dest")"
            tmp="$(dirname "$dest")/.${orig_name}.tmp.$$"
            register_tmp "$tmp"
            local do_expand=0
            [ "$orig_name" = "fonts_base.xml" ] && do_expand=1
            if awk -v task=wght \
                   -v wght_mode="$WGHT_MODE" \
                   -v wght_min="$WGHT_MIN" \
                   -v wght_max="$WGHT_MAX" \
                   -v wght_offset="$WGHT_OFFSET" \
                   -v wght_map="$WGHT_MAP" \
                   -v patch_opsans="$PATCH_OPSANS" \
                   -v expand_sans="$do_expand" \
                   -f "$PATCH_AWK" "$orig" >"$tmp"; then
                if [ -s "$tmp" ] && grep -q '</familyset>' "$tmp"; then
                    if cmp -s "$orig" "$tmp" 2>/dev/null; then
                        rm -f "$tmp"
                        safe_remove_overlay "$dest" "$vpath"
                        echo "[*] $orig_name 与原生一致，跳过覆写"
                    else
                        atomic_write_file "$tmp" "$dest" "u:object_r:system_file:s0" || {
                            echo "[✗] 写入 $orig_name 失败"
                            return 1
                        }
                        echo "[✓] 已修补原生 XML: $orig_name"
                    fi
                else
                    echo "[✗] 修补后的 $orig_name 校验异常，已中止写入"
                    rm -f "$tmp"
                    return 1
                fi
            else
                echo "[✗] awk 处理 $orig_name 失败"
                rm -f "$tmp"
                return 1
            fi
        done
    else
        safe_remove_overlay "$SYS_ETC_DIR/fonts.xml" "/system/etc/fonts.xml"
        safe_remove_overlay "$SYSEXT_ETC_DIR/fonts_base.xml" "/system_ext/etc/fonts_base.xml"
        safe_remove_overlay "$SYSEXT_ETC_DIR/fonts_ule.xml" "/system_ext/etc/fonts_ule.xml"
    fi

    if [ "$PATCH_FALLBACK" -eq 1 ]; then
        local fb_orig="$BACKUP_ORIG/font_fallback.xml"
        local fb_dest="$SYS_ETC_DIR/font_fallback.xml"
        if [ -f "$fb_orig" ]; then
            mkdir -p "$SYS_ETC_DIR"
            local fb_tmp="$SYS_ETC_DIR/.font_fallback.xml.tmp.$$"
            register_tmp "$fb_tmp"
            if awk -v task=fallback -f "$PATCH_AWK" "$fb_orig" >"$fb_tmp" && [ -s "$fb_tmp" ] && grep -q '</familyset>' "$fb_tmp"; then
                if cmp -s "$fb_orig" "$fb_tmp" 2>/dev/null; then
                    rm -f "$fb_tmp"
                    safe_remove_overlay "$fb_dest" "/system/etc/font_fallback.xml"
                    echo "[*] font_fallback.xml 与原生一致，跳过覆写"
                else
                    # 注意: Android 15-17 原生 font_fallback.xml 使用独立标签 system_font_fallback_file
                    atomic_write_file "$fb_tmp" "$fb_dest" "u:object_r:system_font_fallback_file:s0" || {
                        echo "[✗] 写入 font_fallback.xml 失败"
                        return 1
                    }
                    echo "[✓] 已最小化修补: font_fallback.xml (SELinux: system_font_fallback_file)"
                fi
            else
                echo "[✗] 修补 font_fallback.xml 失败，保持原样"
                rm -f "$fb_tmp"
            fi
        else
            echo "[-] 本机无 font_fallback.xml，跳过"
        fi
    else
        safe_remove_overlay "$SYS_ETC_DIR/font_fallback.xml" "/system/etc/font_fallback.xml"
    fi

    rmdir "$SYS_ETC_DIR" 2>/dev/null || true
    rmdir "$SYSEXT_ETC_DIR" "$SYSEXT_ROOT" 2>/dev/null || true
    sync_hybrid_symlinks
    return 0
}

# ---------- 主流程 ----------
echo "=== LiteFont 开始应用 ==="
if [ "$USE_META_OVERLAYFS" -eq 1 ]; then
    echo "[*] 检测到 meta-overlayfs 镜像模式，写入目标: $OVERLAY_ROOT"
fi
load_config
mkdir -p "$FONTS_DIR" "$SYS_FONT_DIR"

MAIN_FONT="$FONTS_DIR/main.ttf"
EN_FONT="$FONTS_DIR/en.ttf"
MONO_FONT="$FONTS_DIR/mono.ttf"
EMOJI_FONT="$FONTS_DIR/emoji.ttf"

if [ ! -f "$MAIN_FONT" ]; then
    echo "[!] 未找到主字体 FONTS/main.ttf，清理系统字体覆写并保持系统默认字体"
    for f in \
        SysSans-Hans-Regular.ttf SysFont-Hans-Regular.ttf \
        SysSans-Hant-Regular.ttf SysFont-Hant-Regular.ttf \
        SysSans-En-Regular.ttf SysFont-Regular.ttf SysFont-Static-Regular.ttf \
        OPSans-En-Regular.ttf Roboto-Regular.ttf \
        DroidSansMono.ttf NotoColorEmoji.ttf; do
        safe_remove_overlay "$SYS_FONT_DIR/$f" "/system/fonts/$f"
    done
    clear_module_xmls
    rmdir "$SYS_FONT_DIR" "$OVERLAY_ROOT/system" 2>/dev/null || true
    if [ "$OVERLAY_ROOT" != "$MODDIR" ]; then
        rm -rf "$MODDIR/system" "$MODDIR/system_ext" 2>/dev/null || true
    fi
    sync_preview_links
    rm -f "$MODDIR/preload.list" 2>/dev/null || true
    echo "[*] 已恢复为系统默认字体状态 (重启后生效)"
    exit 0
fi

# 1. 处理主字体与英文槽位
#    若未单独配置 en.ttf，则主字体完整统一映射到中/英全部目标 (绝不做破坏性 CJK 裁剪)
EN_TARGETS="SysSans-En-Regular.ttf SysFont-Regular.ttf SysFont-Static-Regular.ttf"
if [ "$PATCH_OPSANS" -eq 1 ]; then
    EN_TARGETS="$EN_TARGETS OPSans-En-Regular.ttf"
else
    safe_remove_overlay "$SYS_FONT_DIR/OPSans-En-Regular.ttf" "/system/fonts/OPSans-En-Regular.ttf"
fi
if [ "$PATCH_ROBOTO" -eq 1 ]; then
    EN_TARGETS="$EN_TARGETS Roboto-Regular.ttf"
else
    safe_remove_overlay "$SYS_FONT_DIR/Roboto-Regular.ttf" "/system/fonts/Roboto-Regular.ttf"
fi

if [ -f "$EN_FONT" ]; then
    echo "[*] 应用主字体 (简/繁中文)..."
    # shellcheck disable=SC2086
    atomic_install_group "$MAIN_FONT" \
        SysSans-Hans-Regular.ttf \
        SysFont-Hans-Regular.ttf \
        SysSans-Hant-Regular.ttf \
        SysFont-Hant-Regular.ttf || exit 1

    echo "[*] 应用独立英文字体..."
    # shellcheck disable=SC2086
    atomic_install_group "$EN_FONT" $EN_TARGETS || exit 1
else
    echo "[*] 应用全局主字体 (完整中英统一映射，零裁剪)..."
    # shellcheck disable=SC2086
    atomic_install_group "$MAIN_FONT" \
        SysSans-Hans-Regular.ttf \
        SysFont-Hans-Regular.ttf \
        SysSans-Hant-Regular.ttf \
        SysFont-Hant-Regular.ttf \
        $EN_TARGETS || exit 1
fi

# 2. 可选等宽字体
if [ -f "$MONO_FONT" ]; then
    echo "[*] 应用等宽字体..."
    atomic_install_group "$MONO_FONT" DroidSansMono.ttf || exit 1
else
    safe_remove_overlay "$SYS_FONT_DIR/DroidSansMono.ttf" "/system/fonts/DroidSansMono.ttf"
fi

# 3. 可选 Emoji 字体
if [ -f "$EMOJI_FONT" ]; then
    echo "[*] 应用 Emoji 字体..."
    atomic_install_group "$EMOJI_FONT" NotoColorEmoji.ttf || exit 1
else
    safe_remove_overlay "$SYS_FONT_DIR/NotoColorEmoji.ttf" "/system/fonts/NotoColorEmoji.ttf"
fi

# 4. 按需最小化修补本机原生 XML，并同步 WebUI 预览硬链
apply_xml_patches || exit 1
sync_preview_links

# 5. 清理旧版遗留的 preload.list (v1.0.8+ Zygisk 预热器已直接内置全部 9 个核心路径)
rm -f "$MODDIR/preload.list" 2>/dev/null || true

# 6. 修复所有覆写目录权限 (防止 WebUI umask 077 留下 0700 目录) 与 SELinux 上下文
if [ "$OVERLAY_ROOT" != "$MODDIR" ] && [ -d "$OVERLAY_ROOT" ]; then
    chmod 0755 "$OVERLAY_ROOT" 2>/dev/null || true
    command -v chcon >/dev/null 2>&1 && chcon u:object_r:system_file:s0 "$OVERLAY_ROOT" 2>/dev/null || true
fi
for d in "$OVERLAY_ROOT/system" "$SYS_FONT_DIR" "$SYS_ETC_DIR" "$SYSEXT_ROOT" "$SYSEXT_ETC_DIR"; do
    if [ -d "$d" ]; then
        chmod 0755 "$d" 2>/dev/null || true
        if command -v chcon >/dev/null 2>&1; then
            chcon u:object_r:system_file:s0 "$d" 2>/dev/null || true
        fi
    fi
done

# 6.5 若处于 meta-overlayfs 镜像模式且已直接写入镜像，清理模块元数据目录下的冗余旧 system/ 节省空间
if [ "$USE_META_OVERLAYFS" -eq 1 ] && [ "$OVERLAY_ROOT" != "$MODDIR" ]; then
    rm -rf "$MODDIR/system" "$MODDIR/system_ext" 2>/dev/null || true
    echo "[✓] 已同步至 meta-overlayfs 模块镜像 (完整重启后生效)"
fi

# 7. 若当前在已安装模块目录且 NoMount 处于活跃状态，自动刷新本模块 VFS 规则 (消除旧 inode 的 (deleted) 引用)
if [ "$MODDIR" = "/data/adb/modules/LiteFont" ] && [ "$USE_META_OVERLAYFS" -eq 0 ] && [ -x "$NM_BIN" ]; then
    if "$NM_BIN" version >/dev/null 2>&1; then
        "$NM_BIN" module unload "$MODDIR" >/dev/null 2>&1 || true
        if "$NM_BIN" module load "$MODDIR" >/dev/null 2>&1; then
            echo "[✓] 已热刷新 NoMount VFS 重定向规则"
        fi
    fi
fi

# 8. 记录上次应用时间戳
date '+%Y-%m-%d %H:%M:%S' >"$FONTS_DIR/.last_applied" 2>/dev/null || true
chmod 0644 "$FONTS_DIR/.last_applied" 2>/dev/null || true
echo "=== LiteFont 应用完成，重启手机后完全生效 ==="

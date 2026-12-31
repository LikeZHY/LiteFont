#!/system/bin/sh
# LiteFont customize.sh — 轻量安装脚本 (支持 Magisk / KernelSU / APatch)
umask 022
SKIPUNZIP=0

MODID="LiteFont"
OLD_MOD="/data/adb/modules/$MODID"

ui_print ""
ui_print "==============================="
ui_print "        LiteFont v1.0.8        "
ui_print "  轻量化换字体 + Zygisk 预热   "
ui_print "==============================="
ui_print ""

# 1. 环境信息展示
OPLUS_VER="$(getprop ro.build.version.oplusrom.display 2>/dev/null)"
[ -z "$OPLUS_VER" ] && OPLUS_VER="$(getprop ro.build.version.oplusrom 2>/dev/null)"
ANDROID_VER="$(getprop ro.build.version.release 2>/dev/null)"
SDK_VER="$(getprop ro.build.version.sdk 2>/dev/null)"
ui_print "[*] 系统: Android ${ANDROID_VER:-?} (SDK ${SDK_VER:-?})${OPLUS_VER:+ | ColorOS $OPLUS_VER}"

# 2. 检测挂载环境 (NoMount / 元模块)
if [ -L /data/adb/metamodule ] || [ -d /data/adb/modules/nomount ]; then
    META_TARGET="$(readlink -f /data/adb/metamodule 2>/dev/null || echo '')"
    if [ -n "$META_TARGET" ]; then
        ui_print "[✓] 检测到元模块: $(basename "$META_TARGET")"
    fi
fi

# 3. 检测 Zygisk 环境 (含 KernelSU / SukiSU 内置 Zygisk)
ZYGISK_OK=0
if [ -f /data/adb/ksu/.builtin_zygisk ]; then
    ui_print "[✓] 检测到管理器内置 Zygisk (字体预热可用)"
    ZYGISK_OK=1
else
    for zdir in /data/adb/modules/zygisksu /data/adb/modules/rezygisk /data/adb/modules/neozygisk; do
        if [ -d "$zdir" ] && [ ! -f "$zdir/disable" ] && [ ! -f "$zdir/remove" ]; then
            ui_print "[✓] 检测到独立 Zygisk 提供者: $(basename "$zdir")"
            ZYGISK_OK=1
            break
        fi
    done
    if [ "$ZYGISK_OK" -eq 0 ] && [ -f /data/adb/magisk.db ]; then
        ui_print "[*] Magisk 环境，请确保已启用 Zygisk 以获得字体预热"
    fi
fi
if [ "$ZYGISK_OK" -eq 0 ] && [ ! -f /data/adb/magisk.db ]; then
    ui_print "[!] 未检测到 Zygisk，开启卸载模块的应用可能需要 Zygisk 预热"
fi

# 4. 设置脚本权限
chmod 0755 "$MODPATH/apply.sh" "$MODPATH/uninstall.sh" 2>/dev/null || true
chmod 0644 "$MODPATH/tools/xml-patch.awk" 2>/dev/null || true
[ -f "$MODPATH/zygisk/arm64-v8a.so" ] && chmod 0644 "$MODPATH/zygisk/arm64-v8a.so" 2>/dev/null || true

# 5. 备份本机原生字体 XML (更新安装时优先继承旧模块中的原生备份，避免污染)
mkdir -p "$MODPATH/backup/orig" "$MODPATH/FONTS"
if [ -d "$OLD_MOD/backup/orig" ] && [ -f "$OLD_MOD/backup/orig/fonts.xml" ]; then
    cp -f "$OLD_MOD/backup/orig/"*.xml "$MODPATH/backup/orig/" 2>/dev/null || true
    ui_print "[✓] 已继承旧版保存的本机原生 XML 备份"
else
    for pair in \
        /system/etc/fonts.xml:fonts.xml \
        /system/etc/font_fallback.xml:font_fallback.xml \
        /system_ext/etc/fonts_base.xml:fonts_base.xml \
        /system_ext/etc/fonts_ule.xml:fonts_ule.xml; do
        src="${pair%%:*}"
        dst="$MODPATH/backup/orig/${pair#*:}"
        if [ -f "$src" ]; then
            cp -f "$src" "$dst" 2>/dev/null && chmod 0644 "$dst" 2>/dev/null || true
        fi
    done
    ui_print "[✓] 已备份本机原生字体 XML"
fi

# 6. 更新安装时继承用户已配置的字体与 config.env
if [ -d "$OLD_MOD/FONTS" ]; then
    INHERITED=0
    for f in main.ttf en.ttf mono.ttf emoji.ttf config.env; do
        if [ -f "$OLD_MOD/FONTS/$f" ] && [ ! -f "$MODPATH/FONTS/$f" ]; then
            if cp -f "$OLD_MOD/FONTS/$f" "$MODPATH/FONTS/$f"; then
                ui_print "[✓] 已继承: FONTS/$f"
                INHERITED=$((INHERITED + 1))
            fi
        fi
    done
    [ "$INHERITED" -gt 0 ] && ui_print "[*] 共继承 $INHERITED 项旧配置"
fi

# 7. 若已有主字体则立即执行应用，否则提示重启后打开 WebUI 选择字体
# 若旧版在 meta-overlayfs 镜像内遗留了 system/system_ext，顺手清理以免遮蔽软链
if [ -d "/data/adb/metamodule/mnt/$MODID/system/system_ext" ]; then
    rm -rf "/data/adb/metamodule/mnt/$MODID/system/system_ext" 2>/dev/null || true
fi
if [ -f "$MODPATH/FONTS/main.ttf" ]; then
    ui_print ""
    sh "$MODPATH/apply.sh" "$MODPATH"
else
    ui_print ""
    ui_print "[*] 当前未内置预置字体 (纯净轻量包)"
    ui_print "[*] 重启后在 KernelSU 打开 LiteFont WebUI 即可选择字体并一键应用！"
fi

ui_print ""
ui_print "[✓] 安装完成！"

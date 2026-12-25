#!/system/bin/sh
# LiteFont uninstall.sh — 卸载时清理模块运行目录（保留用户外部字体文件不动）
MODDIR="${0%/*}"
rm -rf "$MODDIR/backup" "$MODDIR/webroot/_preview" "$MODDIR/FONTS/.tmp-"* 2>/dev/null || true

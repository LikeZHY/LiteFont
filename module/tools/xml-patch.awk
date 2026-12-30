# LiteFont xml-patch.awk — 基于本机原生 XML 的最小化定向修补器 (纯 POSIX awk)
#
# 用法 1 (修补 fonts.xml / fonts_base.xml / fonts_ule.xml 的 wght 轴):
#   awk -v task=wght -v wght_mode=2 -v wght_min=100 -v wght_max=900 \
#       -v wght_offset=50 -v wght_map="100:100,..." -v patch_opsans=1 \
#       -f xml-patch.awk orig_fonts.xml > out_fonts.xml
#
# 用法 2 (最小化修补 Android 15-17 font_fallback.xml 的 zh-Hans / zh-Hant):
#   awk -v task=fallback -f xml-patch.awk orig_font_fallback.xml > out_font_fallback.xml

BEGIN {
    if (task == "") task = "wght"
    wght_mode += 0
    wght_min += 0
    wght_max += 0
    wght_offset += 0
    patch_opsans += 0
    expand_sans += 0
    if (wght_min < 1) wght_min = 100
    if (wght_max < 1) wght_max = 900
    if (wght_min > 1000) wght_min = 1000
    if (wght_max > 1000) wght_max = 1000
    if (wght_min > wght_max) {
        tmp = wght_min
        wght_min = wght_max
        wght_max = tmp
    }

    # 解析自定义 9 档映射: "100:150,200:250,..."
    n = split(wght_map, pairs, ",")
    for (i = 1; i <= n; i++) {
        if (split(pairs[i], kv, ":") == 2) {
            k = kv[1] + 0
            v = kv[2] + 0
            if (k >= 100 && k <= 1000 && v >= 1 && v <= 1000) {
                cmap[k] = v
            }
        }
    }

    in_comment = 0
    target_family = ""
    cur_weight = 0
    skip_font = 0
    skip_roboto_block = 0
}

function clamp(v, lo, hi) {
    if (v < lo) return lo
    if (v > hi) return hi
    return int(v + 0.5)
}

function map_weight(w,    v) {
    if (wght_mode == 1) {
        # 区间映射: 若 400 落在 [min, max] 内, 保持 400 为锚点做两段线性插值
        if (wght_min <= 400 && wght_max >= 400) {
            if (w <= 400) {
                v = wght_min + (400 - wght_min) * (w - 100) / 300.0
            } else if (w <= 900) {
                v = 400 + (wght_max - 400) * (w - 400) / 500.0
            } else {
                v = wght_max
            }
        } else {
            if (w >= 900) {
                v = wght_max
            } else {
                v = wght_min + (wght_max - wght_min) * (w - 100) / 800.0
            }
        }
        return clamp(v, 1, 1000)
    }
    if (wght_mode == 2) {
        # 整体粗细偏移
        return clamp(w + wght_offset, 1, 1000)
    }
    if (wght_mode == 3) {
        # 自定义映射
        if (w in cmap) return cmap[w]
        if (w == 1000 && (900 in cmap)) return cmap[900]
        return clamp(w, 1, 1000)
    }
    return w
}

# 去除注释内容仅用于状态识别, 输出始终保持原始行
function strip_comments(s,    out, pos, endpos) {
    out = ""
    while (length(s) > 0) {
        if (in_comment) {
            endpos = index(s, "-->")
            if (endpos == 0) {
                return out
            }
            in_comment = 0
            s = substr(s, endpos + 3)
        } else {
            pos = index(s, "<!--")
            if (pos == 0) {
                out = out s
                return out
            }
            out = out substr(s, 1, pos - 1)
            s = substr(s, pos + 4)
            in_comment = 1
        }
    }
    return out
}

function extract_attr(s, attr,    pat, pos, rest, qpos) {
    pat = attr "=\""
    pos = index(s, pat)
    if (pos == 0) return ""
    rest = substr(s, pos + length(pat))
    qpos = index(rest, "\"")
    if (qpos == 0) return ""
    return substr(rest, 1, qpos - 1)
}

{
    line = $0
    code = strip_comments(line)

    # 识别 <family ...>
    if (index(code, "<family") > 0) {
        fname = extract_attr(code, "name")
        flang = extract_attr(code, "lang")
        target_family = ""
        if (task == "wght") {
            if (fname == "sans-serif" || fname == "sys-sans-en") {
                target_family = fname
            } else if (patch_opsans == 1 && fname == "op-sans-en") {
                target_family = fname
            } else if (flang == "zh-Hans" || flang == "zh-Hant,zh-Bopo") {
                target_family = flang
            }
        } else if (task == "fallback") {
            if (flang == "zh-Hans" || flang == "zh-Hant,zh-Bopo") {
                target_family = flang
            }
        }
    }

    if (target_family != "") {
        if (task == "wght") {
            # ColorOS fonts_base.xml 的 sans-serif 默认为单行 Roboto-Regular.ttf (supportedAxes="wght,ital")，
            # 启用字重微调时将其展开为 9 档 SysFont-Regular.ttf，确保关闭系统动态字重后英数也完整走自定义字重
            if (expand_sans == 1 && target_family == "sans-serif") {
                if (skip_roboto_block) {
                    if (index(code, "</font>") > 0) {
                        skip_roboto_block = 0
                    }
                    next
                }
                if (index(code, "<font") > 0 && index(code, "Roboto-Regular.ttf") > 0 && index(code, "supportedAxes=") > 0) {
                    for (ew = 100; ew <= 900; ew += 100) {
                        nw = map_weight(ew)
                        printf "        <font weight=\"%d\" style=\"normal\">SysFont-Regular.ttf\n", ew
                        printf "            <axis tag=\"ital\" stylevalue=\"0\" />\n"
                        printf "            <axis tag=\"wdth\" stylevalue=\"100\" />\n"
                        printf "            <axis tag=\"wght\" stylevalue=\"%d\" />\n", nw
                        printf "        </font>\n"
                    }
                    if (index(code, "</font>") == 0) {
                        skip_roboto_block = 1
                    }
                    next
                }
            }
            if (index(code, "<font") > 0) {
                wstr = extract_attr(code, "weight")
                cur_weight = (wstr != "" ? wstr + 0 : 0)
                skip_font = (index(code, "fallbackFor=\"serif\"") > 0 ? 1 : 0)
            }
            if (!skip_font && cur_weight > 0 && index(code, "<axis") > 0 && index(code, "tag=\"wght\"") > 0) {
                new_w = map_weight(cur_weight)
                # 仅替换 stylevalue="..." 数值, 保留原始缩进与格式
                sub(/stylevalue="[0-9.]+"/, "stylevalue=\"" new_w "\"", line)
            }
            if (!skip_font && cur_weight > 0 && index(code, "</font>") > 0 && index(code, "SysFont-Static-Regular.ttf") > 0) {
                new_w = map_weight(cur_weight)
                # ColorOS fonts_ule.xml 的 weight="400" 默认无 wght 轴节点，改动时补齐
                if (new_w != cur_weight) {
                    sub(/<\/font>/, "\n            <axis tag=\"wght\" stylevalue=\"" new_w "\" />\n        </font>", line)
                }
            }
            if (index(code, "</font>") > 0) {
                cur_weight = 0
                skip_font = 0
            }
        } else if (task == "fallback") {
            if (index(code, "<font") > 0 && index(code, "fallbackFor=\"serif\"") == 0 && index(code, "NotoSansCJK-Regular.ttc") > 0) {
                if (target_family == "zh-Hans") {
                    line = "    <font weight=\"400\" style=\"normal\" supportedAxes=\"wght\">SysSans-Hans-Regular.ttf</font>"
                } else if (target_family == "zh-Hant,zh-Bopo") {
                    line = "    <font weight=\"400\" style=\"normal\" supportedAxes=\"wght\">SysSans-Hant-Regular.ttf</font>"
                }
            }
        }
    }

    if (index(code, "</family>") > 0) {
        target_family = ""
        cur_weight = 0
        skip_font = 0
        skip_roboto_block = 0
    }

    print line
}

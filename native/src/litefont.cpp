// LiteFont Zygisk Font Preloader (v1.0.3)
// 在 app specialize 之前调用 Typeface.nativeWarmUpCache 预热 LiteFont 挂载的字体，
// 使开启 DenyList / 卸载模块的应用也能从 Skia 缓存正常命中新字体。
//
// 注意: AOSP makeSkDataCached 以路径字符串为 key，因此不能按 inode 去重；
// 改为优先读取 apply.sh 生成的 preload.list，仅预热实际被 LiteFont 替换的路径
// (跳过未替换的原生 DroidSansMono / NotoColorEmoji / Roboto)，若清单不可读则回退默认列表。
// 完成后立即 DLCLOSE 卸载自身，零常驻内存与 Hook 开销。

#include <android/log.h>
#include <fcntl.h>
#include <jni.h>
#include <string.h>
#include <unistd.h>

#include "zygisk.hpp"

using zygisk::Api;
using zygisk::AppSpecializeArgs;
using zygisk::ServerSpecializeArgs;

#define LOG_TAG "LiteFont"
#define LOGD(...) __android_log_print(ANDROID_LOG_DEBUG, LOG_TAG, __VA_ARGS__)
#define LOGW(...) __android_log_print(ANDROID_LOG_WARN, LOG_TAG, __VA_ARGS__)
#define LOGE(...) __android_log_print(ANDROID_LOG_ERROR, LOG_TAG, __VA_ARGS__)

static const char *const kPreloadListPath = "/data/adb/modules/LiteFont/preload.list";
static const char *const kFontPrefix = "/system/fonts/";
static constexpr size_t kFontPrefixLen = 14;

// 清单不可读时的安全兜底列表 (仅核心 ColorOS 槽位，避免白白预热未替换的原生 Emoji/Roboto)
static const char *const kFallbackFontFiles[] = {
    "/system/fonts/SysSans-Hans-Regular.ttf",
    "/system/fonts/SysFont-Hans-Regular.ttf",
    "/system/fonts/SysSans-Hant-Regular.ttf",
    "/system/fonts/SysFont-Hant-Regular.ttf",
    "/system/fonts/SysSans-En-Regular.ttf",
    "/system/fonts/SysFont-Regular.ttf",
    "/system/fonts/SysFont-Static-Regular.ttf",
    "/system/fonts/OPSans-En-Regular.ttf",
};

static bool WarmUpFont(JNIEnv *env, jclass typefaceCls, jmethodID methodId, const char *path) {
    if (access(path, R_OK) != 0) {
        return false;
    }

    jstring jPath = env->NewStringUTF(path);
    if (jPath == nullptr) {
        env->ExceptionClear();
        return false;
    }

    env->CallStaticVoidMethod(typefaceCls, methodId, jPath);
    env->DeleteLocalRef(jPath);

    if (env->ExceptionCheck()) {
        LOGW("warmUpCache failed: %s", path);
        env->ExceptionClear();
        return false;
    }
    return true;
}

static bool PreloadFromManifest(JNIEnv *env, jclass typefaceCls, jmethodID methodId,
                                int &loaded, int &total) {
    int fd = open(kPreloadListPath, O_RDONLY | O_CLOEXEC);
    if (fd < 0) {
        return false;
    }

    char buf[2048];
    ssize_t n = read(fd, buf, sizeof(buf) - 1);
    close(fd);
    if (n <= 0) {
        return false;
    }
    buf[n] = '\0';

    char *p = buf;
    while (*p != '\0') {
        char *line = p;
        while (*p != '\0' && *p != '\n' && *p != '\r') {
            p++;
        }
        char saved = *p;
        *p = '\0';
        if (strncmp(line, kFontPrefix, kFontPrefixLen) == 0 && line[kFontPrefixLen] != '\0') {
            total++;
            if (WarmUpFont(env, typefaceCls, methodId, line)) {
                loaded++;
            }
        }
        if (saved == '\0') break;
        p++;
        while (*p == '\n' || *p == '\r') p++;
    }
    return total > 0;
}

class LiteFontModule : public zygisk::ModuleBase {
public:
    void onLoad(Api *api, JNIEnv *env) override {
        this->api = api;
        this->env = env;
    }

    void preAppSpecialize([[maybe_unused]] AppSpecializeArgs *args) override {
        PreloadFonts();
        // 一次性预热完毕，立即卸载库，零常驻开销
        api->setOption(zygisk::Option::DLCLOSE_MODULE_LIBRARY);
    }

    void preServerSpecialize([[maybe_unused]] ServerSpecializeArgs *args) override {
        api->setOption(zygisk::Option::DLCLOSE_MODULE_LIBRARY);
    }

private:
    Api *api{};
    JNIEnv *env{};

    void PreloadFonts() {
        jclass typefaceCls = env->FindClass("android/graphics/Typeface");
        if (typefaceCls == nullptr) {
            env->ExceptionClear();
            LOGE("android/graphics/Typeface not found");
            return;
        }

        jmethodID methodId = env->GetStaticMethodID(
            typefaceCls, "nativeWarmUpCache", "(Ljava/lang/String;)V");
        if (methodId == nullptr) {
            env->ExceptionClear();
            LOGE("Typeface.nativeWarmUpCache not found");
            env->DeleteLocalRef(typefaceCls);
            return;
        }

        int loaded = 0;
        int total = 0;
        if (PreloadFromManifest(env, typefaceCls, methodId, loaded, total)) {
            LOGD("preloaded %d/%d fonts (manifest)", loaded, total);
        } else {
            for (const char *path : kFallbackFontFiles) {
                total++;
                if (WarmUpFont(env, typefaceCls, methodId, path)) {
                    loaded++;
                }
            }
            LOGD("preloaded %d/%d fonts (fallback)", loaded, total);
        }

        env->DeleteLocalRef(typefaceCls);
    }
};

REGISTER_ZYGISK_MODULE(LiteFontModule)

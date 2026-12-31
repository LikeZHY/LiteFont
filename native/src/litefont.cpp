// LiteFont Zygisk Font Preloader (v1.0.8)
// 在 app specialize 之前调用 Typeface.nativeWarmUpCache 预热 LiteFont 覆盖的核心字体路径，
// 使开启 DenyList / 模块卸载的应用也能从 Skia 路径缓存命中字体。
//
// 注意:
// 1. AOSP makeSkDataCached 以路径字符串为 key，因此不能按 inode 去重；
// 2. Zygote 受 SELinux 限制无法访问 /data/adb (0700)，因此直接内置全部 9 个核心路径
//    (未替换的 Roboto-Regular.ttf 原本就已被 Zygote 预加载，重复 warmUp 为 O(1) 零额外内存)；
// 3. 完成后立即 DLCLOSE 卸载自身，零常驻内存与 Hook 开销。

#include <android/log.h>
#include <jni.h>
#include <unistd.h>

#include "zygisk.hpp"

using zygisk::Api;
using zygisk::AppSpecializeArgs;
using zygisk::ServerSpecializeArgs;

#define LOG_TAG "LiteFont"
#define LOGD(...) __android_log_print(ANDROID_LOG_DEBUG, LOG_TAG, __VA_ARGS__)
#define LOGW(...) __android_log_print(ANDROID_LOG_WARN, LOG_TAG, __VA_ARGS__)
#define LOGE(...) __android_log_print(ANDROID_LOG_ERROR, LOG_TAG, __VA_ARGS__)

static const char *const kPreloadFontFiles[] = {
    "/system/fonts/SysSans-Hans-Regular.ttf",
    "/system/fonts/SysFont-Hans-Regular.ttf",
    "/system/fonts/SysSans-Hant-Regular.ttf",
    "/system/fonts/SysFont-Hant-Regular.ttf",
    "/system/fonts/SysSans-En-Regular.ttf",
    "/system/fonts/SysFont-Regular.ttf",
    "/system/fonts/SysFont-Static-Regular.ttf",
    "/system/fonts/OPSans-En-Regular.ttf",
    "/system/fonts/Roboto-Regular.ttf",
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
        for (const char *path : kPreloadFontFiles) {
            total++;
            if (WarmUpFont(env, typefaceCls, methodId, path)) {
                loaded++;
            }
        }
        LOGD("preloaded %d/%d fonts", loaded, total);

        env->DeleteLocalRef(typefaceCls);
    }
};

REGISTER_ZYGISK_MODULE(LiteFontModule)

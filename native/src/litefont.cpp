// LiteFont Zygisk Font Preloader
// 在 app specialize 之前调用 Typeface.nativeWarmUpCache 预热 LiteFont 挂载的字体，
// 使开启 DenyList / 卸载模块的应用也能从 Skia 缓存正常命中新字体。
// 完成后立即 DLCLOSE 卸载自身，零常驻内存与 Hook 开销。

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

// 仅列出 LiteFont 实际可能替换的 10 个系统字体路径；
// 未启用的槽位对应文件若被跳过或未覆写，按存在性安全预热。
static const char *const kLiteFontFiles[] = {
    "/system/fonts/SysSans-Hans-Regular.ttf",
    "/system/fonts/SysFont-Hans-Regular.ttf",
    "/system/fonts/SysSans-Hant-Regular.ttf",
    "/system/fonts/SysFont-Hant-Regular.ttf",
    "/system/fonts/SysSans-En-Regular.ttf",
    "/system/fonts/SysFont-Regular.ttf",
    "/system/fonts/SysFont-Static-Regular.ttf",
    "/system/fonts/OPSans-En-Regular.ttf",
    "/system/fonts/DroidSansMono.ttf",
    "/system/fonts/NotoColorEmoji.ttf",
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
        for (const char *path : kLiteFontFiles) {
            if (WarmUpFont(env, typefaceCls, methodId, path)) {
                loaded++;
            }
        }
        LOGD("preloaded %d/%zu fonts", loaded,
             sizeof(kLiteFontFiles) / sizeof(kLiteFontFiles[0]));

        env->DeleteLocalRef(typefaceCls);
    }
};

REGISTER_ZYGISK_MODULE(LiteFontModule)

// src/services/platform/screenOrientation.ts
// 屏幕方向锁：设置里选「跟随系统 / 竖屏 / 横屏」，选完就锁住，转动机身也不跟着转。
//
// 网页侧没有能力锁方向（iOS Safari 不支持 screen.orientation.lock），所以真正的开关在
// Swift 壳里：这里只负责记住选择，并通过 WKScriptMessageHandler 告诉原生端。
// 选择同时写 localStorage 与原生 UserDefaults：启动时原生端直接读自己的那份，
// 页面还没加载完就已经是对的方向，不会先横着闪一下再转过来。

export type ScreenOrientationLock = 'system' | 'portrait' | 'landscape';

const STORAGE_KEY = 'screen_orientation_lock';

type OrientationBridge = { postMessage: (value: string) => void };

const bridge = (): OrientationBridge | undefined => (
    typeof window === 'undefined'
        ? undefined
        : (window as unknown as {
            webkit?: { messageHandlers?: { orientationLock?: OrientationBridge } };
        }).webkit?.messageHandlers?.orientationLock
);

/** 只有 iOS 壳里有这个通道；桌面端与浏览器里不显示这一项。 */
export const hasScreenOrientationBridge = (): boolean => Boolean(bridge());

export const readScreenOrientationLock = (): ScreenOrientationLock => {
    try {
        const saved = localStorage.getItem(STORAGE_KEY);
        if (saved === 'portrait' || saved === 'landscape') return saved;
    } catch {
        // 隐私模式 / 存储被禁用：当作跟随系统
    }
    return 'system';
};

export const applyScreenOrientationLock = (value: ScreenOrientationLock): void => {
    try {
        localStorage.setItem(STORAGE_KEY, value);
    } catch {
        // 记不住也只是这次运行有效，原生端仍会照这次的选择锁住
    }
    bridge()?.postMessage(value);
};

/** App 启动时把上次的选择交给原生端。没有桥（桌面端）就什么也不做。 */
export const restoreScreenOrientationLock = (): void => {
    if (!hasScreenOrientationBridge()) return;
    bridge()?.postMessage(readScreenOrientationLock());
};

import { setStatusMessage } from '../../../stores/useStatusMessageStore';

// src/services/onlineMusic/account/dailySign.ts
// 打开 App 后问网关一句「今天签了没」，把答案变成一条提示。
//
// 签到本身不在这里做：网关在登录态第一次被问到时已经把「查会员 → 领当天 → 升级」跑完了
// （server.js 的 ensureDailyVip），这里只是把结果说出来——「今日已签到」或「签到成功」。
// 这样界面说的和账号实际状态永远是同一件事，不会出现前端说签了、后端没签。

/** 一次 App 启动只说一次：账号读取会重试，重试不该再弹一条。 */
let spoken = false;

const apiBase = (): string => {
    const configured = import.meta.env.MODE !== 'test'
        ? String(import.meta.env.VITE_KUGOU_API_BASE || '')
        : '';
    return configured || '/api/kugou';
};

type SignAction = 'signed' | 'already-signed' | 'failed' | 'signed-out' | 'unsupported' | 'unknown';

/**
 * 只有酷狗走这条路（概念版的每日签到）。其他平台或签过之后直接返回。
 * 失败不提示：网关下一首取址前还会补，播放时也不会因此中断。
 */
export const checkKugouDailySign = async (providerId: string, userId: string | number | undefined): Promise<void> => {
    if (providerId !== 'kugou' || spoken) return;
    spoken = true;

    try {
        const query = userId ? `?userid=${encodeURIComponent(String(userId))}` : '';
        const response = await fetch(`${apiBase()}/__signday${query}`, { credentials: 'include' });
        if (!response.ok) return;
        const body = await response.json() as { action?: SignAction; signed?: boolean };
        const action = body.action ?? 'unknown';

        if (action === 'signed') {
            setStatusMessage({
                type: 'success',
                text: '签到成功，获得 1 天畅听 VIP',
                providerId: 'kugou',
                durationMs: 3200,
            });
        } else if (action === 'already-signed') {
            setStatusMessage({
                type: 'info',
                text: '今日已签到',
                providerId: 'kugou',
                durationMs: 2600,
            });
        }
    } catch {
        // 网关还没起来或网络抖动：不打扰，签到会在下一首播放前补齐。
    }
};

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

type SignAction = 'signed' | 'already-signed' | 'member' | 'failed' | 'signed-out' | 'unsupported' | 'unknown';

/**
 * 只有酷狗走这条路（概念版的每日签到）。其他平台或签过之后直接返回。
 * 失败不提示：网关下一首取址前还会补，播放时也不会因此中断。
 */
export const checkKugouDailySign = async (
    providerId: string,
    userId: string | number | undefined,
    sessionCookie?: string,
): Promise<void> => {
    if (providerId !== 'kugou' || spoken) return;

    try {
        const params = new URLSearchParams();
        if (userId) params.set('userid', String(userId));
        // 页面在 127.0.0.1 上，发不到 .kugou.com 的 cookie；不带上它，网关只能干看着账本，
        // 签不了也答不出「今天签没签」。这串 cookie 和每次取地址时带的是同一份。
        if (sessionCookie) params.set('cookie', sessionCookie);
        const query = params.toString() ? `?${params.toString()}` : '';
        const response = await fetch(`${apiBase()}/__signday${query}`, { credentials: 'include' });
        // 网关还没起来（首启那一两秒）就先不算说过：账号读取还会再来一次，
        // 那次要能继续问，不然启动时网络抖一下，这一天都看不到提示。
        if (!response.ok) return;
        const body = await response.json() as { action?: SignAction; signed?: boolean };
        const action = body.action ?? 'unknown';
        // 没问出个所以然（网关还没签完、账本里也没有）就先不记作说过，下一次账号读取再问
        if (action === 'unknown' || action === 'failed') return;
        spoken = true;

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
        } else if (action === 'member') {
            // 账号本来就有会员：今天不需要签到，也不该说成「签到成功」
            setStatusMessage({
                type: 'info',
                text: 'VIP 有效，今日无需签到',
                providerId: 'kugou',
                durationMs: 2600,
            });
        }
    } catch {
        // 网关还没起来或网络抖动：不打扰，签到会在下一首播放前补齐。
    }
};

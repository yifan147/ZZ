import { setStatusMessage } from '../../../stores/useStatusMessageStore';

// src/services/onlineMusic/account/dailySign.ts
// 打开 App 后问网关一句「今天签了没」，把答案变成一条提示。
//
// 签到本身不在这里做：网关在登录态第一次被问到时已经把「查会员 → 领当天 → 升级」跑完了
// （server.js 的 ensureDailyVip），这里只是把结果说出来——签到成功、今日已签到、
// 或者**明确失败并说明为什么**。界面说的和账号实际状态永远是同一件事：没有拿到权益，
// 这里就不会出现「成功」两个字。

/** 一次 App 启动只给一条结论：账号读取会重试，重试不该再弹一条。 */
let spoken = false;
/** 正在问网关：重试按钮点两下也只跑一次。 */
let asking = false;

const apiBase = (): string => {
    const configured = import.meta.env.MODE !== 'test'
        ? String(import.meta.env.VITE_KUGOU_API_BASE || '')
        : '';
    return configured || '/api/kugou';
};

type SignAction =
    | 'signed'            // 今天这次签到完整走完，拿到了概念版权益
    | 'signed-partial'    // 那 1 天 VIP 到手了，但换成概念版权益失败
    | 'already-signed'
    | 'member'
    | 'failed'
    | 'signed-out'
    | 'unsupported'
    | 'unknown';

type SignReply = {
    action?: SignAction;
    signed?: boolean;
    /** 失败原因（网关给的分类型），例如 claim-refused / union-unreachable */
    reason?: string;
    /** 酷狗自己回的错误码，有就原样展示给用户 */
    code?: string;
};

/**
 * 失败要有解释。网关把失败拆成几种（连不上、酷狗拒绝、次数用完……），
 * 这里把它们翻成人话：第一行是什么坏了，第二行是接下来怎么办。
 */
const FAILURES: Record<string, { text: string; note: string }> = {
    'union-unreachable': {
        text: '签到失败：连不上酷狗',
        note: '网络没通，播放前会自动再试，也可以点「重试」',
    },
    'union-refused': {
        text: '签到失败：酷狗没有返回会员状态',
        note: '多半是登录态过期了，重新登录酷狗账号再试',
    },
    'claim-unreachable': {
        text: '签到失败：领取请求没送到酷狗',
        note: '网络中途断了，播放前会自动再试',
    },
    'claim-refused': {
        text: '签到失败：酷狗拒绝了今天的领取',
        note: '可能是今天的名额已领完，或账号被限制，可以到酷狗 App 里手动签一次',
    },
    'upgrade-unreachable': {
        text: '签到成功，但概念版权益没换到',
        note: '连不上酷狗升级接口，播放前会自动再试',
    },
    'upgrade-refused': {
        text: '签到成功，但概念版权益没换到',
        note: '酷狗没通过升级，稍后会自动再试一次',
    },
    'upgrade-failed': {
        text: '签到成功，但概念版权益没换到',
        note: '音质可能还是普通档，播放前会自动再试',
    },
    exhausted: {
        text: '签到失败：今天的重试次数用完了',
        note: '明天 0 点后会自动重试，也可以到酷狗 App 里手动签',
    },
    'signed-out': {
        text: '签到失败：没有读到登录的酷狗账号',
        note: '重新登录酷狗后再打开就会自动签',
    },
    'no-account': {
        text: '签到失败：没有读到登录的酷狗账号',
        note: '重新登录酷狗后再打开就会自动签',
    },
    unsupported: {
        text: '签到失败：当前不是酷狗概念版线路',
        note: '每日签到只走概念版，在设置里把酷狗切到概念版',
    },
};

const FAILURE_FALLBACK = {
    text: '签到失败：酷狗没有给出结果',
    note: '接口异常，播放前会自动再试，也可以点「重试」',
};

/** 用户在提示里点「重试」：清掉「说过一次」的闸，带着 force 再问一遍。 */
function retry(providerId: string, userId: string | number | undefined, sessionCookie?: string): void {
    spoken = false;
    void checkKugouDailySign(providerId, userId, sessionCookie, { force: true });
}

/** 重试没有问出结论：把转着的 loading 收成一句实话，别让它一直转。 */
function settleFailedRetry(
    providerId: string,
    userId: string | number | undefined,
    sessionCookie?: string,
): void {
    setStatusMessage({
        type: 'error',
        text: '签到失败：没有问到结果',
        note: '网关没拿到这次登录态，重新登录酷狗会更稳',
        providerId: 'kugou',
        durationMs: 6000,
        actionLabel: '重试',
        onAction: () => retry(providerId, userId, sessionCookie),
    });
}

/**
 * 只有酷狗走这条路（概念版的每日签到）。其他平台或已经说过结论就直接返回。
 *
 * force 是提示里的「重试」：用户明确要求再签一次，绕过当天次数上限。
 */
export const checkKugouDailySign = async (
    providerId: string,
    userId: string | number | undefined,
    sessionCookie?: string,
    options?: { force?: boolean },
): Promise<void> => {
    if (providerId !== 'kugou') return;
    const force = Boolean(options?.force);
    if (spoken && !force) return;
    if (asking) return;
    asking = true;
    if (force) {
        // 重试要串三次上游，慢网下好几秒：先给个动静，别让按钮看起来没反应
        setStatusMessage({
            type: 'info',
            text: '正在重新签到…',
            activity: 'loading',
            providerId: 'kugou',
            persistent: true,
        });
    }

    try {
        const params = new URLSearchParams();
        if (userId) params.set('userid', String(userId));
        // 页面在 127.0.0.1 上，发不到 .kugou.com 的 cookie；不带上它，网关只能干看着账本，
        // 签不了也答不出「今天签没签」。这串 cookie 和每次取地址时带的是同一份。
        if (sessionCookie) params.set('cookie', sessionCookie);
        if (force) params.set('force', '1');
        const query = params.toString() ? `?${params.toString()}` : '';
        const response = await fetch(`${apiBase()}/__signday${query}`, { credentials: 'include' });
        // 网关还没起来（首启那一两秒）就先不算说过：账号读取还会再来一次，
        // 那次要能继续问，不然启动时网络抖一下，这一天都看不到提示。
        if (!response.ok) {
            if (force) settleFailedRetry(providerId, userId, sessionCookie);
            return;
        }
        const body = await response.json() as SignReply;
        const action = body.action ?? 'unknown';
        // 网关自己也不知道（拿不到 cookie）：不编结果，留到下一次账号读取再问。
        // 重试时提示还挂着 loading，必须给它一个结局。
        if (action === 'unknown') {
            if (force) settleFailedRetry(providerId, userId, sessionCookie);
            return;
        }
        spoken = true;

        if (action === 'signed') {
            setStatusMessage({
                type: 'success',
                text: '签到成功，获得 1 天畅听 VIP',
                providerId: 'kugou',
                durationMs: 3200,
            });
            return;
        }

        if (action === 'signed-partial') {
            // 签到了，但没换成概念版权益：两件事分开说，不冒充全成功
            setStatusMessage({
                type: 'success',
                text: '已签到，但概念版权益没换到',
                note: '今天的 1 天 VIP 已到账，音质可能还是普通档，播放前会再试',
                providerId: 'kugou',
                durationMs: 5200,
                actionLabel: '重试',
                onAction: () => retry(providerId, userId, sessionCookie),
            });
            return;
        }

        if (action === 'already-signed') {
            setStatusMessage({
                type: 'info',
                text: '今日已签到',
                providerId: 'kugou',
                durationMs: 2600,
            });
            return;
        }

        if (action === 'member') {
            // 账号本来就有会员：今天不需要签到，也不该说成「签到成功」
            setStatusMessage({
                type: 'info',
                text: 'VIP 有效，今日无需签到',
                providerId: 'kugou',
                durationMs: 2600,
            });
            return;
        }

        // 剩下的是失败：说清为什么，并把酷狗自己的错误码原样附上
        const reason = body.reason || (action === 'unsupported' ? 'unsupported' : action === 'signed-out' ? 'signed-out' : '');
        const words = FAILURES[reason] || FAILURE_FALLBACK;
        setStatusMessage({
            type: 'error',
            text: words.text,
            note: words.note,
            ...(body.code ? { quote: { text: '酷狗返回 errcode ' + body.code, code: body.code } } : {}),
            providerId: 'kugou',
            durationMs: 7000,
            actionLabel: '重试',
            onAction: () => retry(providerId, userId, sessionCookie),
        });
    } catch {
        if (force) {
            // 重试时提示还挂着 loading：得给它一个结局，不然一直转
            setStatusMessage({
                type: 'error',
                text: '签到失败：连不上本地服务',
                note: '网关没起来或刚重启，稍后再试一次',
                providerId: 'kugou',
                durationMs: 5000,
                actionLabel: '重试',
                onAction: () => retry(providerId, userId, sessionCookie),
            });
        }
        // 非重试：网关还没起来或网络抖动，不打扰，签到会在下一首播放前补齐。
    } finally {
        asking = false;
    }
};

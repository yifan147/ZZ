#!/usr/bin/env python3
"""Build-time patches for the self-contained iOS build (kugou only).

Everything here is either required for the app to work at all, or a change that
is invisible on screen. Nothing touches what the user sees: no resolution, no
frame rate, no motion, no background layer, no blur quality.

  1. playable audio URL -> same-origin /__audio proxy (the CDN does not always
     agree on CORS, and the player element asks for crossOrigin="anonymous")
  2. lattice lyric runtime: stop re-writing Pixi properties that did not change.
     BlurFilter.strength's setter recomputes padding, and a padding change forces
     the filter's render target to be reallocated. The old code ran that every
     frame for every visible line even when the lyric was standing still, which
     is a steady stream of GPU allocation churn on a phone. Same pixels, fewer
     writes.
  3. lattice lyric scene: skip glow sprite writes while the glow is zero (that
     whole layer is not rendered then anyway), and hoist two per-glyph constants
     out of the per-frame inner loop.

Everything is opt-in on `window.__FOLIA_EMBEDDED__` where a behaviour changes,
so the same source still builds a correct plain-web bundle.

NetEase and QQ are not bundled at all in this build (FOLIA_BUNDLED_SOURCES=kugou).

Run from the Folia source root. Exits non-zero when a patch no longer applies, so
a silent upstream refactor fails the build instead of shipping a broken app.
"""

import sys
from pathlib import Path

FLAG = "__FOLIA_EMBEDDED__"


def patch(path: str, old: str, new: str, label: str) -> None:
    file = Path(path)
    if not file.is_file():
        sys.exit(f"[patch] missing {path}")
    text = file.read_text(encoding="utf-8")
    if new in text:
        print(f"[patch] {label}: already applied")
        return
    if text.count(old) != 1:
        sys.exit(f"[patch] {label}: anchor matched {text.count(old)} times in {path} (expected 1)")
    file.write_text(text.replace(old, new, 1), encoding="utf-8")
    print(f"[patch] {label}: ok")


AUDIO_OLD = """export const toPlayableAudioUrl = (rawUrl: string | null | undefined): string | null => {
    const url = toSafePlaybackUrl(rawUrl);
    if (!url || !url.trim() || NON_MEDIA_URL_SCHEME.test(url)) return null;
    return url;
};"""

AUDIO_NEW = """export const toPlayableAudioUrl = (rawUrl: string | null | undefined): string | null => {
    const url = toSafePlaybackUrl(rawUrl);
    if (!url || !url.trim() || NON_MEDIA_URL_SCHEME.test(url)) return null;
    // 自包含包：音频走同源代理。播放元素带 crossOrigin="anonymous"，酷狗 CDN 的响应头
    // 并不总是带 CORS，跨源会被浏览器直接拒绝（界面显示「未返回音频」）。
    // 代理同时补上 Referer，并复用 keep-alive 连接（拖动进度条不再重新握手）。
    const embedded = typeof window !== 'undefined'
        && (window as unknown as { __FOLIA_EMBEDDED__?: boolean }).__FOLIA_EMBEDDED__ === true;
    if (!embedded) return url;
    if (!/^https?:\\/\\//i.test(url)) return url;
    if (/^https?:\\/\\/(127\\.0\\.0\\.1|localhost)(:|\\/|$)/i.test(url)) return url;
    return `/__audio?u=${encodeURIComponent(url)}`;
};"""

# ---------------------------------------------------------------- Pixi 写入收敛

TRACK_OLD = """                const { rtl, width: columnWidth } = track.view.layout;
                track.view.container.pivot.x = rtl ? columnWidth : 0;
                track.view.container.position.set(typography.padding + (rtl ? columnWidth : 0), track.y);
                track.view.container.scale.set(track.scale); track.view.container.alpha = track.alpha;
                track.view.container.zIndex = track.status === 'active' ? 4 : track.status === 'waiting' ? 2 : 1;
                track.view.blur.strength = quiet ? 0 : track.blur;
                track.view.blur.enabled = !quiet && track.blur > 0.05;"""

TRACK_NEW = """                const { rtl, width: columnWidth } = track.view.layout;
                // 只在真的变了才写进 Pixi。BlurFilter.strength 的 setter 会重算 padding，
                // padding 一变这个滤镜的 render target 就要重新分配；歌词站着不动时旧代码
                // 每帧照样调一遍，等于持续制造 GPU 资源抖动（画面看不出变化，帧率会掉）。
                // 这里只是省掉无效写入，画出来的东西和原来逐像素一致。
                const container = track.view.container;
                const pivotX = rtl ? columnWidth : 0;
                if (container.pivot.x !== pivotX) container.pivot.x = pivotX;
                const posX = typography.padding + (rtl ? columnWidth : 0);
                if (container.position.x !== posX || container.position.y !== track.y) container.position.set(posX, track.y);
                if (container.scale.x !== track.scale) container.scale.set(track.scale);
                if (container.alpha !== track.alpha) container.alpha = track.alpha;
                const zLevel = track.status === 'active' ? 4 : track.status === 'waiting' ? 2 : 1;
                if (container.zIndex !== zLevel) container.zIndex = zLevel;
                const blurStrength = quiet ? 0 : track.blur;
                if (track.view.blur.strength !== blurStrength) track.view.blur.strength = blurStrength;
                const blurOn = !quiet && track.blur > 0.05;
                if (track.view.blur.enabled !== blurOn) track.view.blur.enabled = blurOn;"""

SOFTNESS_OLD = """        const maxText = status === 'active' ? Infinity : type.lineHeight * 2;
        let glowing = false;"""

SOFTNESS_NEW = """        const maxText = status === 'active' ? Infinity : type.lineHeight * 2;
        // 只跟字号有关，却原来每个字每帧重算一次。
        const pieceSoftness = resolveMonetSweepEdgeSoftness(type.fontPx);
        let glowing = false;"""

SOFTNESS_USE_OLD = """            const softness = resolveMonetSweepEdgeSoftness(type.fontPx);
            const front = resolveMonetSweepEnd(width, piece.offsets.at(-1) ?? 0, softness);"""

SOFTNESS_USE_NEW = """            const softness = pieceSoftness;
            const front = resolveMonetSweepEnd(width, piece.offsets.at(-1) ?? 0, softness);"""

SPRITE_Y_OLD = """            view.sprite.y = y - view.pad; view.glow.forEach(sprite => { sprite.y = view.sprite.y; });"""

SPRITE_Y_NEW = """            const spriteY = y - view.pad;
            // 位置没变就不用写；顺手把 forEach 的箭头函数去掉 —— 那个闭包每帧每字新建一个。
            if (view.sprite.y !== spriteY) {
                view.sprite.y = spriteY;
                for (let g = 0; g < view.glow.length; g++) view.glow[g].y = spriteY;
            }"""

GLOW_OLD = """            glowing ||= glowAlpha > 0;
            for (const sprite of view.glow) {
                sprite.alpha = glowAlpha;
                sprite.tint = (r << 16) | (g << 8) | b;
            }"""

GLOW_NEW = """            glowing ||= glowAlpha > 0;
            // 没有辉光时 near / far 两层都是 renderable = false，不会进渲染；这一帧的 tint 和
            // alpha 写了也是白写。有辉光时颜色没变也不必重设 —— 省的是每字每帧两次 Pixi 写入。
            if (glowAlpha > 0) {
                const tint = (r << 16) | (g << 8) | b;
                for (const sprite of view.glow) {
                    if (sprite.alpha !== glowAlpha) sprite.alpha = glowAlpha;
                    if (sprite.tint !== tint) sprite.tint = tint;
                }
            } else {
                for (const sprite of view.glow) if (sprite.alpha !== 0) sprite.alpha = 0;
            }"""

LATTICE_RUNTIME = "src/components/app/lattice/lyrics/createLatticeLyricRuntime.ts"
LATTICE_SCENE = "src/components/app/lattice/lyrics/latticeLyricScene.ts"

TONE_CACHE_OLD = """    const tracks = new Map<string, Track>();"""

TONE_CACHE_NEW = """    const tracks = new Map<string, Track>();
    // 每个 (status, offset) 的色调在整首歌里都是常量，旧代码却每帧、每行现算一遍（含三次
    // Math.pow），算完只用一次就丢 —— 每秒几百个短命对象，全是给 GC 的。缓存后画面一致。
    const toneCache = new Map<string, ReturnType<typeof resolveMonetTone>>();
    const toneOf = (status: Track['status'], offset: number) => {
        const key = status + ':' + offset;
        let tone = toneCache.get(key);
        if (!tone) { tone = resolveMonetTone(status, offset); toneCache.set(key, tone); }
        return tone;
    };"""

TONE_USE_OLD = """                const tone = resolveMonetTone(track.status, track.offset);"""

TONE_USE_NEW = """                const tone = toneOf(track.status, track.offset);"""

ANCHOR_TONE_OLD = """                : Math.min(anchorTrack.view.layout.textHeight, typography.lineHeight * 2) * resolveMonetTone(anchorTrack.status, 0).scale) : 0;"""

ANCHOR_TONE_NEW = """                : Math.min(anchorTrack.view.layout.textHeight, typography.lineHeight * 2) * toneOf(anchorTrack.status, 0).scale) : 0;"""

EASE_OLD = """                const fade = quiet ? 1 : ease(Math.min(1, track.elapsed / 0.28));
                const blurFade = quiet ? 1 : ease(Math.min(1, track.elapsed / 0.32));"""

EASE_NEW = """                // 到点之后 ease(1) 恒为 1，不必每帧再解一次三次贝塞尔。
                const fade = quiet || track.elapsed >= 0.28 ? 1 : ease(track.elapsed / 0.28);
                const blurFade = quiet || track.elapsed >= 0.32 ? 1 : ease(track.elapsed / 0.32);"""


def main() -> None:
    patch("src/utils/appPlaybackHelpers.ts", AUDIO_OLD, AUDIO_NEW, "audio proxy")
    patch(LATTICE_RUNTIME, TRACK_OLD, TRACK_NEW, "lattice per-frame writes")
    patch(LATTICE_RUNTIME, TONE_CACHE_OLD, TONE_CACHE_NEW, "lattice tone cache")
    patch(LATTICE_RUNTIME, TONE_USE_OLD, TONE_USE_NEW, "lattice tone use")
    patch(LATTICE_RUNTIME, ANCHOR_TONE_OLD, ANCHOR_TONE_NEW, "lattice anchor tone")
    patch(LATTICE_RUNTIME, EASE_OLD, EASE_NEW, "lattice ease short-circuit")
    patch(LATTICE_SCENE, SOFTNESS_OLD, SOFTNESS_NEW, "lattice softness hoist")
    patch(LATTICE_SCENE, SOFTNESS_USE_OLD, SOFTNESS_USE_NEW, "lattice softness use")
    patch(LATTICE_SCENE, SPRITE_Y_OLD, SPRITE_Y_NEW, "lattice glyph y writes")
    patch(LATTICE_SCENE, GLOW_OLD, GLOW_NEW, "lattice glow writes")
    print("[patch] all applied")


if __name__ == "__main__":
    main()

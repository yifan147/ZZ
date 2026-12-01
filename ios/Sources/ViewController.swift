import UIKit
import WebKit

final class ViewController: UIViewController {
    private var webView: WKWebView!
    private var attempts = 0
    private let maxAttempts = 240  // 每次 0.5s，最多等 120s：首次启动要联网取匿名 token 与 xeapi 公钥
    private var loaded = false
    /// WebContent 进程被回收后的自愈计数：一分钟内超过三次就认为是真问题，不再无限重载。
    private var recoveryCount = 0
    private var lastRecovery = Date.distantPast

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = UIColor(red: 0.05, green: 0.05, blue: 0.07, alpha: 1)

        let config = WKWebViewConfiguration()
        config.allowsInlineMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = []
        config.websiteDataStore = .default()
        config.preferences.javaScriptCanOpenWindowsAutomatically = true
        // 只做一件事：告诉前端「API 就在本机」。音源自检里有条「手机怎么可能连到本机」
        // 的规则，在自包含包里是误判；播放地址也据此改走同源 /__audio 代理。
        //
        // 这里绝不再碰任何画质 / 帧率 / 动效相关的 localStorage —— 那些是内核观感，
        // 只能由用户自己在设置里调。下一段只负责把前两版误写入的值清掉。
        let bootScript = #"""
        window.__FOLIA_EMBEDDED__ = true;
        (function () {
          try {
            if (location.protocol !== 'http:') return;
            var ls = window.localStorage;
            if (!ls) return;
            // 回滚：v1.0.12 / v1.0.13 启动时替用户改过画布分辨率、帧率、动效、背景层。
            // 只在「确实是我们写的」标记存在时清，用户自己手动调过的值一律不动。
            if (ls.getItem('__folia_ios_tuned_v2') === '1') {
              ['lyric_render_quality',
               'visualizer_frame_rate',
               'visualizer_glow_blur_quantize',
               'theme_animation_intensity',
               'disable_home_dynamic_background',
               'disable_visualizer_geometric_background',
               'reduce_motion_follow_system'].forEach(function (k) {
                try { ls.removeItem(k); } catch (e) {}
              });
              ls.removeItem('__folia_ios_tuned');
              ls.removeItem('__folia_ios_tuned_v2');
            }
          } catch (e) {}
        })();
        """#
        config.userContentController.addUserScript(
            WKUserScript(
                source: bootScript,
                injectionTime: .atDocumentStart,
                forMainFrameOnly: false
            )
        )

        webView = WKWebView(frame: view.bounds, configuration: config)
        webView.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        webView.navigationDelegate = self
        webView.allowsBackForwardNavigationGestures = true
        webView.isOpaque = false
        webView.backgroundColor = view.backgroundColor
        webView.scrollView.contentInsetAdjustmentBehavior = .never
        view.addSubview(webView)

        if let loading = Bundle.main.url(forResource: "loading", withExtension: "html") {
            webView.loadFileURL(loading, allowingReadAccessTo: loading.deletingLastPathComponent())
        }

        poll()
    }

    override var prefersStatusBarHidden: Bool { true }
    override var preferredScreenEdgesDeferringSystemGestures: UIRectEdge { .bottom }

    private func poll() {
        guard let url = URL(string: "http://127.0.0.1:\(NodeRunner.port)/__health") else { return }
        var request = URLRequest(url: url)
        request.timeoutInterval = 2
        request.cachePolicy = .reloadIgnoringLocalAndRemoteCacheData

        URLSession.shared.dataTask(with: request) { [weak self] data, response, _ in
            guard let self else { return }
            var ready = false
            if let http = response as? HTTPURLResponse, http.statusCode == 200,
               let data,
               let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any] {
                ready = (json["booting"] as? Bool) == false
            }
            DispatchQueue.main.async {
                if ready {
                    self.enterApp()
                } else {
                    self.attempts += 1
                    if self.attempts < self.maxAttempts {
                        DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { self.poll() }
                    } else {
                        self.showFailure()
                    }
                }
            }
        }.resume()
    }

    private func enterApp() {
        guard !loaded else { return }
        loaded = true
        guard let page = URL(string: "http://127.0.0.1:\(NodeRunner.port)/") else { return }
        webView.load(URLRequest(url: page))
    }

    private func showFailure() {
        let tail = NodeRunner.logTail()
            .replacingOccurrences(of: "&", with: "&amp;")
            .replacingOccurrences(of: "<", with: "&lt;")
            .replacingOccurrences(of: ">", with: "&gt;")
        let html = """
        <html><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
        <body style="background:#0d0d10;color:#e8e8ea;font:15px -apple-system;margin:0;padding:26px 18px">
        <p style="font-size:19px;margin:0 0 8px">本地服务没能启动</p>
        <p style="color:#8a8a92;margin:0 0 18px;line-height:1.5">请确认设备已联网后重新打开 App。以下是运行日志：</p>
        <pre style="background:#15151a;border:1px solid #232329;border-radius:10px;padding:12px;font-size:11px;line-height:1.45;color:#9aa0aa;white-space:pre-wrap;word-break:break-all;margin:0">\(tail.isEmpty ? "（没有日志）" : tail)</pre>
        <p style="margin:20px 0 0"><a href="http://127.0.0.1:\(NodeRunner.port)/" style="color:#7c8cff;text-decoration:none">重新尝试</a></p>
        </body></html>
        """
        webView.loadHTMLString(html, baseURL: nil)
    }
}

extension ViewController: WKNavigationDelegate {
    /// WebContent 进程被系统回收——内存超限时最常见，表现就是界面突然白掉或退回首页。
    /// 进程没了页面内容也一起没了，重载一次就能回到原处；短时间连续三次还死，才认为是真问题。
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        guard loaded else { return }
        let now = Date()
        if now.timeIntervalSince(lastRecovery) > 60 { recoveryCount = 0 }
        lastRecovery = now
        recoveryCount += 1

        if recoveryCount > 3 {
            NodeRunner.appendNote("web content terminated \(recoveryCount) times in a row")
            loaded = false
            showFailure()
            return
        }
        NodeRunner.appendNote("web content terminated, recovering (#\(recoveryCount))")
        loaded = false
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.4) { [weak self] in
            self?.pillBack()
        }
    }

    private func pillBack() {
        attempts = 0
        poll()
    }

    func webView(
        _ webView: WKWebView,
        decidePolicyFor navigationAction: WKNavigationAction,
        decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
    ) {
        // 只服务本机，不需要拦截外链跳转
        decisionHandler(.allow)
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        retryIfNeeded(error)
    }

    func webView(
        _ webView: WKWebView,
        didFailProvisionalNavigation navigation: WKNavigation!,
        withError error: Error
    ) {
        retryIfNeeded(error)
    }

    /// 页面加载失败说明本地服务可能还没起来（或已经退出）：回到轮询，等它重新可用。
    private func retryIfNeeded(_ error: Error) {
        guard loaded, (error as NSError).code != NSURLErrorCancelled else { return }
        loaded = false
        attempts = 0
        DispatchQueue.main.asyncAfter(deadline: .now() + 1) { [weak self] in
            self?.poll()
        }
    }
}

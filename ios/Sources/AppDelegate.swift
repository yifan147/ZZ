import AVFoundation
import UIKit

final class AppDelegate: UIResponder, UIApplicationDelegate {
    var window: UIWindow?

    func application(
        _ application: UIApplication,
        didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
    ) -> Bool {
        // 后台播放：没有这一个分类，WKWebView 里的 <audio> 一锁屏就被系统挂起
        let session = AVAudioSession.sharedInstance()
        try? session.setCategory(.playback, mode: .default, options: [])
        // 音频 IO 缓冲从默认的约 23ms 放到约 46ms。放音乐听不出这点延迟（一次缓冲里装的
        // 仍是完整采样，不丢也不重采样），但音频硬件的唤醒次数减半，长时间播放的功耗和
        // 抖动都会小一些。纯粹是系统层，不影响任何画面。
        try? session.setPreferredIOBufferDuration(0.046)
        try? session.setActive(true)

        // 先把 Node 拉起来，再显示界面；界面自己会轮询健康检查
        NodeRunner.shared.start()

        let window = UIWindow(frame: UIScreen.main.bounds)
        window.rootViewController = ViewController()
        self.window = window
        window.makeKeyAndVisible()
        return true
    }
}

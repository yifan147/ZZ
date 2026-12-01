import Foundation
import NodeMobile

/// 在 App 进程里拉起 Node：server.js 起来后监听 127.0.0.1:8765。
/// node_start 阻塞到 Node 退出，所以只能放在后台队列里跑，而且整个进程只能调用一次。
final class NodeRunner {
    static let shared = NodeRunner()
    static let port = 8765

    private let queue = DispatchQueue(label: "com.yifan147.folia.node", qos: .userInitiated)
    private var started = false
    /// node 在运行期间会一直持有 argv，指针不能提前释放，所以留在实例上
    private var argv: [UnsafeMutablePointer<CChar>?] = []

    func start() {
        guard !started else { return }
        started = true
        queue.async { [weak self] in
            self?.run()
        }
    }

    private func run() {
        // 先把 stdout/stderr 接到沙盒里的日志文件：真机上没有 Xcode 控制台，
        // 起不来时用户能在 App 的错误页里直接看到 Node 自己说了什么。
        redirectLogs()

        guard let runtime = Bundle.main.url(forResource: "node", withExtension: nil) else {
            NSLog("[Folia] node runtime directory missing")
            return
        }
        let serverPath = runtime.appendingPathComponent("server.js").path
        let wwwPath = runtime.appendingPathComponent("www").path

        FileManager.default.changeCurrentDirectoryPath(runtime.path)

        setenv("FOLIA_PORT", String(NodeRunner.port), 1)
        setenv("FOLIA_WWW", wwwPath, 1)
        setenv("NODE_ENV", "production", 1)
        setenv("TZ", "Asia/Shanghai", 1)
        // 沙盒里只有 Documents / Library / tmp 可写。显式给一个可写根，不指望 nodejs-mobile
        // 会原样继承宿主的环境变量——上一版网易云起不来，就是 TMPDIR 落到 /tmp 造成的。
        if let docs = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask).first {
            let dataDir = docs.appendingPathComponent("folia-data")
            try? FileManager.default.createDirectory(
                at: dataDir.appendingPathComponent("tmp"),
                withIntermediateDirectories: true
            )
            setenv("FOLIA_DATA", dataDir.path, 1)
            setenv("TMPDIR", dataDir.appendingPathComponent("tmp").path, 1)
        }
        setenv("HOME", NSHomeDirectory(), 1)

        argv = [strdup("node"), strdup(serverPath)]
        NSLog("[Folia] starting node with %@", serverPath)
        // &array 在 Swift 里只保证调用期间有效，且不保证指向连续存储；
        // node 会长期持有 argv，必须用 withUnsafeMutableBufferPointer 拿到真实基址。
        let code = argv.withUnsafeMutableBufferPointer { buffer -> Int32 in
            node_start(Int32(buffer.count), buffer.baseAddress)
        }
        NSLog("[Folia] node exited with %d", code)
    }

    /// Node 的 console 直接写 fd 1/2；重定向到 Documents/folia.log，错误页才有话可说。
    private func redirectLogs() {
        guard let docs = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask).first else { return }
        let logPath = docs.appendingPathComponent(NodeRunner.logFileName).path
        // 日志只用来排查启动问题，超过 1MB 就丢掉重来
        if let attrs = try? FileManager.default.attributesOfItem(atPath: logPath),
           let size = attrs[.size] as? Int, size > 1_000_000 {
            try? FileManager.default.removeItem(atPath: logPath)
        }
        freopen(logPath, "a", stdout)
        freopen(logPath, "a", stderr)
        // 默认 stdout 是行缓冲，Node 每写一行就是一次 write 系统调用。运行期本来几乎没有
        // 日志（[OK] 已在 server.js 里过滤），但定时器、警告仍会零星触发写盘。攒成 8KB 再落盘。
        setvbuf(stdout, nil, _IOLBF, 8192)
        setvbuf(stderr, nil, _IOLBF, 8192)
    }

    static let logFileName = "folia.log"

    /// 从 Swift 侧往同一份日志里补一行：出问题时错误页会把这段一起贴出来。
    /// Node 的 stdout 是追加模式打开的，这里同样用 append，两者不会互相覆盖。
    static func appendNote(_ note: String) {
        guard let docs = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask).first else { return }
        let url = docs.appendingPathComponent(logFileName)
        let line = "[shell] \(note)\n"
        guard let data = line.data(using: .utf8) else { return }
        if let handle = try? FileHandle(forWritingTo: url) {
            defer { try? handle.close() }
            _ = try? handle.seekToEnd()
            try? handle.write(contentsOf: data)
        } else {
            try? data.write(to: url)
        }
    }

    /// 日志尾部若干行，给错误页用。
    static func logTail(lines: Int = 24) -> String {
        guard let docs = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask).first else { return "" }
        let url = docs.appendingPathComponent(logFileName)
        guard let text = try? String(contentsOf: url, encoding: .utf8) else { return "" }
        return text.split(separator: "\n", omittingEmptySubsequences: true).suffix(lines).joined(separator: "\n")
    }
}

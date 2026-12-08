// Copyright 2026 Ecom Authors. MPL-2.0.
import AppKit
import Darwin
import UniformTypeIdentifiers

enum MigrationIssue: LocalizedError {
    case source, installed, quit, busy, startupRolledBack, startupNeedsRecovery(URL)

    var errorDescription: String? {
        switch self {
        case .source: return "请从官网下载完整的 Ecom 安装包，并在磁盘映像中打开升级助手。"
        case .installed: return "请选择要升级的旧版 Ecom.app。首次安装可将磁盘映像中的 Ecom 拖到「应用程序」。"
        case .quit: return "请先保存浏览器里的工作并正常退出 Ecom，再运行升级助手。"
        case .busy: return "另一次 Ecom 更新仍在进行。等待它结束后再试。"
        case .startupRolledBack: return "新版未能完成启动，已恢复旧版 Ecom。账号和配置仍在原来的目录。"
        case let .startupNeedsRecovery(backup): return "新版未能完成启动。请退出 Ecom 后核对旧应用恢复副本：\(backup.path)"
        }
    }
}

@MainActor
private final class MigrationApplicationDelegate: NSObject, NSApplicationDelegate {
    private var window: NSWindow?

    func applicationDidFinishLaunching(_ notification: Notification) {
        let window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 420, height: 174),
                              styleMask: [.titled, .closable], backing: .buffered, defer: false)
        window.title = "Ecom 升级助手"
        window.isReleasedWhenClosed = false
        self.window = window
        let label = NSTextField(wrappingLabelWithString: "选择电脑上已安装的 Ecom。升级会保留原账号和配置。")
        let button = NSButton(title: "开始升级", target: self, action: #selector(beginMigration(_:)))
        button.keyEquivalent = "\r"
        let stack = NSStackView(views: [label, button])
        stack.orientation = .vertical
        stack.alignment = .leading
        stack.spacing = 18
        stack.translatesAutoresizingMaskIntoConstraints = false
        if let content = window.contentView {
            content.addSubview(stack)
            NSLayoutConstraint.activate([
                stack.leadingAnchor.constraint(equalTo: content.leadingAnchor, constant: 28),
                stack.trailingAnchor.constraint(equalTo: content.trailingAnchor, constant: -28),
                stack.centerYAnchor.constraint(equalTo: content.centerYAnchor),
            ])
        }
        window.center()
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }

    @objc private func beginMigration(_ button: NSButton) {
        guard let window else { return }
        button.isEnabled = false
        Task {
            await EcomMigration.showWorkflow(in: window)
            button.isEnabled = true
        }
    }
}

@main
struct EcomMigration {
    @MainActor
    static func main() {
        let app = NSApplication.shared
        let delegate = MigrationApplicationDelegate()
        app.delegate = delegate
        app.setActivationPolicy(.regular)
        withExtendedLifetime(delegate) { app.run() }
    }

    @MainActor
    static func showWorkflow(in window: NSWindow) async {
        NSApp.activate(ignoringOtherApps: true)
        do {
            guard let targetVersion = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String,
                  let revision = Bundle.main.object(forInfoDictionaryKey: "EcomMigrationSourceRevision") as? String else {
                throw MigrationIssue.source
            }
            guard let source = try await selectSource(version: targetVersion, revision: revision, window: window) else { return }
            guard let installed = await chooseInstalledApp(window: window), installed != source else { return }
            guard let previous = version(of: installed) else { throw MigrationIssue.installed }
            if !(try newer(targetVersion, than: previous)) {
                alert("Ecom 已是当前版本或更新版本", "当前安装为 \(previous)。")
                return
            }
            try run("/usr/bin/codesign", ["--verify", "--deep", "--strict", installed.path])
            guard FileManager.default.isWritableFile(atPath: installed.deletingLastPathComponent().path) else {
                throw MigrationIssue.installed
            }

            let confirm = NSAlert()
            confirm.messageText = "将 Ecom 从 \(previous) 升级到 \(targetVersion)"
            confirm.informativeText = "请先保存浏览器里的工作。升级会正常退出所选 Ecom，保留原账号、配置和旧应用副本，然后重新打开浏览器。"
            confirm.addButton(withTitle: "升级并打开 Ecom")
            confirm.addButton(withTitle: "取消")
            guard confirm.runModal() == .alertFirstButtonReturn else { return }

            let original = runningApps(at: installed)
            guard original.count <= 1 else { throw MigrationIssue.quit }
            let arguments = try original.first.map { try launchArguments(pid: $0.processIdentifier) } ?? ["--restore-last-session"]
            let progress = showProgress()
            defer { progress.close() }
            try await quit(original)
            try await waitForLegacyUpdater(at: installed, previousOwner: original.first?.processIdentifier)
            let backup = try migrateLegacy(from: source, to: installed)
            do {
                try await launch(installed, arguments: arguments)
            } catch {
                do {
                    let started = runningApps(at: installed)
                    try await quit(started)
                    try await waitForLegacyUpdater(at: installed, previousOwner: started.first?.processIdentifier)
                    let lock = open(installed.path + ".update-lock", O_RDWR | O_NOFOLLOW)
                    guard lock >= 0 else { throw MigrationIssue.busy }
                    defer { close(lock) }
                    guard flock(lock, LOCK_EX | LOCK_NB) == 0, runningApps(at: installed).isEmpty else {
                        throw MigrationIssue.busy
                    }
                    try restoreBundle(app: installed, backup: backup,
                                      failed: installed.deletingLastPathComponent().appendingPathComponent("Ecom.failed-" + UUID().uuidString + ".app"))
                } catch {
                    throw MigrationIssue.startupNeedsRecovery(backup)
                }
                try? await launch(installed, arguments: arguments)
                throw MigrationIssue.startupRolledBack
            }
            progress.close()
            alert("Ecom 已升级到 \(targetVersion)", "原账号和配置仍在原来的目录。若 macOS 提示读取原钥匙串，请按系统提示授权。")
            window.close()
        } catch {
            NSLog("Ecom migration failed: %@", String(describing: error))
            alert("Ecom 升级未完成", (error as? MigrationIssue)?.errorDescription ??
                  "请检查所选应用和安装目录的写入权限，再从官网下载最新安装包重试。")
        }
    }

    static func version(of app: URL) -> String? {
        guard let bundle = Bundle(url: app), bundle.bundleIdentifier == "app.ecom.browser",
              bundle.object(forInfoDictionaryKey: "EcomUpdateTestSeed") as? Bool != true else { return nil }
        return bundle.object(forInfoDictionaryKey: "EcomReleaseVersion") as? String
    }

    @MainActor
    static func selectSource(version: String, revision: String, window: NSWindow) async throws -> URL? {
        func matches(_ app: URL) -> Bool {
            EcomMigration.version(of: app) == version &&
            Bundle(url: app)?.object(forInfoDictionaryKey: "EcomSourceRevision") as? String == revision
        }
        let sibling = Bundle.main.bundleURL.deletingLastPathComponent().appendingPathComponent("Ecom.app")
        let source: URL
        if matches(sibling) {
            source = sibling
        } else {
            // Gatekeeper can start the helper at a translocated path on first launch.
            let picker = NSOpenPanel()
            picker.message = "请选择升级磁盘映像中的新版 Ecom.app"
            picker.prompt = "选择新版"
            picker.directoryURL = URL(fileURLWithPath: "/Volumes")
            picker.allowedContentTypes = [.applicationBundle]
            guard await picker.beginSheetModal(for: window) == .OK, let chosen = picker.url else { return nil }
            guard matches(chosen) else { throw MigrationIssue.source }
            source = chosen
        }
        try verifyFormalBundle(source)
        return source
    }

    @MainActor
    static func chooseInstalledApp(window: NSWindow) async -> URL? {
        let picker = NSOpenPanel()
        picker.message = "请选择电脑上已经安装的旧版 Ecom.app。默认位于「应用程序」。"
        picker.prompt = "选择"
        picker.directoryURL = URL(fileURLWithPath: "/Applications")
        picker.allowedContentTypes = [.applicationBundle]
        return await picker.beginSheetModal(for: window) == .OK ? picker.url : nil
    }

    @MainActor
    static func runningApps(at url: URL) -> [NSRunningApplication] {
        NSRunningApplication.runningApplications(withBundleIdentifier: "app.ecom.browser").filter {
            $0.bundleURL?.resolvingSymlinksInPath().path == url.resolvingSymlinksInPath().path && !processHasExited($0)
        }
    }

    @MainActor
    static func quit(_ apps: [NSRunningApplication]) async throws {
        func exited(_ app: NSRunningApplication) -> Bool {
            kill(app.processIdentifier, 0) == -1 && errno == ESRCH
        }
        for app in apps where !exited(app) {
            guard app.terminate() || exited(app) else { throw MigrationIssue.quit }
        }
        for _ in 0..<120 {
            if apps.allSatisfy(exited) { return }
            try await Task.sleep(nanoseconds: 500_000_000)
        }
        throw MigrationIssue.quit
    }

    static func launchArguments(pid: pid_t) throws -> [String] {
        var query: [Int32] = [CTL_KERN, KERN_PROCARGS2, pid]
        var length = 0
        guard sysctl(&query, UInt32(query.count), nil, &length, nil, 0) == 0,
              length >= MemoryLayout<Int32>.size else { throw MigrationIssue.quit }
        var buf = [UInt8](repeating: 0, count: length)
        guard sysctl(&query, UInt32(query.count), &buf, &length, nil, 0) == 0,
              length >= MemoryLayout<Int32>.size else { throw MigrationIssue.quit }
        let count = buf.withUnsafeBytes { $0.loadUnaligned(as: Int32.self) }
        var offset = MemoryLayout<Int32>.size
        while offset < length && buf[offset] != 0 { offset += 1 } // executable path
        while offset < length && buf[offset] == 0 { offset += 1 }
        var arguments: [String] = []
        guard count > 0 else { throw MigrationIssue.quit }
        for _ in 0..<count {
            let start = offset
            while offset < length && buf[offset] != 0 { offset += 1 }
            guard offset < length, let value = String(bytes: buf[start..<offset], encoding: .utf8) else {
                throw MigrationIssue.quit
            }
            arguments.append(value)
            offset += 1
        }
        let profiles = arguments.dropFirst().filter { $0.hasPrefix("--user-data-dir=") }
        guard profiles.count <= 1, !arguments.contains("--user-data-dir"),
              profiles.first.map({ $0.hasPrefix("--user-data-dir=/") }) != false else { throw MigrationIssue.quit }
        return Array(profiles) + ["--restore-last-session"]
    }

    @MainActor
    static func waitForLegacyUpdater(at installed: URL, previousOwner: pid_t?) async throws {
        let lock = installed.path + ".update-lock"
        let fd = open(lock, O_CREAT | O_RDWR | O_NOFOLLOW, 0o600)
        guard fd >= 0 else { throw MigrationIssue.busy }
        defer { close(fd) }
        for _ in 0..<40 {
            if flock(fd, LOCK_EX | LOCK_NB) == 0 { return }
            try await Task.sleep(nanoseconds: 250_000_000)
        }
        // The released legacy helper can stay in its modal error after the browser quits.
        // Only stop the exact holder observed for the browser we just closed and while no update is staged.
        guard let previousOwner, kill(previousOwner, 0) == -1 && errno == ESRCH,
              runningApps(at: installed).isEmpty,
              let listing = try? run("/usr/sbin/lsof", ["-t", lock]),
              Set(listing.split(whereSeparator: \.isWhitespace)).count == 1,
              let pid = pid_t(listing.trimmingCharacters(in: .whitespacesAndNewlines)),
              let owner = try? run("/bin/ps", ["-p", String(pid), "-o", "uid="]),
              owner.trimmingCharacters(in: .whitespacesAndNewlines) == String(getuid()),
              let command = try? run("/bin/ps", ["-ww", "-p", String(pid), "-o", "command="]),
              command.hasPrefix("\(installed.path)/Contents/Helpers/EcomUpdater \(installed.path) \(previousOwner) ") else {
            throw MigrationIssue.busy
        }
        let siblings = try FileManager.default.contentsOfDirectory(atPath: installed.deletingLastPathComponent().path)
        guard !siblings.contains(where: { $0.hasPrefix(".ecom-stage-") }),
              (try? run("/usr/sbin/lsof", ["-t", lock])) == listing,
              (try? run("/bin/ps", ["-ww", "-p", String(pid), "-o", "command="])) == command,
              kill(pid, SIGTERM) == 0 else { throw MigrationIssue.busy }
        for _ in 0..<40 {
            if flock(fd, LOCK_EX | LOCK_NB) == 0 { return }
            try await Task.sleep(nanoseconds: 250_000_000)
        }
        throw MigrationIssue.busy
    }

    @MainActor
    static func launch(_ app: URL, arguments: [String]) async throws {
        let config = NSWorkspace.OpenConfiguration()
        config.arguments = arguments
        config.createsNewApplicationInstance = true
        let running = try await NSWorkspace.shared.openApplication(at: app, configuration: config)
        var sawReady = false
        for _ in 0..<30 {
            if processHasExited(running) { break }
            if running.isFinishedLaunching {
                if sawReady { return }
                sawReady = true
            }
            try await Task.sleep(nanoseconds: 1_000_000_000)
        }
        throw MigrationIssue.quit
    }

    @MainActor
    static func showProgress() -> NSPanel {
        let panel = NSPanel(contentRect: NSRect(x: 0, y: 0, width: 360, height: 94),
                            styleMask: [.titled], backing: .buffered, defer: false)
        panel.title = "正在升级 Ecom"
        let indicator = NSProgressIndicator(frame: NSRect(x: 30, y: 41, width: 300, height: 14))
        indicator.isIndeterminate = true
        indicator.startAnimation(nil)
        panel.contentView?.addSubview(indicator)
        panel.center()
        panel.makeKeyAndOrderFront(nil)
        return panel
    }

    @MainActor
    static func alert(_ title: String, _ detail: String) {
        NSApp.activate(ignoringOtherApps: true)
        let alert = NSAlert()
        alert.messageText = title
        alert.informativeText = detail
        alert.addButton(withTitle: "知道了")
        alert.runModal()
    }
}

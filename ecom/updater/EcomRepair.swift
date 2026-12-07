// Copyright 2026 Ecom Authors. MPL-2.0.
// One-time macOS migration for the affected in-app updater.
import AppKit
import Darwin
import Foundation

@main
struct EcomRepair {
    static let targetVersion = "0.1.19"

    @MainActor
    static func main() async {
        _ = NSApplication.shared
        NSApp.setActivationPolicy(.accessory)
        do {
            let installed = URL(fileURLWithPath: "/Applications/Ecom.app", isDirectory: true)
            let profile = FileManager.default.homeDirectoryForCurrentUser
                .appendingPathComponent("Library/Application Support/Ecom/Ecom").path
            let updated = try await repair(installed: installed, profile: profile)
            if updated {
                alert("Ecom 已更新", detail: "已启动 \(targetVersion)，并继续使用原账号和容器。")
            }
        } catch {
            NSLog("Ecom repair failed: %@", String(describing: error))
            alert("Ecom 更新未完成", detail: "请从「应用程序」重新打开 Ecom。错误：\(error)")
        }
    }

    @MainActor
    static func repair(installed: URL, profile: String) async throws -> Bool {
        let bundle = installed.resolvingSymlinksInPath()
        try require(bundle.path == installed.path, "安装位置必须为实际应用目录")
        let predecessor = NSRunningApplication.runningApplications(withBundleIdentifier: "app.ecom.browser")
            .filter { $0.bundleURL?.resolvingSymlinksInPath() == bundle && !processHasExited($0) }
        try require(predecessor.count == 1, "请先从「应用程序」打开 Ecom，再运行修复工具")
        let app = predecessor[0]
        let updater = try Updater(path: bundle.path, pid: app.processIdentifier,
                                  profilePath: profile, cliOrigin: nil)
        if !(try newer(targetVersion, than: updater.current)) {
            alert("Ecom 已安装此版本或更新版本", detail: "当前版本 \(updater.current)。")
            return false
        }
        try require(["0.1.16", "0.1.17", "0.1.18"].contains(updater.current), "此版本不适用一次性修复")
        try require(FileManager.default.fileExists(atPath: profile), "找不到 Ecom 数据目录")
        try run("/usr/bin/codesign", ["--verify", "--deep", "--strict", bundle.path])
        let command = try run("/bin/ps", ["-ww", "-o", "command=", "-p", String(app.processIdentifier)])
        if let index = command.range(of: "--user-data-dir=") {
            let argument = command[index.upperBound...].trimmingCharacters(in: .newlines)
            try require(argument == profile || argument.hasPrefix(profile + " --"),
                        "当前 Ecom 使用独立数据目录")
        }
        let parent = bundle.deletingLastPathComponent()
        let lockPath = bundle.path + ".update-lock"
        let fd = open(lockPath, O_CREAT | O_RDWR | O_NOFOLLOW, 0o600)
        try require(fd >= 0, "不能打开 Ecom 更新锁")
        defer { close(fd) }
        if flock(fd, LOCK_EX | LOCK_NB) != 0 {
            let holders = try run("/usr/sbin/lsof", ["-t", lockPath])
                .split(whereSeparator: \.isWhitespace).compactMap { pid_t($0) }
            let matches = try Set(holders).compactMap { pid in
                try oldUpdaterOwner(pid, updater: updater).map { (pid: pid, owner: $0) }
            }
            try require(matches.count == 1, "更新助手身份不明确")
            let oldUpdater = matches[0]
            try verifyTakeover(owner: oldUpdater.owner, updater: updater, parent: parent)
            let confirm = NSAlert()
            confirm.messageText = "修复 Ecom 更新并安装 \(targetVersion)"
            confirm.informativeText = "修复工具会接管旧更新助手。下载和安装按 Ecom 更新提示确认。"
            confirm.addButton(withTitle: "继续")
            confirm.addButton(withTitle: "取消")
            NSApp.activate(ignoringOtherApps: true)
            guard confirm.runModal() == .alertFirstButtonReturn else { return false }
            try require(try oldUpdaterOwner(oldUpdater.pid, updater: updater) == oldUpdater.owner, "旧更新助手已变化")
            try verifyTakeover(owner: oldUpdater.owner, updater: updater, parent: parent)
            try require(!processHasExited(app) && kill(oldUpdater.pid, SIGTERM) == 0, "不能停止旧更新助手")
            var acquired = false
            for _ in 0..<40 {
                if flock(fd, LOCK_EX | LOCK_NB) == 0 { acquired = true; break }
                try await Task.sleep(nanoseconds: 250_000_000)
            }
            try require(acquired, "不能取得 Ecom 更新锁")
        }
        try require(try updater.installedIdentityMatches() && !processHasExited(app), "Ecom 安装或运行状态已变化")
        return try await updater.check(targetVersion: targetVersion)
    }

    @MainActor
    static func oldUpdaterOwner(_ pid: pid_t, updater: Updater) throws -> pid_t? {
        let uid = try run("/bin/ps", ["-o", "uid=", "-p", String(pid)]).trimmingCharacters(in: .whitespacesAndNewlines)
        let command = try run("/bin/ps", ["-ww", "-o", "command=", "-p", String(pid)])
        let executable = updater.app.appendingPathComponent("Contents/Helpers/EcomUpdater").path
        let prefix = "\(executable) \(updater.app.path) "
        guard uid == String(getuid()), command.hasPrefix(prefix) else { return nil }
        let arguments = command.dropFirst(prefix.count)
        guard let separator = arguments.firstIndex(of: " "),
              let owner = pid_t(arguments[..<separator]), owner > 1,
              arguments[arguments.index(after: separator)...].hasPrefix(updater.profile + " ") else {
            return nil
        }
        return owner
    }

    @MainActor
    static func verifyTakeover(owner: pid_t, updater: Updater, parent: URL) throws {
        if owner == updater.owner.processIdentifier { return }
        try require(kill(owner, 0) == -1 && errno == ESRCH, "另一个 Ecom 实例仍在更新")
        // A recently staged update may still be replacing the application.
        let entries = try FileManager.default.contentsOfDirectory(
            at: parent, includingPropertiesForKeys: [.contentModificationDateKey])
        for entry in entries where entry.lastPathComponent.hasPrefix(".ecom-stage-") {
            let modified = try entry.resourceValues(forKeys: [.contentModificationDateKey]).contentModificationDate
            try require(modified.map { Date().timeIntervalSince($0) >= 90 } == true,
                        "上一轮更新刚结束，请稍后再次打开修复工具")
        }
    }

    @MainActor
    static func alert(_ message: String, detail: String) {
        let alert = NSAlert()
        alert.messageText = message
        alert.informativeText = detail
        alert.addButton(withTitle: "知道了")
        NSApp.activate(ignoringOtherApps: true)
        alert.runModal()
    }
}

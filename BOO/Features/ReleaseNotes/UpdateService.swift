import AppKit
import CryptoKit

/// The parts of a GitHub release the updater needs.
struct AppRelease: Decodable, Equatable, Sendable {
    struct Asset: Decodable, Equatable, Sendable {
        let name: String
        let browserDownloadUrl: URL
        let digest: String?
    }

    let tagName: String
    let htmlUrl: URL
    let assets: [Asset]

    var version: String { tagName.hasPrefix("v") ? String(tagName.dropFirst()) : tagName }
    var dmg: Asset? { assets.first { $0.name == "BOO.dmg" } }

    static func decode(_ data: Data) throws -> AppRelease {
        let decoder = JSONDecoder()
        decoder.keyDecodingStrategy = .convertFromSnakeCase
        return try decoder.decode(AppRelease.self, from: data)
    }
}

/// A reason not to install, worded for the user.
struct UpdateError: LocalizedError {
    let errorDescription: String?
    init(_ message: String) { errorDescription = message }
}

/// Finds the latest GitHub release and, when asked, installs it over the running app.
@MainActor
final class UpdateService: ObservableObject {
    enum State: Equatable {
        case checking, upToDate, available(AppRelease), installing(String), failed(String)
    }

    @Published private(set) var state = State.checking

    nonisolated static let currentVersion = Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "1.0.0"
    private nonisolated static let latestRelease = URL(string: "https://api.github.com/repos/connect-abdullah/Boo_Notch/releases/latest")!

    private var isInstalling: Bool {
        if case .installing = state { return true }
        return false
    }

    func check() async {
        guard !isInstalling else { return }
        state = .checking
        let result: State
        do {
            let (data, response) = try await URLSession.shared.data(from: Self.latestRelease)
            guard (response as? HTTPURLResponse)?.statusCode == 200 else { throw URLError(.badServerResponse) }
            let release = try AppRelease.decode(data)
            result = Self.isVersion(release.version, newerThan: Self.currentVersion) ? .available(release) : .upToDate
        } catch {
            result = .failed("Couldn't check for updates.")
        }
        // The page may have closed, or an install started, while GitHub was answering.
        guard !Task.isCancelled, !isInstalling else { return }
        state = result
    }

    func install(_ release: AppRelease) async {
        guard !isInstalling else { return }
        state = .installing("Downloading…")
        do {
            let dmg = try await Self.download(release)
            state = .installing("Installing…")
            do {
                try await Self.install(dmg, over: Bundle.main.bundleURL)
            } catch where !(error is UpdateError) {
                // The update is fine but this copy can't be written to (read-only folder, no permission): let the user drag it.
                NSWorkspace.shared.open(dmg)
                throw UpdateError("BOO couldn't replace itself. Quit BOO, then drag the new one from the window that opened into Applications.")
            }
            try? FileManager.default.removeItem(at: dmg.deletingLastPathComponent())
            try Self.reopenAfterQuit()
            NSApp.terminate(nil)
        } catch let error as UpdateError {
            state = .failed(error.localizedDescription)
        } catch is URLError {
            state = .failed("The download failed. Check your connection and try again.")
        } catch {
            state = .failed("The update failed: \(error.localizedDescription)")
        }
    }

    // MARK: Steps

    nonisolated static func isVersion(_ version: String, newerThan other: String) -> Bool {
        version.compare(other, options: .numeric) == .orderedDescending
    }

    private nonisolated static func download(_ release: AppRelease) async throws -> URL {
        guard let asset = release.dmg else { throw UpdateError("BOO \(release.version) has no download yet. Try again later.") }
        let (file, response) = try await URLSession.shared.download(from: asset.browserDownloadUrl)
        guard (response as? HTTPURLResponse)?.statusCode == 200 else { throw URLError(.badServerResponse) }
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent("BOO-update-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        let dmg = dir.appendingPathComponent("BOO.dmg")
        try FileManager.default.moveItem(at: file, to: dmg)
        try verifyChecksum(of: dmg, digest: asset.digest)
        return dmg
    }

    nonisolated static func verifyChecksum(of file: URL, digest: String?) throws {
        let hash = SHA256.hash(data: try Data(contentsOf: file)).map { String(format: "%02x", $0) }.joined()
        guard digest == "sha256:\(hash)" else { throw UpdateError("The download doesn't match the published checksum, so it wasn't installed.") }
    }

    private nonisolated static func install(_ dmg: URL, over installed: URL) async throws {
        let mount = dmg.deletingLastPathComponent().appendingPathComponent("mount")
        do {
            try run("/usr/bin/hdiutil", ["attach", dmg.path, "-nobrowse", "-readonly", "-noautoopen", "-mountpoint", mount.path])
        } catch {
            throw UpdateError("The downloaded disk image couldn't be opened.")
        }
        defer { try? run("/usr/bin/hdiutil", ["detach", mount.path, "-force"]) }
        let update = mount.appendingPathComponent("BOO.app")
        try validate(update, newerThan: currentVersion)
        try replace(installed, with: update)
    }

    /// Only a correctly signed, newer BOO that runs on this macOS may replace the installed one.
    nonisolated static func validate(_ app: URL, newerThan current: String) throws {
        var code: SecStaticCode?
        guard SecStaticCodeCreateWithPath(app as CFURL, [], &code) == errSecSuccess, let code,
              SecStaticCodeCheckValidity(code, SecCSFlags(rawValue: kSecCSStrictValidate), nil) == errSecSuccess
        else { throw UpdateError("The update's signature isn't valid, so it wasn't installed.") }
        // Read from disk: Bundle caches by path.
        let info = CFBundleCopyInfoDictionaryInDirectory(app as CFURL) as? [String: Any]
        guard info?["CFBundleIdentifier"] as? String == "app.boo.companion",
              let version = info?["CFBundleShortVersionString"] as? String, isVersion(version, newerThan: current)
        else { throw UpdateError("The download isn't a newer version of BOO, so it wasn't installed.") }
        let os = ProcessInfo.processInfo.operatingSystemVersion
        if let minimum = info?["LSMinimumSystemVersion"] as? String,
           isVersion(minimum, newerThan: "\(os.majorVersion).\(os.minorVersion).\(os.patchVersion)") {
            throw UpdateError("BOO \(version) needs macOS \(minimum) or later.")
        }
    }

    /// Copies next to the installed app first, so the swap is one step and a failed copy changes nothing.
    nonisolated static func replace(_ installed: URL, with update: URL) throws {
        let fm = FileManager.default
        let staging = try fm.url(for: .itemReplacementDirectory, in: .userDomainMask, appropriateFor: installed, create: true)
        defer { try? fm.removeItem(at: staging) }
        let copy = staging.appendingPathComponent("BOO.app")
        try fm.copyItem(at: update, to: copy)
        _ = try fm.replaceItemAt(installed, withItemAt: copy, options: .usingNewMetadataOnly)
    }

    private static func reopenAfterQuit() throws {
        let shell = Process()
        shell.executableURL = URL(fileURLWithPath: "/bin/sh")
        shell.arguments = ["-c", "while kill -0 \"$1\" 2>/dev/null; do sleep 0.2; done; open \"$2\"", "sh",
                           String(ProcessInfo.processInfo.processIdentifier), Bundle.main.bundlePath]
        try shell.run()
    }

    nonisolated static func run(_ tool: String, _ arguments: [String]) throws {
        let process = Process()
        process.executableURL = URL(fileURLWithPath: tool)
        process.arguments = arguments
        process.standardOutput = FileHandle.nullDevice
        process.standardError = FileHandle.nullDevice
        try process.run()
        process.waitUntilExit()
        guard process.terminationStatus == 0 else { throw UpdateError("\(tool) failed (\(process.terminationStatus)).") }
    }
}

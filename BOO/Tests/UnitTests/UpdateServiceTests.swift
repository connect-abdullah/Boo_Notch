import XCTest
@testable import BOO

final class UpdateServiceTests: XCTestCase {
    private var dir: URL!

    override func setUpWithError() throws {
        dir = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
    }

    override func tearDownWithError() throws {
        try FileManager.default.removeItem(at: dir)
    }

    func testReadsGitHubRelease() throws {
        let json = """
        {"tag_name": "v1.0.10", "html_url": "https://github.com/o/r/releases/tag/v1.0.10", "assets": [
          {"name": "BOO.dmg.sha256", "browser_download_url": "https://github.com/o/r/a", "digest": "sha256:aa"},
          {"name": "BOO.dmg", "browser_download_url": "https://github.com/o/r/b", "digest": null}]}
        """
        let release = try AppRelease.decode(Data(json.utf8))
        XCTAssertEqual(release.version, "1.0.10")
        XCTAssertEqual(release.dmg?.browserDownloadUrl.lastPathComponent, "b")
        XCTAssertNil(release.dmg?.digest)
    }

    func testOnlyHigherVersionsAreNewer() {
        XCTAssertTrue(UpdateService.isVersion("1.0.10", newerThan: "1.0.9"))
        XCTAssertFalse(UpdateService.isVersion("1.0.3", newerThan: "1.0.3"))
        XCTAssertFalse(UpdateService.isVersion("1.0.3", newerThan: "1.1"))
    }

    func testChecksumMustMatch() throws {
        let file = dir.appendingPathComponent("f")
        try Data("boo".utf8).write(to: file)
        let digest = "sha256:0c5ea4a7ee0ae2dbf8ad3bd1d5f5b0d1"
        XCTAssertThrowsError(try UpdateService.verifyChecksum(of: file, digest: digest))
        XCTAssertThrowsError(try UpdateService.verifyChecksum(of: file, digest: nil))
        try Data().write(to: file) // the well-known SHA-256 of an empty file
        XCTAssertNoThrow(try UpdateService.verifyChecksum(of: file, digest: "sha256:e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"))
    }

    func testValidationRejectsAnythingButANewerSignedBOO() throws {
        XCTAssertNoThrow(try UpdateService.validate(makeApp("good", version: "2.0"), newerThan: "1.0"))
        XCTAssertThrowsError(try UpdateService.validate(makeApp("same", version: "1.0"), newerThan: "1.0"))
        XCTAssertThrowsError(try UpdateService.validate(makeApp("other", id: "com.example.other"), newerThan: "1.0"))
        XCTAssertThrowsError(try UpdateService.validate(makeApp("newOS", minimumOS: "99.0"), newerThan: "1.0"))
        XCTAssertThrowsError(try UpdateService.validate(makeApp("unsigned", signed: false), newerThan: "1.0"))
        let tampered = try makeApp("tampered")
        try Data("changed".utf8).write(to: tampered.appendingPathComponent("Contents/MacOS/BOO"))
        XCTAssertThrowsError(try UpdateService.validate(tampered, newerThan: "1.0"))
    }

    func testReplaceSwapsTheAppAndKeepsItWhenTheCopyFails() throws {
        let installed = try makeApp("installed", version: "1.0")
        try UpdateService.replace(installed, with: makeApp("update", version: "2.0"))
        XCTAssertEqual(version(of: installed), "2.0")
        XCTAssertThrowsError(try UpdateService.replace(installed, with: dir.appendingPathComponent("missing.app")))
        XCTAssertEqual(version(of: installed), "2.0")
    }

    private func version(of app: URL) -> String? {
        NSDictionary(contentsOf: app.appendingPathComponent("Contents/Info.plist"))?["CFBundleShortVersionString"] as? String
    }

    private func makeApp(_ name: String, id: String = "app.boo.companion", version: String = "2.0", minimumOS: String = "14.0", signed: Bool = true) throws -> URL {
        let app = dir.appendingPathComponent("\(name).app")
        let binary = app.appendingPathComponent("Contents/MacOS/BOO")
        try FileManager.default.createDirectory(at: binary.deletingLastPathComponent(), withIntermediateDirectories: true)
        try FileManager.default.copyItem(at: URL(fileURLWithPath: "/usr/bin/true"), to: binary)
        let info: NSDictionary = ["CFBundleIdentifier": id, "CFBundleShortVersionString": version, "CFBundleExecutable": "BOO",
                                  "CFBundlePackageType": "APPL", "LSMinimumSystemVersion": minimumOS]
        try info.write(to: app.appendingPathComponent("Contents/Info.plist"))
        try UpdateService.run("/usr/bin/codesign", signed ? ["--force", "--sign", "-", app.path] : ["--remove-signature", app.path])
        return app
    }
}

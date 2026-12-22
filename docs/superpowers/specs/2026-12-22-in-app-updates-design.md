# In-app updates

**Why:** people on an older BOO should be able to move to the newest release from Settings, without visiting GitHub.

**What:** Support / About checks the latest GitHub release each time it opens. If it is newer, "Update now" downloads `BOO.dmg`, checks it, replaces the running app and reopens it.

## Approaches
- **Install automatically (picked):** one click. More code to get right.
- **Open the DMG for the user to drag:** simpler, but people stop halfway. Kept as the fallback when BOO can't replace itself.
- **Sparkle:** adds a dependency, signing keys and a feed file to publish with every release.

## Rules
- Source: `releases/latest` of `connect-abdullah/Boo_Notch` (GitHub leaves out drafts and pre-releases).
- The DMG must match the SHA-256 GitHub publishes for the asset. No checksum, no install.
- The app inside must have a valid signature, BOO's bundle ID, a newer version, and support this macOS.
- Any failure leaves the installed app untouched.
- Out of scope: background checks, notifications, skipping versions.

## Known limits
- Shipped in 1.0.3 build 10. The first 1.0.3 (build 9) and earlier versions don't have the button.
- BOO is ad-hoc signed, so macOS may ask for permissions again after an update, and the checksum does not protect against a compromised GitHub account.

## Tasks
1. `BOO/Features/ReleaseNotes/UpdateService.swift`: release parsing, version comparison, checksum, app validation, replacement. Tests in `BOO/Tests/UnitTests/UpdateServiceTests.swift`.
2. Same file: download, mount, install, relaunch. Held by `DependencyContainer`, so an install survives switching settings pages.
3. `AboutSettingsView`: the Updates row.
4. Run a real update from an old-versioned build to the live release.
5. README privacy line, INSTALL.md, changes.md.

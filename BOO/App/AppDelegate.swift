import AppKit
import SwiftUI
import SwiftData

@MainActor
final class AppDelegate: NSObject, NSApplicationDelegate {
    private var container: DependencyContainer { DependencyContainer.shared }

    func applicationDidFinishLaunching(_ notification: Notification) {
        guard !DependencyContainer.isTesting else { return }
        NSApp.setActivationPolicy(container.preferences.showDockIcon ? .regular : .accessory)
        container.bootstrap()
        container.notchWindowController.showCollapsed(animated: false)
        container.hotkeyManager.register()
        container.focusTimerEngine.restoreIfNeeded()
        container.focusSystemSync.recoverIfNeeded()
        container.systemActivityMonitor.start()
        Task {
            await container.requestFirstLaunchPermissions()
            await container.focusSystemSync.setUpIfNeeded()
            await container.calendarSyncService.refreshIfAuthorized()
            await container.usageAggregator.refreshAll()
        }
    }

    func applicationWillTerminate(_ notification: Notification) {
        guard !DependencyContainer.isTesting else { return }
        container.focusTimerEngine.persist()
        container.keepAwakeManager.stop()
        container.focusSystemSync.stopSynchronously()
        container.claude.stop()
    }

    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        container.notchWindowController.showCollapsed(animated: false)
        return true
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool {
        false
    }
}

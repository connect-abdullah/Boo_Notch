import Foundation
import SwiftData
import SwiftUI
import Combine

@MainActor
final class DependencyContainer: ObservableObject {
    static let shared = DependencyContainer()

    let persistence: PersistenceController
    let keychain: KeychainStore
    let preferences: AppPreferences

    let notchWindowController: NotchWindowController
    let mainWindowController: MainApplicationWindowController
    let screenGeometry: ScreenGeometryProvider
    let hotkeyManager: HotkeyManager
    let loginItemManager: LoginItemManager
    let notificationPermissionManager: NotificationPermissionManager
    let screenCapturePrivacyManager: ScreenCapturePrivacyManager
    let systemActivityMonitor: SystemActivityMonitor

    let taskService: TaskService
    let notepadService: NotepadService
    let focusTimerEngine: FocusTimerEngine
    let companionStore: CompanionStore
    let buddyPassService: BuddyPassService
    let calendarSyncService: CalendarSyncService
    let meetingStateCoordinator: MeetingStateCoordinator
    let usageAggregator: UsageAggregator
    let keepAwakeManager: KeepAwakeManager
    let focusSystemSync: FocusSystemSync
    let nowPlaying: NowPlayingService
    let syncService: SyncService
    let fileShelf = FileShelfService()
    let claude = ClaudeService()
    let updateService = UpdateService()
    private(set) var meetingBlob: MeetingBlobController!
    let analytics: AnonymousAnalyticsManager
    private(set) var menuBarStatus: MenuBarStatusController!
    private var cancellables = Set<AnyCancellable>()

    /// The unit tests run inside BOO.app: they must never open, or start anything on, the user's own data.
    static let isTesting = ProcessInfo.processInfo.environment["XCTestConfigurationFilePath"] != nil

    private init() {
        persistence = PersistenceController(inMemory: Self.isTesting)
        keychain = KeychainStore(service: Self.isTesting ? "app.boo.companion.tests" : "app.boo.companion")
        preferences = AppPreferences()
        screenGeometry = ScreenGeometryProvider()
        loginItemManager = LoginItemManager()
        notificationPermissionManager = NotificationPermissionManager()
        screenCapturePrivacyManager = ScreenCapturePrivacyManager()
        systemActivityMonitor = SystemActivityMonitor()
        analytics = AnonymousAnalyticsManager()

        taskService = TaskService(modelContext: persistence.mainContext)
        notepadService = NotepadService(modelContext: persistence.mainContext)
        companionStore = CompanionStore(modelContext: persistence.mainContext)
        buddyPassService = BuddyPassService(
            modelContext: persistence.mainContext,
            companionStore: companionStore
        )
        focusTimerEngine = FocusTimerEngine(
            modelContext: persistence.mainContext,
            taskService: taskService,
            preferences: preferences
        )
        calendarSyncService = CalendarSyncService(keychain: keychain, preferences: preferences)
        meetingStateCoordinator = MeetingStateCoordinator(
            calendarSync: calendarSyncService,
            focusTimer: focusTimerEngine,
            companionStore: companionStore,
            buddyPass: buddyPassService,
            preferences: preferences
        )
        usageAggregator = UsageAggregator(preferences: preferences)
        keepAwakeManager = KeepAwakeManager(preferences: preferences)
        focusSystemSync = FocusSystemSync(preferences: preferences)
        nowPlaying = NowPlayingService(preferences: preferences)
        syncService = SyncService(context: persistence.mainContext, tasks: taskService, notepad: notepadService, calendar: calendarSyncService,
                                  usage: usageAggregator, preferences: preferences, keychain: keychain)

        notchWindowController = NotchWindowController(
            screenGeometry: screenGeometry,
            preferences: preferences,
            screenCapturePrivacy: screenCapturePrivacyManager
        )
        mainWindowController = MainApplicationWindowController()
        hotkeyManager = HotkeyManager(preferences: preferences)
        menuBarStatus = MenuBarStatusController(
            usage: { [weak self] in self?.usageAggregator.visibleSnapshots() ?? [] },
            onOpenSettings: { [weak self] in self?.mainWindowController.show() }
        )

        wireCallbacks()
    }

    /// Every permission BOO needs, asked once, the first time the app opens.
    func requestFirstLaunchPermissions() async {
        guard !preferences.permissionsRequested else { return }
        preferences.permissionsRequested = true
        _ = await notificationPermissionManager.request()
        await calendarSyncService.connectApple()
        _ = await calendarSyncService.reminders.requestAccess()
        await keepAwakeManager.requestLidGuardPermission()
    }

    func bootstrap() {
        companionStore.ensureProfile()
        notepadService.ensureToday()
        notchWindowController.collapsedSpec = { [weak self] in
            guard let self else { return CollapsedSpec() }
            let notch = self.screenGeometry.primaryGeometry(followActive: self.preferences.followActiveDisplay).hasNotch
            let capsule = notch && self.preferences.showNotchCapsule ? CollapsedContent.capsuleWidth(timer: self.focusTimerEngine, meeting: self.meetingStateCoordinator, preferences: self.preferences) : 0
            return CollapsedSpec(music: self.preferences.musicEnabled && self.nowPlaying.showInCollapsed, capsuleWidth: capsule)
        }
        notchWindowController.attach(rootView: makeNotchRoot())
        // Re-fit the closed notch whenever what it shows (music, timer, meeting, companion) changes.
        Publishers.MergeMany(
            nowPlaying.objectWillChange.map { _ in () }.eraseToAnyPublisher(),
            focusTimerEngine.objectWillChange.map { _ in () }.eraseToAnyPublisher(),
            meetingStateCoordinator.objectWillChange.map { _ in () }.eraseToAnyPublisher(),
            preferences.objectWillChange.map { _ in () }.eraseToAnyPublisher())
            .debounce(for: .milliseconds(80), scheduler: RunLoop.main)
            .sink { [weak self] in self?.notchWindowController.refreshCollapsedLayout() }
            .store(in: &cancellables)
        notchWindowController.refreshCollapsedLayout()
        mainWindowController.onWillShow = { [weak self] in
            self?.notchWindowController.showCollapsed()
        }
        mainWindowController.attach(rootView: makeSettingsRoot())
        menuBarStatus.setVisible(preferences.showMenuBarIcon)
        syncMenuBarIcon()
        companionStore.objectWillChange.receive(on: RunLoop.main).sink { [weak self] in self?.syncMenuBarIcon() }.store(in: &cancellables)
        focusTimerEngine.onStateChange = { [weak self] in
            self?.companionStore.syncWithTimer(self?.focusTimerEngine)
            self?.keepAwakeManager.handleFocusState(self?.focusTimerEngine.state ?? .idle)
            self?.focusSystemSync.handleFocusState(self?.focusTimerEngine.state ?? .idle)
        }
        meetingBlob = MeetingBlobController(meeting: meetingStateCoordinator, claude: claude, companionStore: companionStore, preferences: preferences, screenGeometry: screenGeometry, notchWindow: notchWindowController)
        meetingStateCoordinator.start()
        syncService.start()
        claude.onAlert = { [weak self] _ in
            guard let p = self?.preferences, p.soundEffects else { return }
            BOOSound.play(p.timerDoneSound)
        }
        // Emits the current value first, so this also connects at launch.
        preferences.$disabledFeatures.map { !$0.contains(Feature.claude.rawValue) }.removeDuplicates().sink { [weak self] on in
            if on { self?.claude.start() } else if self?.claude.isConnected == true { self?.claude.disconnect() }
        }.store(in: &cancellables)
    }

    private func syncMenuBarIcon() {
        menuBarStatus.updateIcon(look: CompanionLook(rawValue: companionStore.profile?.appearanceID ?? "") ?? .boo)
    }

    func setMenuBarIconVisible(_ visible: Bool) {
        preferences.showMenuBarIcon = visible
        menuBarStatus.setVisible(visible)
    }

    private func wireCallbacks() {
        hotkeyManager.onToggle = { [weak self] in
            self?.notchWindowController.toggleExpanded()
        }
        systemActivityMonitor.onLockOrSleep = { [weak self] in
            self?.focusTimerEngine.handleSystemPause(reason: .systemLock)
            self?.companionStore.setMood(.resting)
        }
    }

    private func makeNotchRoot() -> AnyView {
        AnyView(
            NotchRootView()
                .environmentObject(self)
                .environmentObject(taskService)
                .environmentObject(focusTimerEngine)
                .environmentObject(companionStore)
                .environmentObject(buddyPassService)
                .environmentObject(calendarSyncService)
                .environmentObject(meetingStateCoordinator)
                .environmentObject(usageAggregator)
                .environmentObject(notepadService)
                .environmentObject(preferences)
                .environmentObject(nowPlaying)
                .environmentObject(fileShelf)
                .environmentObject(claude)
                .modelContainer(persistence.container)
        )
    }

    private func makeSettingsRoot() -> AnyView {
        AnyView(
            SettingsWindowView()
                .environmentObject(self)
                .environmentObject(preferences)
                .environmentObject(companionStore)
                .environmentObject(buddyPassService)
                .environmentObject(calendarSyncService)
                .environmentObject(taskService)
                .environmentObject(usageAggregator)
                .environmentObject(keepAwakeManager)
                .environmentObject(loginItemManager)
                .environmentObject(updateService)
                .environmentObject(syncService)
                .environmentObject(analytics)
                .modelContainer(persistence.container)
        )
    }
}

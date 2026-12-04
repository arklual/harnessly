import AppKit
import Darwin
import IOKit.pwr_mgt

@MainActor
final class ScreenShield {
    nonisolated static let syntheticEvent: Int64 = 0x484C434F
    private typealias SystemLock = @convention(c) () -> OSStatus
    private var lockFramework: UnsafeMutableRawPointer?
    private var systemLock: SystemLock?
    private var scope: String?
    private var windows: [NSPanel] = []
    private var local: Any?
    private var remote: Any?
    private var assertion: IOPMAssertionID?
    private var timer: Timer?
    private var stop: (() -> Void)?

    func open(scope: String, onStop: @escaping () -> Void) throws {
        if let current = self.scope {
            guard current == scope else { throw ComputerRefusal("ui_unavailable", "Another conversation owns the screen") }
            armTimer()
            return
        }
        guard let lock = loadSystemLock() else {
            throw ComputerRefusal("ui_unavailable", "System lock is unavailable on this version of macOS")
        }
        guard !NSScreen.screens.isEmpty else { throw ComputerRefusal("ui_unavailable", "No active display") }
        var assertionID: IOPMAssertionID = 0
        guard IOPMAssertionCreateWithName(kIOPMAssertionTypePreventUserIdleDisplaySleep as CFString,
                                         IOPMAssertionLevel(kIOPMAssertionLevelOn),
                                         "Harnessly computer use" as CFString, &assertionID) == kIOReturnSuccess else {
            throw ComputerRefusal("ui_unavailable", "Could not keep the Mac awake")
        }
        assertion = assertionID
        stop = onStop
        let interactions: NSEvent.EventTypeMask = [.keyDown, .leftMouseDown, .rightMouseDown, .otherMouseDown, .scrollWheel, .mouseMoved]
        local = NSEvent.addLocalMonitorForEvents(matching: interactions) { event in
            if self.isPerson(event) {
                self.stopAndLock(using: lock)
                return nil
            }
            return event
        }
        remote = NSEvent.addGlobalMonitorForEvents(matching: interactions) { event in
            guard event.cgEvent?.getIntegerValueField(.eventSourceUserData) != Self.syntheticEvent else { return }
            Task { @MainActor in self.stopAndLock(using: lock) }
        }
        guard local != nil, remote != nil else {
            close()
            throw ComputerRefusal("ui_unavailable", "Could not monitor local input to stop computer use")
        }
        self.scope = scope
        for screen in NSScreen.screens {
            let panel = NSPanel(contentRect: screen.frame, styleMask: [.borderless, .nonactivatingPanel],
                                backing: .buffered, defer: false, screen: nil)
            panel.setFrame(screen.frame, display: false)
            panel.isOpaque = true
            panel.backgroundColor = .black
            panel.level = .screenSaver
            panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .stationary]
            panel.hidesOnDeactivate = false
            panel.sharingType = .none
            panel.acceptsMouseMovedEvents = true
            let label = NSTextField(labelWithString: "Harnessly использует ваш Mac\nНажмите, чтобы остановить")
            label.textColor = .white
            label.alignment = .center
            label.font = .systemFont(ofSize: 24)
            label.translatesAutoresizingMaskIntoConstraints = false
            if let content = panel.contentView {
                content.addSubview(label)
                NSLayoutConstraint.activate([
                    label.centerXAnchor.constraint(equalTo: content.centerXAnchor),
                    label.centerYAnchor.constraint(equalTo: content.centerYAnchor),
                ])
            }
            windows.append(panel)
            panel.orderFrontRegardless()
        }
        armTimer()
    }

    private func armTimer() {
        timer?.invalidate()
        timer = Timer.scheduledTimer(withTimeInterval: 90, repeats: false) { _ in
            Task { @MainActor in self.close() }
        }
    }

    private func isPerson(_ event: NSEvent) -> Bool {
        event.cgEvent?.getIntegerValueField(.eventSourceUserData) != Self.syntheticEvent
    }

    private func loadSystemLock() -> SystemLock? {
        if let systemLock { return systemLock }
        guard let handle = dlopen("/System/Library/PrivateFrameworks/login.framework/Versions/A/login", RTLD_LOCAL | RTLD_LAZY) else { return nil }
        guard let symbol = dlsym(handle, "SACLockScreenImmediate") else {
            dlclose(handle)
            return nil
        }
        lockFramework = handle
        let action = unsafeBitCast(symbol, to: SystemLock.self)
        systemLock = action
        return action
    }

    private func stopAndLock(using lock: SystemLock) {
        guard scope != nil, let stop else { return }
        self.stop = nil
        stop()
        if lock() == noErr {
            close()
        } else {
            // Keep the windows up temporarily if the OS refused the lock.
            for window in windows {
                (window.contentView?.subviews.first as? NSTextField)?.stringValue = "Agent остановлен · заблокируйте Mac через ⌃⌘Q"
            }
        }
    }

    func close() {
        scope = nil
        stop = nil
        timer?.invalidate()
        timer = nil
        if let local { NSEvent.removeMonitor(local) }
        if let remote { NSEvent.removeMonitor(remote) }
        local = nil
        remote = nil
        for panel in windows { panel.orderOut(nil) }
        windows.removeAll()
        if let assertion { IOPMAssertionRelease(assertion) }
        assertion = nil
    }
}

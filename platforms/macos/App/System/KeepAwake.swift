import Foundation
import IOKit.pwr_mgt

/// Holds an IOPMAssertion that stops idle system sleep, while
/// KeepAwakePolicy says a tracked flight is due a poll. The display can still
/// sleep, and a closed laptop lid sleeps the Mac regardless.
final class KeepAwake {
    private var assertion: IOPMAssertionID = 0
    private(set) var isHeld = false

    func set(_ hold: Bool, reason: String) {
        if hold == isHeld { return }
        if hold {
            let created = IOPMAssertionCreateWithName(
                kIOPMAssertPreventUserIdleSystemSleep as CFString,
                IOPMAssertionLevel(kIOPMAssertionLevelOn),
                reason as CFString,
                &assertion)
            isHeld = created == kIOReturnSuccess
        } else {
            IOPMAssertionRelease(assertion)
            assertion = 0
            isHeld = false
        }
    }
}

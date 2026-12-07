import AppKit

/// What About Deplane Server says beside the version: the commit it was
/// built from, linked to it on GitHub, and that updates come by themselves
/// (Sparkle, App/System/Updater.swift). The commit is DeplaneCommit in
/// Info.plist, which the build sets from DEPLANE_COMMIT (justfile,
/// scripts/notarize.sh, scripts/mini.sh); empty for a build without it.
nonisolated enum AboutInfo {
    static let repo = "https://github.com/deplane-me/deplane"

    /// The commit's full sha, or nil when the build didn't say one (or said
    /// something that isn't one).
    static func commit(in info: [String: Any]) -> String? {
        guard let sha = (info["DeplaneCommit"] as? String)?.lowercased(),
            (7...40).contains(sha.count), sha.allSatisfy(\.isHexDigit)
        else { return nil }
        return sha
    }

    /// The commit's page on GitHub.
    static func commitURL(_ sha: String) -> URL? {
        URL(string: "\(repo)/commit/\(sha)")
    }

    /// The About panel's credits: "Commit 81a4937" linked to it, then how
    /// updates come.
    static func credits(commit: String?) -> NSAttributedString {
        let font = NSFont.systemFont(ofSize: NSFont.smallSystemFontSize)
        let centred = NSMutableParagraphStyle()
        centred.alignment = .center
        let plain: [NSAttributedString.Key: Any] = [
            .font: font, .foregroundColor: NSColor.secondaryLabelColor, .paragraphStyle: centred,
        ]
        let text = NSMutableAttributedString()
        if let commit, let url = commitURL(commit) {
            text.append(NSAttributedString(string: "Commit ", attributes: plain))
            var linked = plain
            linked[.link] = url
            text.append(NSAttributedString(string: String(commit.prefix(7)), attributes: linked))
            text.append(NSAttributedString(string: "\n", attributes: plain))
        }
        text.append(
            NSAttributedString(
                string: "Updates install by themselves. Check for Updates… is in the menu.", attributes: plain))
        return text
    }

    /// The standard About panel, with the credits, in front.
    @MainActor static func show() {
        let info = Bundle.main.infoDictionary ?? [:]
        NSApp.activate()
        NSApp.orderFrontStandardAboutPanel(options: [.credits: credits(commit: commit(in: info))])
    }
}

/// The target About menu items send to (an NSMenuItem needs an object).
final class AboutAction: NSObject {
    static let shared = AboutAction()

    @objc func showAbout(_ sender: Any?) {
        AboutInfo.show()
    }
}

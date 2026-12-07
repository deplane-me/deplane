import CoreImage
import CoreImage.CIFilterBuiltins
import SwiftUI

/// The pairing window, on the board: the QR code the phone scans, front and
/// centre on its white plate, the grouped code under it in mono, and a
/// countdown; "Paired with …" once it's used.
struct PairingView: View {
    let pairing: PairingController
    let phase: BackendPhase
    let done: () -> Void

    var body: some View {
        VStack(spacing: Space.lg) {
            VStack(spacing: Space.xs) {
                Eyebrow("Deplane Server")
                Text(pairing.isPaired ? "Paired" : "Pair your iPhone")
                    .font(.system(size: 22, weight: .bold))
                    .foregroundStyle(Board.text)
            }
            content
        }
        .padding(28)
        .frame(width: 400)
        .fixedSize(horizontal: false, vertical: true)
        .background(Board.bg)
    }

    @ViewBuilder private var content: some View {
        switch pairing.state {
        case .waitingForServer:
            placeholder {
                ProgressView().controlSize(.large)
                Text(waitingText).font(BoardFont.body).foregroundStyle(Board.dim).multilineTextAlignment(.center)
            }
        case .making:
            placeholder {
                ProgressView().controlSize(.large)
                Text("Making a pairing code…").font(BoardFont.body).foregroundStyle(Board.dim)
            }
        case .showing(let code):
            QRCodeImage(text: code.link)
                .frame(width: 260, height: 260)
                .accessibilityLabel("Pairing QR code")
            // The code is only inside the link: pairing is a scan, never typing.
            Text("Scan with your iPhone's Camera, or Deplane › Settings › Data › Scan pairing code")
                .font(BoardFont.body)
                .multilineTextAlignment(.center)
                .foregroundStyle(Board.dim)
            TimelineView(.periodic(from: .now, by: 1)) { context in
                HStack(spacing: Space.sm) {
                    StatusTag(
                        text: "Expires in \(RenewalPolicy.countdown(to: code.expiresAt, now: context.date))",
                        tone: .neutral, pill: true)
                    Text("a new code comes before then").font(BoardFont.note).foregroundStyle(Board.faint)
                }
            }
        case .paired(let device, let path):
            placeholder {
                Image(systemName: "checkmark.circle.fill")
                    .font(.system(size: 64))
                    .foregroundStyle(Board.green)
                Text(path.map { "Paired with \(device) · \($0)" } ?? "Paired with \(device)")
                    .font(BoardFont.headline)
                    .foregroundStyle(Board.text)
                    .multilineTextAlignment(.center)
                Text("Deplane Server keeps running in the menu bar.")
                    .font(BoardFont.body)
                    .foregroundStyle(Board.dim)
            }
            HStack {
                Button("Pair Another Phone") { pairing.pairAnother() }
                    .buttonStyle(.bordered)
                Button("Done", action: done)
                    .buttonStyle(.borderedProminent)
                    .keyboardShortcut(.defaultAction)
            }
            .controlSize(.large)
        case .failed(let message):
            placeholder {
                Image(systemName: "exclamationmark.triangle.fill")
                    .font(.system(size: 40))
                    .foregroundStyle(Board.amber)
                Text(message).font(BoardFont.body).foregroundStyle(Board.text).multilineTextAlignment(.center)
                StatusTag(text: "Trying again", tone: .late)
            }
        }
    }

    private var waitingText: String {
        switch phase {
        case .waitingToRestart(_, _, let exit):
            "The server stopped (\(exit.description)). Starting it again…"
        case .unavailable(let reason): reason
        default: "Starting the server…"
        }
    }

    /// The same square as the QR code, on a panel, so the window doesn't jump.
    private func placeholder<Content: View>(@ViewBuilder _ content: () -> Content) -> some View {
        VStack(spacing: 14, content: content)
            .padding(Space.lg)
            .frame(width: 260, height: 260)
            .background(Board.panel, in: RoundedRectangle(cornerRadius: Radius.panel, style: .continuous))
            .overlay(
                RoundedRectangle(cornerRadius: Radius.panel, style: .continuous).strokeBorder(Board.line, lineWidth: 1))
    }
}

/// A QR code drawn with CoreImage, sharp at any size, on a white plate (a
/// camera needs dark on light, whatever the board).
struct QRCodeImage: View {
    let text: String

    var body: some View {
        if let image = QRCode.image(for: text) {
            Image(decorative: image, scale: 1)
                .interpolation(.none)
                .resizable()
                .scaledToFit()
                .padding(14)
                .background(.white, in: RoundedRectangle(cornerRadius: Radius.panel, style: .continuous))
                // Its edge, for the light board's paper.
                .overlay(
                    RoundedRectangle(cornerRadius: Radius.panel, style: .continuous).strokeBorder(
                        Board.line, lineWidth: 1))
        } else {
            Image(systemName: "qrcode").font(.system(size: 120)).foregroundStyle(Board.dim)
        }
    }
}

nonisolated enum QRCode {
    /// The text as a QR code, one pixel a module (scaled up without smoothing).
    static func image(for text: String) -> CGImage? {
        let filter = CIFilter.qrCodeGenerator()
        filter.message = Data(text.utf8)
        filter.correctionLevel = "M"
        guard let output = filter.outputImage else { return nil }
        let scaled = output.transformed(by: CGAffineTransform(scaleX: 8, y: 8))
        return CIContext().createCGImage(scaled, from: scaled.extent)
    }
}

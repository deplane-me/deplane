import SwiftUI

/// Settings' "How to get a key", while there's no FlightAware key: the
/// website's guide (KeyGuide, read from deplane.me's guide.json while
/// Settings shows), its title and summary, the steps two across, each its
/// number and title, the screenshot (AsyncImage from the website, a dashed
/// box saying what goes there until it loads or when it doesn't), a sentence
/// and a link that opens in the browser, then its notes and the whole page.
/// While it's read, and when it can't be (offline), one line and a button to
/// the website's page instead.
struct KeyGuideSection: View {
    var loader = KeyGuideLoader.shared

    var body: some View {
        Group {
            switch loader.state {
            case .loaded(let guide):
                KeyGuideSteps(guide: guide)
            case .loading, .unavailable:
                KeyGuideFallback()
            }
        }
        .task { await loader.load() }
    }
}

/// The website's guide, as Settings shows it.
struct KeyGuideSteps: View {
    let guide: KeyGuideDocument

    private let columns = [
        GridItem(.flexible(), spacing: Space.md, alignment: .top),
        GridItem(.flexible(), spacing: Space.md, alignment: .top),
    ]

    var body: some View {
        Section {
            Text(guide.summary)
                .font(BoardFont.note).foregroundStyle(Board.dim)
                .fixedSize(horizontal: false, vertical: true)
            LazyVGrid(columns: columns, alignment: .leading, spacing: Space.md) {
                ForEach(Array(guide.steps.enumerated()), id: \.element.title) { index, step in
                    KeyGuideCard(number: index + 1, step: step)
                }
            }
            .padding(.vertical, Space.xs)
            if !guide.notes.isEmpty {
                VStack(alignment: .leading, spacing: Space.xs) {
                    ForEach(guide.notes, id: \.self) { note in
                        Text("• \(note)")
                            .fixedSize(horizontal: false, vertical: true)
                    }
                }
                .font(BoardFont.note).foregroundStyle(Board.dim)
            }
            Link("Open the full guide ↗", destination: guide.pageURL)
                .font(BoardFont.note.weight(.semibold))
        } header: {
            Text(guide.title)
        } footer: {
            Text("The links open in your browser; paste the key above.")
                .font(BoardFont.note).foregroundStyle(.secondary)
                .frame(maxWidth: .infinity, alignment: .leading)
                .fixedSize(horizontal: false, vertical: true)
        }
    }
}

/// With no guide to show: one line, and the website's page.
struct KeyGuideFallback: View {
    var body: some View {
        Section {
            LabeledContent {
                Link(destination: KeyGuide.pageURL) {
                    Text("Open the full guide ↗")
                }
                .buttonStyle(.bordered)
            } label: {
                Text(KeyGuide.fallbackText)
                    .fixedSize(horizontal: false, vertical: true)
            }
        } header: {
            Text("How to get a key")
        }
    }
}

/// One step of the guide, as the web UI's card.
struct KeyGuideCard: View {
    let number: Int
    let step: KeyGuideStep

    var body: some View {
        VStack(alignment: .leading, spacing: Space.sm) {
            HStack(alignment: .firstTextBaseline, spacing: Space.sm) {
                Text("\(number)").font(BoardFont.small).foregroundStyle(Board.dim)
                Text(step.title).font(.system(size: 13, weight: .semibold)).foregroundStyle(Board.text)
            }
            .accessibilityElement(children: .combine)
            .accessibilityAddTraits(.isHeader)
            shot
            Text(step.text)
                .font(BoardFont.note)
                .foregroundStyle(Board.dim)
                .fixedSize(horizontal: false, vertical: true)
            if let link = step.link, let url = step.linkURL {
                Link("\(link.label) ↗", destination: url)
                    .font(BoardFont.note.weight(.semibold))
            }
        }
        .padding(Space.md)
        .frame(maxWidth: .infinity, alignment: .topLeading)
        .overlay(
            RoundedRectangle(cornerRadius: 12, style: .continuous)
                .strokeBorder(Board.line, lineWidth: 1))
    }

    /// The screenshot at 16:10 once it loads, or the dashed box where it goes.
    @ViewBuilder private var shot: some View {
        if let url = step.imageURL {
            AsyncImage(url: url) { phase in
                if let image = phase.image {
                    KeyGuideScreenshot(image: image, shows: step.shows)
                } else {
                    KeyGuidePlaceholder(shows: step.shows)
                }
            }
        } else {
            KeyGuidePlaceholder(shows: step.shows)
        }
    }
}

/// A step's screenshot, at 16:10, cropped to fill.
private struct KeyGuideScreenshot: View {
    let image: Image
    let shows: String

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: Radius.row, style: .continuous)
        Color.clear
            .aspectRatio(16 / 10, contentMode: .fit)
            .overlay(image.resizable().scaledToFill())
            .clipShape(shape)
            .overlay(shape.strokeBorder(Board.line, lineWidth: 1))
            .accessibilityElement()
            .accessibilityLabel(shows)
            .accessibilityAddTraits(.isImage)
    }
}

/// The dashed box saying what the screenshot shows.
struct KeyGuidePlaceholder: View {
    let shows: String

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: Radius.row, style: .continuous)
        Color.clear
            .aspectRatio(16 / 10, contentMode: .fit)
            .overlay {
                VStack(spacing: Space.xxs) {
                    Text("Screenshot").fontWeight(.semibold)
                    Text(shows).multilineTextAlignment(.center)
                }
                .font(.system(size: 11))
                .foregroundStyle(Board.dim)
                .padding(Space.sm)
            }
            .overlay(shape.strokeBorder(Board.line, style: StrokeStyle(lineWidth: 1.5, dash: [5, 4])))
            .accessibilityElement(children: .combine)
    }
}

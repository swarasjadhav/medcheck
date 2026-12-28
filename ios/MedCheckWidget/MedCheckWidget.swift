// MedCheck home screen widget for iPhone: the claim of the day and a "Search claims" button.
// Add it in Xcode as a Widget Extension target named MedCheckWidget (steps in docs/widget.md),
// then use this file in place of the one Xcode makes.
//
// It reads /api/claim-of-the-day from the web app (no account, no AI) and refreshes about every
// 6 hours. Text uses system text styles, so it follows the phone's text size setting.
import SwiftUI
import WidgetKit

// The web app's address. Change it here if the site moves.
private let apiURL = URL(string: "https://medcheck-steel.vercel.app/api/claim-of-the-day")!

struct DailyClaim: Decodable {
    let id: String
    let claim: String
    let label: String
    let ai: String?
    let app_url: String
}

struct ClaimEntry: TimelineEntry {
    let date: Date
    let claim: DailyClaim?
}

struct Provider: TimelineProvider {
    func placeholder(in context: Context) -> ClaimEntry {
        ClaimEntry(date: Date(), claim: DailyClaim(id: "example", claim: "Spending time outdoors lowers kids' risk of nearsightedness", label: "Strong evidence", ai: nil, app_url: "medcheck://claim/example"))
    }

    func getSnapshot(in context: Context, completion: @escaping (ClaimEntry) -> Void) {
        completion(placeholder(in: context))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<ClaimEntry>) -> Void) {
        var request = URLRequest(url: apiURL)
        request.timeoutInterval = 10
        URLSession.shared.dataTask(with: request) { data, _, _ in
            let claim = data.flatMap { try? JSONDecoder().decode(DailyClaim.self, from: $0) }
            let next = Calendar.current.date(byAdding: .hour, value: 6, to: Date()) ?? Date().addingTimeInterval(21600)
            completion(Timeline(entries: [ClaimEntry(date: Date(), claim: claim)], policy: .after(next)))
        }.resume()
    }
}

private let dark = Color(red: 0x09 / 255, green: 0x18 / 255, blue: 0x36 / 255)
private let cream = Color(red: 0xF5 / 255, green: 0xF8 / 255, blue: 0xFF / 255)
private let mint = Color(red: 0x72 / 255, green: 0xF1 / 255, blue: 0xDF / 255) // 12.6:1 on the dark background

struct MedCheckWidgetView: View {
    @Environment(\.widgetFamily) var family
    let entry: ClaimEntry

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text("Claim of the day")
                .font(.caption.bold())
                .foregroundColor(mint)
            if let c = entry.claim {
                Text("\u{201C}\(c.claim)\u{201D}")
                    .font(.system(.headline, design: .serif))
                    .foregroundColor(cream)
                    .lineLimit(family == .systemSmall ? 4 : 3)
                    .minimumScaleFactor(0.8)
                Spacer(minLength: 0)
                Text(c.ai == nil ? c.label : "\(c.label) · \(c.ai!)")
                    .font(.footnote.bold())
                    .foregroundColor(mint)
            } else {
                Text("Open MedCheck to see today's claim.")
                    .font(.subheadline)
                    .foregroundColor(cream)
                Spacer(minLength: 0)
            }
            if family != .systemSmall {
                // A widget can't hold a text box, so this opens Fact Check with the keyboard ready.
                Link(destination: URL(string: "medcheck://check")!) {
                    Label("Search claims", systemImage: "magnifyingglass")
                        .font(.subheadline.bold())
                        .foregroundColor(dark)
                        .padding(.horizontal, 14)
                        .frame(minHeight: 44)
                        .background(Capsule().fill(cream))
                }
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .accessibilityElement(children: .combine)
        .widgetURL(URL(string: entry.claim?.app_url ?? "medcheck://check"))
        .widgetBackground(dark)
    }
}

extension View {
    /// iOS 17 needs containerBackground; older versions use a plain background.
    @ViewBuilder func widgetBackground(_ color: Color) -> some View {
        if #available(iOSApplicationExtension 17.0, *) {
            containerBackground(color, for: .widget)
        } else {
            padding().background(color)
        }
    }
}

@main
struct MedCheckWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "MedCheckWidget", provider: Provider()) { entry in
            MedCheckWidgetView(entry: entry)
        }
        .configurationDisplayName("Claim of the day")
        .description("A health claim and how strong its evidence is, new every day.")
        .supportedFamilies([.systemSmall, .systemMedium])
    }
}

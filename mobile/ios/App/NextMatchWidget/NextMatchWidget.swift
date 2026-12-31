import WidgetKit
import SwiftUI

// NextMatch widgets: "Next game" (home screen and lock screen) and "Open games" near you.
// Data: the server's widget endpoint (NMWidgetURL in Info.plist) with the player's widget key, which the app saves
// in the shared keychain (WidgetStore). The last answer is kept, so the widget still shows something offline.

struct WGame: Codable, Hashable {
    let id: String
    let format: String
    let sport: String
    let venue: String
    let when: Date
    let spots: Int?
}
struct WData: Codable {
    let name: String?
    let rp: Int?
    let tier: String?
    let city: String?
    let next: WGame?
    let open: [WGame]?
}

let gold = Color(red: 0.94, green: 0.79, blue: 0.29)
let ink = Color(red: 0.96, green: 0.95, blue: 0.89)
let bg = Color(red: 0.04, green: 0.04, blue: 0.04)

func decode(_ d: Data?) -> WData? {
    guard let d = d else { return nil }
    let dec = JSONDecoder()
    dec.dateDecodingStrategy = .custom { c in
        let s = try c.singleValueContainer().decode(String.self)
        let f = ISO8601DateFormatter(); f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return f.date(from: s) ?? ISO8601DateFormatter().date(from: s) ?? Date()
    }
    return try? dec.decode(WData.self, from: d)
}

struct Entry: TimelineEntry {
    let date: Date
    let data: WData?
    let signedIn: Bool
}

struct Provider: TimelineProvider {
    static let sample = WData(name: "Jordan", rp: 1240, tier: "Contender", city: "Dallas, TX",
                              next: WGame(id: "", format: "3v3", sport: "Basketball", venue: "Reverchon Park", when: Date().addingTimeInterval(5 * 3600), spots: 2),
                              open: [WGame(id: "", format: "5v5", sport: "Basketball", venue: "Kiest Park", when: Date().addingTimeInterval(26 * 3600), spots: 4),
                                     WGame(id: "", format: "7v7", sport: "Flag football", venue: "Fretz Park", when: Date().addingTimeInterval(50 * 3600), spots: 6)])
    func placeholder(in context: Context) -> Entry { Entry(date: Date(), data: Provider.sample, signedIn: true) }
    func getSnapshot(in context: Context, completion: @escaping (Entry) -> Void) {
        let cached = decode(WidgetStore.read("data"))
        completion(Entry(date: Date(), data: context.isPreview && cached == nil ? Provider.sample : cached, signedIn: WidgetStore.token != nil || context.isPreview))
    }
    func getTimeline(in context: Context, completion: @escaping (Timeline<Entry>) -> Void) {
        let cached = decode(WidgetStore.read("data"))
        let done: (WData?) -> Void = { d in
            let now = Date(), data = d ?? cached
            // Refresh every 30 minutes, and right after the next game starts.
            var next = now.addingTimeInterval(30 * 60)
            if let w = data?.next?.when, w > now, w < next { next = w.addingTimeInterval(60) }
            completion(Timeline(entries: [Entry(date: now, data: data, signedIn: WidgetStore.token != nil)], policy: .after(next)))
        }
        guard let t = WidgetStore.token, var c = URLComponents(string: WidgetStore.serverURL) else { return done(nil) }
        c.queryItems = [URLQueryItem(name: "t", value: t)]
        guard let url = c.url else { return done(nil) }
        URLSession.shared.dataTask(with: url) { body, resp, _ in
            if let body = body, (resp as? HTTPURLResponse)?.statusCode == 200, let d = decode(body) {
                WidgetStore.set("data", body); done(d)
            } else { done(nil) }
        }.resume()
    }
}

func emoji(_ sport: String) -> String { sport == "Flag football" ? "🏈" : "🏀" }
func dayTime(_ d: Date) -> String {
    let f = DateFormatter(); f.locale = Locale(identifier: "en_US")
    if Calendar.current.isDateInToday(d) { f.dateFormat = "h:mm a"; return "Today " + f.string(from: d) }
    if Calendar.current.isDateInTomorrow(d) { f.dateFormat = "h:mm a"; return "Tomorrow " + f.string(from: d) }
    f.dateFormat = "EEE h:mm a"; return f.string(from: d)
}
func link(_ g: WGame?) -> URL { URL(string: g.map { $0.id.isEmpty ? "nextmatch://play" : "nextmatch://game/\($0.id)" } ?? "nextmatch://play")! }

extension View {
    @ViewBuilder func widgetBackground(_ color: Color) -> some View {
        if #available(iOSApplicationExtension 17.0, *) { containerBackground(color, for: .widget) } else { background(color) }
    }
}

struct NextGameView: View {
    @Environment(\.widgetFamily) var family
    let entry: Entry
    var body: some View {
        let g = entry.data?.next
        switch family {
        case .accessoryInline:
            if let g = g { Text("\(emoji(g.sport)) \(g.format) · \(dayTime(g.when))") } else { Text("NextMatch: find a game") }
        case .accessoryCircular:
            ZStack {
                AccessoryWidgetBackground()
                if let g = g { VStack(spacing: 0) { Text(emoji(g.sport)).font(.system(size: 14)); Text(g.when, style: .timer).font(.system(size: 11, weight: .bold)).multilineTextAlignment(.center).minimumScaleFactor(0.5) } }
                else { Text("NM").font(.system(size: 16, weight: .heavy)) }
            }.widgetURL(link(g)).widgetBackground(.clear)
        case .accessoryRectangular:
            VStack(alignment: .leading, spacing: 1) {
                if let g = g {
                    Text("\(emoji(g.sport)) NEXT GAME · \(g.format)").font(.system(size: 12, weight: .bold))
                    Text(dayTime(g.when)).font(.system(size: 15, weight: .heavy))
                    Text(g.venue).font(.system(size: 12)).lineLimit(1)
                } else {
                    Text("NEXTMATCH").font(.system(size: 12, weight: .bold))
                    Text(entry.signedIn ? "No game yet" : "Open the app").font(.system(size: 15, weight: .heavy))
                    Text("Tap to find one").font(.system(size: 12))
                }
            }.frame(maxWidth: .infinity, alignment: .leading).widgetURL(link(g)).widgetBackground(.clear)
        case .systemMedium:
            HStack(alignment: .top, spacing: 14) {
                nextBlock(g).frame(maxWidth: .infinity, alignment: .leading)
                VStack(alignment: .leading, spacing: 6) {
                    Text("OPEN NEAR YOU").font(.system(size: 10, weight: .heavy)).foregroundColor(gold)
                    ForEach((entry.data?.open ?? []).prefix(2), id: \.self) { o in
                        Link(destination: link(o)) {
                            VStack(alignment: .leading, spacing: 1) {
                                Text("\(emoji(o.sport)) \(o.format) · \(dayTime(o.when))").font(.system(size: 12, weight: .bold)).foregroundColor(ink).lineLimit(1)
                                Text(o.venue).font(.system(size: 11)).foregroundColor(ink.opacity(0.7)).lineLimit(1)
                            }
                        }
                    }
                    if (entry.data?.open ?? []).isEmpty { Text("No open games right now").font(.system(size: 12)).foregroundColor(ink.opacity(0.7)) }
                }.frame(maxWidth: .infinity, alignment: .leading)
            }.padding(2).widgetURL(link(g)).widgetBackground(bg)
        default:
            nextBlock(g).frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading).widgetURL(link(g)).widgetBackground(bg)
        }
    }
    @ViewBuilder func nextBlock(_ g: WGame?) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text("NEXT GAME").font(.system(size: 10, weight: .heavy)).foregroundColor(gold)
            if let g = g {
                Text("\(emoji(g.sport)) \(g.format)").font(.system(size: 22, weight: .heavy)).foregroundColor(ink)
                Text(dayTime(g.when)).font(.system(size: 13, weight: .bold)).foregroundColor(ink)
                Text(g.venue).font(.system(size: 12)).foregroundColor(ink.opacity(0.75)).lineLimit(2)
                Spacer(minLength: 0)
                if g.when > Date() { Text(g.when, style: .relative).font(.system(size: 11, weight: .bold)).foregroundColor(gold) }
            } else {
                Text(entry.signedIn ? "No game yet" : "Sign in").font(.system(size: 18, weight: .heavy)).foregroundColor(ink)
                Text(entry.signedIn ? "Tap to find an open game" : "Open NextMatch to see your games").font(.system(size: 12)).foregroundColor(ink.opacity(0.75))
                Spacer(minLength: 0)
                if let rp = entry.data?.rp { Text("\(rp) player points").font(.system(size: 11, weight: .bold)).foregroundColor(gold) }
            }
        }
    }
}

struct OpenGamesView: View {
    @Environment(\.widgetFamily) var family
    let entry: Entry
    var body: some View {
        let list = Array((entry.data?.open ?? []).prefix(family == .systemSmall ? 2 : 3))
        VStack(alignment: .leading, spacing: 6) {
            Text("OPEN GAMES · \((entry.data?.city ?? "").components(separatedBy: ",").first ?? "")".uppercased()).font(.system(size: 10, weight: .heavy)).foregroundColor(gold).lineLimit(1)
            if list.isEmpty {
                Text("No open games right now").font(.system(size: 14, weight: .bold)).foregroundColor(ink)
                Text("Tap to post one").font(.system(size: 12)).foregroundColor(ink.opacity(0.75))
            }
            ForEach(list, id: \.self) { o in
                Link(destination: link(o)) {
                    HStack {
                        VStack(alignment: .leading, spacing: 1) {
                            Text("\(emoji(o.sport)) \(o.format) · \(dayTime(o.when))").font(.system(size: 13, weight: .bold)).foregroundColor(ink).lineLimit(1)
                            Text(o.venue).font(.system(size: 11)).foregroundColor(ink.opacity(0.7)).lineLimit(1)
                        }
                        Spacer(minLength: 4)
                        if family != .systemSmall, let s = o.spots { Text(s == 1 ? "1 spot" : "\(s) spots").font(.system(size: 11, weight: .heavy)).foregroundColor(gold) }
                    }
                }
            }
            Spacer(minLength: 0)
        }.frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading).widgetURL(URL(string: "nextmatch://play")!).widgetBackground(bg)
    }
}

struct NextGameWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "NextGame", provider: Provider()) { NextGameView(entry: $0) }
            .configurationDisplayName("Next game")
            .description("Your next NextMatch game, with a countdown.")
            .supportedFamilies([.systemSmall, .systemMedium, .accessoryRectangular, .accessoryInline, .accessoryCircular])
    }
}
struct OpenGamesWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "OpenGames", provider: Provider()) { OpenGamesView(entry: $0) }
            .configurationDisplayName("Open games")
            .description("Open games in your city. Tap one to join.")
            .supportedFamilies([.systemSmall, .systemMedium])
    }
}

@main
struct NextMatchWidgets: WidgetBundle {
    var body: some Widget {
        NextGameWidget()
        OpenGamesWidget()
    }
}

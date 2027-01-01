import Foundation

@main
struct TrackerCheck {
    static func main() {
        let suite = "ScreenTimerTests-\(UUID())"
        let defaults = UserDefaults(suiteName: suite)!
        defer { defaults.removePersistentDomain(forName: suite) }

        let midnight = Calendar.current.startOfDay(for: Date())
        let start = midnight.addingTimeInterval(-120)
        let tracker = ScreenTimeTracker(defaults: defaults, now: start)
        for second in 1...60 {
            tracker.tick(now: start.addingTimeInterval(Double(second)), displayIsOn: true)
        }
        precondition(tracker.formattedToday == "00:01")
        tracker.tick(now: start.addingTimeInterval(61), displayIsOn: false)
        tracker.tick(now: midnight.addingTimeInterval(-1), displayIsOn: true)
        precondition(tracker.secondsToday == 60)
        tracker.save()

        let resumed = ScreenTimeTracker(defaults: defaults, now: midnight.addingTimeInterval(-1))
        precondition(resumed.secondsToday == 60)
        resumed.tick(now: midnight.addingTimeInterval(0.5), displayIsOn: true)
        precondition(resumed.secondsToday == 0.5)
        for day in 1...16 {
            let date = Calendar.current.date(byAdding: .day, value: day, to: midnight)!
            resumed.tick(now: date, displayIsOn: true)
        }
        resumed.save()
        precondition(defaults.dictionary(forKey: "dailyScreenSeconds")?.count == 14)
        print("Passed counting, sleep, suspension, relaunch, midnight and retention checks.")
    }
}

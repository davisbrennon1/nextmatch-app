import Foundation
import UIKit
import Capacitor
import WidgetKit
import Speech
import AVFoundation

// Lets the web app hand the widget its key and the latest data, then redraws the widgets.
// JavaScript: Capacitor.Plugins.NMWidget.set({ token, data }) and .clear().
@objc(NMWidgetPlugin)
public class NMWidgetPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "NMWidgetPlugin"
    public let jsName = "NMWidget"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "set", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "clear", returnType: CAPPluginReturnPromise),
    ]

    @objc func set(_ call: CAPPluginCall) {
        if let t = call.getString("token") { WidgetStore.set("token", t.data(using: .utf8)) }
        if let d = call.getObject("data"), let json = try? JSONSerialization.data(withJSONObject: d) { WidgetStore.set("data", json) }
        WidgetCenter.shared.reloadAllTimelines()
        call.resolve()
    }

    @objc func clear(_ call: CAPPluginCall) {
        WidgetStore.set("token", nil); WidgetStore.set("data", nil)
        WidgetCenter.shared.reloadAllTimelines()
        call.resolve()
    }
}

// The app's web view, with the widget plugin added.
class MainViewController: CAPBridgeViewController {
    override open func capacitorDidLoad() {
        bridge?.registerPluginInstance(NMWidgetPlugin())
        bridge?.registerPluginInstance(NMVoicePlugin())
    }
}

// Voice scoring on the live scoreboard. While it's on, the microphone stays open for the whole game and each
// phrase ("2 for Brennon") is sent to the web app as a "heard" event once the speaker pauses. It says the score
// back and doesn't listen while talking, so it never hears itself. If iPhone stops the microphone (the speaker
// switching on, a call, Siri), a check every 2 seconds starts it again. The screen stays on while it listens.
// JavaScript: NMVoice.start(), .stop(), .say({ text }); events "heard" { text } and "state" { status, message }.
@objc(NMVoicePlugin)
public class NMVoicePlugin: CAPPlugin, CAPBridgedPlugin, AVSpeechSynthesizerDelegate {
    public let identifier = "NMVoicePlugin"
    public let jsName = "NMVoice"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "start", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stop", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "say", returnType: CAPPluginReturnPromise),
    ]

    private var engine = AVAudioEngine()   // made fresh each time the microphone starts (old settings after a change crash iPhone)
    private var interrupted = false
    private var categorySet = false
    private let synth = AVSpeechSynthesizer()
    private let lock = NSLock()
    private var recognizer: SFSpeechRecognizer?
    private var request: SFSpeechAudioBufferRecognitionRequest?
    private var task: SFSpeechRecognitionTask?
    private var gen = 0            // which listening round is current; results from older rounds are ignored
    private var on = false
    private var speaking = false
    private var speakStarted = Date.distantPast
    private var latest = ""
    private var errors = 0
    private var pause: DispatchWorkItem?
    private var watchdog: Timer?
    private var observing = false

    override public func load() { synth.delegate = self }

    @objc func start(_ call: CAPPluginCall) {
        SFSpeechRecognizer.requestAuthorization { status in
            guard status == .authorized else { call.reject("speech-denied"); return }
            AVAudioSession.sharedInstance().requestRecordPermission { ok in
                guard ok else { call.reject("mic-denied"); return }
                DispatchQueue.main.async {
                    do { try self.begin(); call.resolve() } catch { call.reject("mic-busy: \(error.localizedDescription)") }
                }
            }
        }
    }

    private func begin() throws {
        if on { if task == nil { newRound() }; return }
        recognizer = SFSpeechRecognizer(locale: Locale(identifier: "en-US"))
        try startAudio()
        on = true
        errors = 0
        UIApplication.shared.isIdleTimerDisabled = true
        if !observing {
            observing = true
            NotificationCenter.default.addObserver(self, selector: #selector(audioChanged), name: .AVAudioEngineConfigurationChange, object: nil)
            NotificationCenter.default.addObserver(self, selector: #selector(interruption), name: AVAudioSession.interruptionNotification, object: nil)
            NotificationCenter.default.addObserver(self, selector: #selector(mediaReset), name: AVAudioSession.mediaServicesWereResetNotification, object: nil)
            NotificationCenter.default.addObserver(self, selector: #selector(wentAway), name: UIApplication.didEnterBackgroundNotification, object: nil)
        }
        watchdog?.invalidate()
        watchdog = Timer.scheduledTimer(withTimeInterval: 2, repeats: true) { [weak self] _ in self?.check() }
        newRound()
        notifyListeners("state", data: ["status": "listening"])
    }

    private func startAudio() throws {
        let session = AVAudioSession.sharedInstance()
        if !categorySet {
            try session.setCategory(.playAndRecord, mode: .default, options: [.defaultToSpeaker, .allowBluetooth, .duckOthers])
            categorySet = true
        }
        try session.setActive(true, options: .notifyOthersOnDeactivation)
        guard session.isInputAvailable else { throw NSError(domain: "NMVoice", code: 1, userInfo: [NSLocalizedDescriptionKey: "No microphone"]) }
        // A brand-new engine reads the microphone's current settings, so the tap always matches them.
        if engine.isRunning { engine.stop() }
        engine.inputNode.removeTap(onBus: 0)
        engine = AVAudioEngine()
        let input = engine.inputNode
        let format = input.outputFormat(forBus: 0)
        guard format.sampleRate > 0, format.channelCount > 0 else { throw NSError(domain: "NMVoice", code: 1, userInfo: [NSLocalizedDescriptionKey: "Microphone not ready"]) }
        input.installTap(onBus: 0, bufferSize: 1024, format: format) { [weak self] buffer, _ in
            guard let self = self else { return }
            self.lock.lock(); let r = self.request; self.lock.unlock()
            r?.append(buffer)
        }
        engine.prepare()
        try engine.start()
    }

    // Start the microphone over (after iPhone stopped it).
    private func restartAudio() {
        guard on, !interrupted else { return }
        endRound()
        do { try startAudio(); if !speaking { newRound() } }
        catch { notifyListeners("state", data: ["status": "error", "message": error.localizedDescription]) }
    }

    @objc private func audioChanged(_ n: Notification) {
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.3) { [weak self] in
            guard let self = self, self.on, !self.speaking else { return }
            if !self.engine.isRunning { self.restartAudio() }
        }
    }

    // A phone call or Siri takes the microphone: wait, then start again when it's given back.
    @objc private func interruption(_ n: Notification) {
        let raw = n.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt ?? 0
        DispatchQueue.main.async {
            if AVAudioSession.InterruptionType(rawValue: raw) == .began {
                self.interrupted = true
                self.endRound()
            } else {
                self.interrupted = false
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { self.restartAudio() }
            }
        }
    }

    @objc private func mediaReset(_ n: Notification) {
        DispatchQueue.main.async { self.categorySet = false; self.engine = AVAudioEngine(); self.restartAudio() }
    }

    // Leaving the app ends voice scoring (iPhone doesn't allow listening in the background).
    @objc private func wentAway(_ n: Notification) {
        DispatchQueue.main.async { self.shutDown() }
    }

    // Every 2 seconds: keep the microphone and the listening going for the whole game.
    private func check() {
        guard on, !interrupted else { return }
        if speaking {
            if Date().timeIntervalSince(speakStarted) > 8 { speaking = false } else { return }
        }
        if !engine.isRunning { restartAudio() } else if task == nil { newRound() }
    }

    private func endRound() {
        gen += 1
        pause?.cancel(); pause = nil
        task?.cancel(); task = nil
        lock.lock(); request?.endAudio(); request = nil; lock.unlock()
    }

    // A fresh recognition for the next phrase (the microphone itself keeps running).
    private func newRound() {
        endRound()
        guard on, !speaking, let rec = recognizer else { return }
        let g = gen
        latest = ""
        let r = SFSpeechAudioBufferRecognitionRequest()
        r.shouldReportPartialResults = true
        r.taskHint = .confirmation
        // On the phone itself when it can: no time limit, no internet needed, faster.
        if rec.supportsOnDeviceRecognition { r.requiresOnDeviceRecognition = true }
        if #available(iOS 16.0, *) { r.addsPunctuation = false }
        lock.lock(); request = r; lock.unlock()
        task = rec.recognitionTask(with: r) { [weak self] result, error in
            DispatchQueue.main.async {
                guard let self = self, g == self.gen else { return }
                if let result = result {
                    self.errors = 0
                    self.latest = result.bestTranscription.formattedString
                    if result.isFinal { self.phraseDone(g); return }
                    self.pause?.cancel()
                    let w = DispatchWorkItem { [weak self] in self?.phraseDone(g) }
                    self.pause = w
                    DispatchQueue.main.asyncAfter(deadline: .now() + 0.9, execute: w)
                } else if error != nil {
                    // Long silence or a hiccup: listen again (waiting a little longer after repeated errors).
                    if !self.latest.isEmpty { self.phraseDone(g); return }
                    self.task = nil
                    self.errors += 1
                    let wait = min(0.3 * Double(self.errors), 3)
                    DispatchQueue.main.asyncAfter(deadline: .now() + wait) { [weak self] in
                        if let self = self, g == self.gen { self.newRound() }
                    }
                }
            }
        }
    }

    private func phraseDone(_ g: Int) {
        guard g == gen else { return }
        let t = latest.trimmingCharacters(in: .whitespacesAndNewlines)
        if !t.isEmpty { notifyListeners("heard", data: ["text": t]) }
        newRound()
    }

    @objc func say(_ call: CAPPluginCall) {
        let text = call.getString("text") ?? ""
        DispatchQueue.main.async {
            guard !text.isEmpty else { call.resolve(); return }
            self.speaking = true
            self.speakStarted = Date()
            self.endRound()
            self.synth.stopSpeaking(at: .immediate)
            let u = AVSpeechUtterance(string: text)
            u.voice = AVSpeechSynthesisVoice(language: "en-US")
            u.rate = 0.52
            self.synth.speak(u)
            call.resolve()
        }
    }

    public func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didFinish utterance: AVSpeechUtterance) { doneSpeaking() }
    public func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didCancel utterance: AVSpeechUtterance) { doneSpeaking() }
    private func doneSpeaking() {
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.15) {
            if self.synth.isSpeaking { return }
            self.speaking = false
            guard self.on else { return }
            if !self.engine.isRunning { self.restartAudio() } else { self.newRound() }
        }
    }

    @objc func stop(_ call: CAPPluginCall) {
        DispatchQueue.main.async { self.shutDown(); call.resolve() }
    }

    private func shutDown() {
        guard on || engine.isRunning else { return }
        do {
            self.on = false
            self.interrupted = false
            self.speaking = false
            self.watchdog?.invalidate(); self.watchdog = nil
            self.endRound()
            self.synth.stopSpeaking(at: .immediate)
            if self.engine.isRunning { self.engine.stop() }
            self.engine.inputNode.removeTap(onBus: 0)
            UIApplication.shared.isIdleTimerDisabled = false
            try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
        }
    }
}

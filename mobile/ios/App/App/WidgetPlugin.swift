import Foundation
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

// Voice scoring on the live scoreboard. While it's on, the microphone stays open and each phrase
// ("2 for Brennon") is sent to the web app as a "heard" event once the speaker pauses. It also says the
// score back, and doesn't listen while it's talking, so it never hears itself.
// JavaScript: NMVoice.start(), .stop(), .say({ text }); event "heard" { text }.
@objc(NMVoicePlugin)
public class NMVoicePlugin: CAPPlugin, CAPBridgedPlugin, AVSpeechSynthesizerDelegate {
    public let identifier = "NMVoicePlugin"
    public let jsName = "NMVoice"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "start", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stop", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "say", returnType: CAPPluginReturnPromise),
    ]

    private let engine = AVAudioEngine()
    private let synth = AVSpeechSynthesizer()
    private let lock = NSLock()
    private var recognizer: SFSpeechRecognizer?
    private var request: SFSpeechAudioBufferRecognitionRequest?
    private var task: SFSpeechRecognitionTask?
    private var gen = 0            // which listening round is current; results from older rounds are ignored
    private var on = false
    private var speaking = false
    private var latest = ""
    private var pause: DispatchWorkItem?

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
        if on { newRound(); return }
        let session = AVAudioSession.sharedInstance()
        try session.setCategory(.playAndRecord, mode: .default, options: [.defaultToSpeaker, .allowBluetooth, .duckOthers])
        try session.setActive(true, options: .notifyOthersOnDeactivation)
        recognizer = SFSpeechRecognizer(locale: Locale(identifier: "en-US"))
        let input = engine.inputNode
        input.removeTap(onBus: 0)
        input.installTap(onBus: 0, bufferSize: 1024, format: input.outputFormat(forBus: 0)) { [weak self] buffer, _ in
            guard let self = self else { return }
            self.lock.lock(); let r = self.request; self.lock.unlock()
            r?.append(buffer)
        }
        engine.prepare()
        try engine.start()
        on = true
        newRound()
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
        if #available(iOS 16.0, *) { r.addsPunctuation = false }
        lock.lock(); request = r; lock.unlock()
        task = rec.recognitionTask(with: r) { [weak self] result, error in
            DispatchQueue.main.async {
                guard let self = self, g == self.gen else { return }
                if let result = result {
                    self.latest = result.bestTranscription.formattedString
                    if result.isFinal { self.phraseDone(g); return }
                    self.pause?.cancel()
                    let w = DispatchWorkItem { [weak self] in self?.phraseDone(g) }
                    self.pause = w
                    DispatchQueue.main.asyncAfter(deadline: .now() + 0.9, execute: w)
                } else if error != nil {
                    // Long silence, Apple's one-minute limit or a hiccup: just listen again.
                    DispatchQueue.main.asyncAfter(deadline: .now() + 0.4) { [weak self] in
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
        DispatchQueue.main.async {
            if self.synth.isSpeaking { return }
            self.speaking = false
            if self.on { self.newRound() }
        }
    }

    @objc func stop(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.on = false
            self.speaking = false
            self.endRound()
            self.synth.stopSpeaking(at: .immediate)
            if self.engine.isRunning { self.engine.stop() }
            self.engine.inputNode.removeTap(onBus: 0)
            try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
            call.resolve()
        }
    }
}

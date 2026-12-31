import Foundation
import Capacitor
import WidgetKit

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
    }
}

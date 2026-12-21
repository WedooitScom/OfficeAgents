import AppKit
import WebKit

/// Forwards page messages without the user content controller retaining the window controller.
private final class WeakScriptHandler: NSObject, WKScriptMessageHandler {
    weak var target: WKScriptMessageHandler?
    init(_ target: WKScriptMessageHandler) { self.target = target }
    func userContentController(_ c: WKUserContentController, didReceive message: WKScriptMessage) {
        target?.userContentController(c, didReceive: message)
    }
}

/// The map window: a WKWebView on http://127.0.0.1:<port>, with a parchment waiting screen
/// (and a retry loop) until the server answers. Closing it only hides it.
final class MainWindowController: NSWindowController, WKNavigationDelegate, NSWindowDelegate, WKScriptMessageHandler {
    private let webView: WKWebView
    private var retryTimer: Timer?
    private var showingMap = false
    /// Called at each retry so the server manager can (re)start the server if needed.
    var onRetry: (() -> Void)?
    /// Text shown under the waiting title (error, missing Node…).
    var statusText: () -> String? = { nil }
    /// Page -> native bridge (`window.webkit.messageHandlers.lotr`): notification button.
    /// The closure gets the action ("status" | "request") and a reply callback.
    var onNotifMessage: ((String, @escaping ([String: Any]) -> Void) -> Void)?
    /// Page -> native log line (written to server.log).
    var onPageLog: ((String) -> Void)?
    /// Page -> native: sound settings buttons ("choose" | "reset" the custom music).
    var onMusicMessage: ((String) -> Void)?
    /// Page -> native: « Aller à cette session ». Only the agent id is taken from the page.
    var onFocusSession: ((String) -> Void)?
    /// Page -> native: language chosen on the map (code, validated).
    var onLangMessage: ((String) -> Void)?
    private let userScripts: WKUserContentController

    init() {
        let config = WKWebViewConfiguration()
        // Set on the configuration BEFORE the web view is created (it is copied at init):
        // WebAudio and <audio> play without a user gesture.
        config.mediaTypesRequiringUserActionForPlayback = []
        config.websiteDataStore = .default()
        // Tells the page it runs inside the app: native notifications replace the Web ones.
        // LOTR_AUDIO_DEBUG=1: the page logs its audio state to server.log every 20 s;
        // LOTR_AUDIO_DEBUG=music: same, and the music plays for this launch (prefs untouched).
        let ucc = config.userContentController
        ucc.addUserScript(MainWindowController.marker())
        webView = WKWebView(frame: .zero, configuration: config)
        webView.allowsMagnification = true
        webView.setValue(false, forKey: "drawsBackground")

        let window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1400, height: 900),
                              styleMask: [.titled, .closable, .miniaturizable, .resizable],
                              backing: .buffered, defer: false)
        window.title = "Bureau des agents"
        window.minSize = NSSize(width: 700, height: 480)
        window.isReleasedWhenClosed = false
        window.backgroundColor = NSColor(red: 0.043, green: 0.067, blue: 0.11, alpha: 1)
        window.collectionBehavior = [.fullScreenPrimary]
        window.contentView = webView
        window.center()
        // Remembers position and size between launches (default 1400x900, centred).
        window.setFrameAutosaveName("OfficeAgentsMainWindow")
        userScripts = ucc
        super.init(window: window)
        window.delegate = self
        webView.navigationDelegate = self
        ucc.add(WeakScriptHandler(self), name: "lotr")
    }

    /// window.LOTRNative, injected before the page loads: tells it it runs in the app, and the language
    /// remembered by the app (so the page starts in it). Rebuilt on each language change (reloads too).
    private static func marker() -> WKUserScript {
        // LOTR_AUDIO_DEBUG=1: the page logs its audio state to server.log every 20 s;
        // LOTR_AUDIO_DEBUG=music: same, and the music plays for this launch (prefs untouched).
        let debugEnv = ProcessInfo.processInfo.environment["LOTR_AUDIO_DEBUG"]
        let audioDebug = debugEnv == "music" ? "'music'" : debugEnv == "1" ? "true" : "false"
        let lang = L10n.lang // a code from a fixed list: safe inside the script
        return WKUserScript(source: "window.LOTRNative = Object.freeze({ app: true, version: 4, focusSession: true, lang: '\(lang)', audioDebug: \(audioDebug) });",
                            injectionTime: .atDocumentStart, forMainFrameOnly: true)
    }

    /// The app's language changed: next page loads get it, and the waiting screen is redrawn.
    func languageChanged() {
        userScripts.removeAllUserScripts()
        userScripts.addUserScript(MainWindowController.marker())
        if !showingMap {
            lastWaitingHTML = ""
            renderWaiting()
        }
    }

    // MARK: - page bridge

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        // Only the local map may talk to the app.
        guard message.frameInfo.isMainFrame, let host = message.frameInfo.request.url?.host,
              host == "127.0.0.1" || host == "localhost",
              let body = message.body as? [String: Any], let type = body["type"] as? String else { return }
        switch type {
        case "notif":
            let action = (body["action"] as? String) == "request" ? "request" : "status"
            onNotifMessage?(action) { [weak self] reply in self?.sendToPage(reply) }
        case "log":
            if let m = body["message"] as? String { onPageLog?(String(m.prefix(300))) }
        case "music":
            let action = (body["action"] as? String) == "reset" ? "reset" : "choose"
            onMusicMessage?(action)
        case "lang":
            if let code = body["lang"] as? String, L10n.isLang(code) { onLangMessage?(code) }
        case "focusSession":
            // The id is only used as a key into the app's own state (StateMonitor).
            if let id = body["agentId"] as? String, !id.isEmpty, id.count <= 300 { onFocusSession?(id) }
        default:
            break
        }
    }

    /// Native -> page: calls window.LOTRNativeReply(<json>).
    func sendToPage(_ payload: [String: Any]) {
        guard showingMap, let data = try? JSONSerialization.data(withJSONObject: payload),
              let json = String(data: data, encoding: .utf8) else { return }
        webView.evaluateJavaScript("window.LOTRNativeReply && window.LOTRNativeReply(\(json))", completionHandler: nil)
    }

    required init?(coder: NSCoder) { fatalError("init(coder:) is not used") }

    func show() {
        showWindow(nil)
        window?.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
        if !showingMap && retryTimer == nil { startWaiting() }
    }

    // MARK: - waiting screen / retry

    func startWaiting() {
        showingMap = false
        renderWaiting()
        retryTimer?.invalidate()
        retryTimer = Timer.scheduledTimer(withTimeInterval: 1.0, repeats: true) { [weak self] _ in self?.tick() }
        tick()
    }

    private func tick() {
        onRetry?()
        ServerManager.ping { [weak self] ok in
            guard let self, !self.showingMap else { return }
            if ok {
                self.retryTimer?.invalidate()
                self.retryTimer = nil
                self.showingMap = true
                self.webView.load(URLRequest(url: AppPaths.baseURL))
            } else {
                self.renderWaiting()
            }
        }
    }

    private var lastWaitingHTML = ""

    /// Invented language: the French text on a small line (escaped), else nothing.
    private func gloss(_ key: String) -> String {
        guard let g = L10n.gloss(key) else { return "" }
        return "<p style=\"opacity:.6;font-size:12px;font-style:italic;margin-top:0\">\(escape(g))</p>"
    }

    private func renderWaiting() {
        let detail = statusText() ?? L10n.t("waiting.starting", ["port": String(AppPaths.port)])
        let lang = (L10n.langs.first { $0.code == L10n.lang }?.fantasy ?? false) ? "fr" : L10n.lang
        let html = """
        <!doctype html><html lang="\(lang)"><meta charset="utf-8"><style>
        html,body{margin:0;height:100%;background:#0b111c;color:#e8eef8;font:15px/1.5 -apple-system,BlinkMacSystemFont,"Helvetica Neue",sans-serif}
        body{background:radial-gradient(ellipse at 50% 38%,#16243a 0%,#0b111c 62%)}
        .wrap{height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:22px;text-align:center}
        .bld{position:relative;width:132px;height:112px}
        .roof{position:absolute;left:6px;right:6px;top:0;height:10px;border-radius:3px;background:#5eead4;box-shadow:0 0 24px rgba(94,234,212,.45)}
        .body{position:absolute;left:14px;right:14px;top:10px;bottom:0;border-radius:4px;background:#16202f;border:1px solid rgba(140,190,255,.18);
          display:grid;grid-template-columns:repeat(4,1fr);gap:7px;padding:12px 11px}
        .body i{border-radius:2px;background:#1b3156;animation:w 2.4s infinite}
        .body i:nth-child(3n){animation-delay:.6s}.body i:nth-child(4n+1){animation-delay:1.2s}.body i:nth-child(5n+2){animation-delay:1.8s}
        @keyframes w{0%,100%{background:#1b3156}45%,60%{background:#ffd28a;box-shadow:0 0 10px rgba(255,210,138,.55)}}
        h1{margin:0;font-size:22px;font-weight:800;letter-spacing:.2px}
        p{margin:0;color:#9aabc2}
        .bar{width:220px;height:4px;border-radius:4px;background:rgba(127,127,127,.25);overflow:hidden}
        .bar b{display:block;width:40%;height:100%;border-radius:4px;background:#5eead4;animation:b 1.3s ease-in-out infinite}
        @keyframes b{0%{transform:translateX(-100%)}100%{transform:translateX(250%)}}
        small{color:#6b7c94;font-size:12px}
        @media(prefers-reduced-motion:reduce){.body i,.bar b{animation:none}}
        </style><body><div class="wrap">
        <div class="bld" aria-hidden="true"><div class="roof"></div><div class="body"><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i></div></div>
        <div><h1>\(escape(L10n.t("waiting.title")))</h1>\(gloss("waiting.title"))</div>
        <div class="bar" aria-hidden="true"><b></b></div>
        <p>\(escape(detail))</p><small>\(escape(L10n.t("waiting.retry")))</small>\(gloss("waiting.retry"))
        </div></body></html>
        """
        guard html != lastWaitingHTML else { return }
        lastWaitingHTML = html
        webView.loadHTMLString(html, baseURL: nil)
    }

    private func escape(_ s: String) -> String {
        s.replacingOccurrences(of: "&", with: "&amp;").replacingOccurrences(of: "<", with: "&lt;")
            .replacingOccurrences(of: ">", with: "&gt;")
    }

    // MARK: - NSWindowDelegate

    /// The window stays alive when closed (isReleasedWhenClosed = false, web view kept): sounds and
    /// music go on from the menu bar. Coming back to the window also wakes the AudioContext up if
    /// WebKit suspended it in the meantime.
    func windowDidBecomeKey(_ notification: Notification) {
        guard showingMap else { return }
        webView.evaluateJavaScript("window.LOTRAudio && window.LOTRAudio.resume ? window.LOTRAudio.resume('fenêtre active') : 'absent'") { [weak self] result, _ in
            if let st = result as? String, st != "running" { self?.onPageLog?("natif: fenêtre active, contexte audio \(st) -> resume() demandé") }
        }
    }

    // MARK: - WKNavigationDelegate

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        if showingMap { lastWaitingHTML = ""; startWaiting() }
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        if showingMap { lastWaitingHTML = ""; startWaiting() }
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        lastWaitingHTML = ""
        startWaiting()
    }

    /// Links leaving the local map open in the default browser.
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        if let url = action.request.url, let host = url.host,
           url.scheme?.hasPrefix("http") == true, host != "127.0.0.1", host != "localhost" {
            NSWorkspace.shared.open(url)
            decisionHandler(.cancel)
            return
        }
        decisionHandler(.allow)
    }
}

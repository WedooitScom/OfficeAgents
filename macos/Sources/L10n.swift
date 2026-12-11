import Foundation

/// Language of the app's own strings (menu bar, menus, notifications, alerts, waiting screen).
/// Same 8 languages as the page (public/js/i18n.js). The page tells the app which language it uses
/// ({type: 'lang'} on the bridge) and the « Langue » submenu of the menu bar tells the page.
/// Remembered in UserDefaults; before the first choice, the system language (fr/en/it/es/ja), else fr.
/// Fallback key by key: language -> fr. Invented languages (elf / dwarf / ent): the French text is turned
/// into the invented language (Conlang, same algorithm and data as the page), args left untouched;
/// gloss() / tm() / tb() give the French next to it (menus, alerts). Ent: also slowed down.
enum L10n {
    struct Lang {
        let code: String
        let flag: String
        let name: String
        let locale: String
        let fantasy: Bool
        /// Name of an invented language in the language itself (empty for the real ones).
        var native: String { fantasy ? Conlang.name(code) : "" }
        /// "Elfique — Velisaine".
        var displayName: String { native.isEmpty ? name : "\(name) — \(native)" }
    }

    /// Le bureau n'existe qu'en français (la page aussi).
    static let langs: [Lang] = [
        Lang(code: "fr", flag: "🇫🇷", name: "Français", locale: "fr_FR", fantasy: false),
    ]
    static func isLang(_ code: String) -> Bool { langs.contains { $0.code == code } }

    private static let defaultsKey = "lang"

    /// Current language (UserDefaults, else the system language).
    static var lang: String {
        "fr"
    }

    static func systemLang() -> String {
        "fr"
    }

    /// Remembers a language. Returns false when invalid or unchanged.
    @discardableResult
    static func set(_ code: String) -> Bool {
        guard isLang(code) else { return false }
        let changed = code != lang || UserDefaults.standard.string(forKey: defaultsKey) == nil
        UserDefaults.standard.set(code, forKey: defaultsKey)
        return changed
    }

    /// Whether a language is an invented one (and its data is available).
    static func isFantasy(_ code: String) -> Bool {
        (langs.first { $0.code == code }?.fantasy ?? false) && Conlang.has(code)
    }

    static var locale: Locale { Locale(identifier: (langs.first { $0.code == lang } ?? langs[0]).locale) }

    // MARK: - lookup

    static func t(_ key: String, _ args: [String: String] = [:]) -> String { tl(lang, key, args) }

    static func tl(_ l: String, _ key: String, _ args: [String: String] = [:]) -> String {
        var template: String
        if isFantasy(l) {
            let fr = tables["fr"]?[key] ?? key
            template = Conlang.translate(l, fr)
            if l == "ent" && template != fr { template = slowKeeping(template) }
        } else {
            template = tables[l]?[key] ?? tables["fr"]?[key] ?? key
        }
        return fill(template, args)
    }

    /// Placeholders replaced by the args, in one pass (an arg is never read as a template).
    private static func fill(_ template: String, _ args: [String: String]) -> String {
        guard !args.isEmpty, template.contains("{") else { return template }
        var out = ""
        var rest = Substring(template)
        while let open = rest.firstIndex(of: "{") {
            out += rest[..<open]
            if let close = rest[open...].firstIndex(of: "}"), let v = args[String(rest[rest.index(after: open)..<close])] {
                out += v
                rest = rest[rest.index(after: close)...]
            } else {
                out += "{"
                rest = rest[rest.index(after: open)...]
            }
        }
        return out + rest
    }

    /// Ent: slowed down, protected terms of several words (commands, product names) left whole.
    private static func slowKeeping(_ s: String) -> String {
        var marked = s
        var kept: [String] = []
        for k in Conlang.keepTerms where k.contains(" ") && marked.contains(k) {
            marked = marked.replacingOccurrences(of: k, with: "{__keep\(kept.count)}")
            kept.append(k)
        }
        var out = entify(marked)
        for (i, k) in kept.enumerated() { out = out.replacingOccurrences(of: "{__keep\(i)}", with: k) }
        return out
    }

    /// French text of a key when the current language is an invented one, else nil.
    static func gloss(_ key: String, _ args: [String: String] = [:]) -> String? {
        isFantasy(lang) ? tl("fr", key, args) : nil
    }
    /// Menu item / button title: "invented (French)" in an invented language.
    static func tm(_ key: String, _ args: [String: String] = [:]) -> String {
        let s = t(key, args)
        guard let g = gloss(key, args), g != s else { return s }
        return "\(s) (\(g))"
    }
    /// Body text (alerts): the invented text, then the French one.
    static func tb(_ key: String, _ args: [String: String] = [:]) -> String {
        let s = t(key, args)
        guard let g = gloss(key, args), g != s else { return s }
        return "\(s)\n\n\(g)"
    }

    /// "1 compagnie active" / "3 compagnies actives": key.one / key.other.
    static func plural(_ key: String, _ n: Int, _ args: [String: String] = [:]) -> String {
        var a = args
        a["n"] = number(Double(n), 0)
        let one = n == 1 || (lang != "en" && lang != "it" && lang != "es" && lang != "ja" && n == 0)
        return t(key + (one ? ".one" : ".other"), a)
    }
    /// French plural, for glosses.
    static func pluralFr(_ key: String, _ n: Int, _ args: [String: String] = [:]) -> String {
        var a = args
        a["n"] = number(Double(n), 0)
        return tl("fr", key + (n <= 1 ? ".one" : ".other"), a)
    }

    static func number(_ v: Double, _ digits: Int) -> String {
        let f = NumberFormatter()
        f.locale = locale
        f.numberStyle = .decimal
        f.minimumFractionDigits = digits
        f.maximumFractionDigits = digits
        return f.string(from: NSNumber(value: v)) ?? String(v)
    }

    /// Ent: "Le serveur démarre sur le port 4777" -> "Hrrm… le… serveur… démarre… sur… le… port… {port}…".
    /// Short labels (3 words or less: menu items, buttons) stay as they are.
    static func entify(_ s: String) -> String {
        let words = s.split(whereSeparator: { $0 == " " || $0 == "\n" }).map(String.init)
        guard words.count > 3 else { return s }
        var out: [String] = []
        for (i, w0) in words.enumerated() {
            var w = w0
            if let last = out.last, w.allSatisfy({ ":;!?»%.,…".contains($0) }) {
                out[out.count - 1] = String(last.hasSuffix("…") ? last.dropLast() : Substring(last)) + " " + w + (w.hasSuffix(".") || w.hasSuffix("!") || w.hasSuffix("?") ? "" : "…")
                continue
            }
            if i == 0, let f = w.first, f.isUppercase, w.count > 1, w.dropFirst().first?.isLowercase == true {
                w = f.lowercased() + w.dropFirst()
            }
            out.append(w.hasSuffix("…") || w.hasSuffix(".") || w.hasSuffix("!") || w.hasSuffix("?") ? w : w + "…")
        }
        return "Hrrm… " + out.joined(separator: " ")
    }

    // MARK: - tables

    static let tables: [String: [String: String]] = ["fr": fr]

    static let fr: [String: String] = [
        "app.name": "Bureau des agents",
        "menu.language": "Langue",
        "menu.companies.one": "{n} session active",
        "menu.companies.other": "{n} sessions actives",
        "menu.summary": "{companies} · {coding} codent · {waiting} en attente",
        "menu.waitingHeader": "En attente de ta réponse",
        "menu.company": "Session",
        "menu.demoTag": " (démo)",
        "menu.five": "Limite 5 h",
        "menu.seven": "Limite 7 jours",
        "menu.limitRefilled": "{name} : limite remise à zéro",
        "menu.limitLine": "{name} : {pct} %",
        "menu.limitReset": " — reset dans {left}",
        "menu.limitsPending": "Limites : en attente de la status line",
        "menu.limitsHint": "Les limites 5 h / 7 jours n'apparaissent qu'avec une session Claude Code lancée dans un terminal (status line). Jetons du jour : d'après les transcripts.",
        "menu.tokensToday": "Jetons du jour : {n}",
        "menu.unreachable": "Serveur du bureau injoignable",
        "menu.openMap": "Ouvrir le bureau",
        "menu.demo": "Mode démo",
        "menu.openBrowser": "Ouvrir dans le navigateur",
        "menu.testNotif": "Tester les notifications",
        "menu.chooseMusic": "Choisir ta musique…",
        "menu.yourMusic": "Ta musique : {name}",
        "menu.resetMusic": "Revenir à la musique générée",
        "menu.installHooks": "Installer les hooks Claude Code…",
        "menu.uninstallHooks": "Désinstaller les hooks Claude Code…",
        "menu.quit": "Quitter Bureau des agents",
        "server.external": "Serveur existant sur le port {port}",
        "server.embedded": "Serveur intégré sur le port {port}",
        "server.failed": "Serveur indisponible",
        "server.crashed": "Le serveur s'est arrêté plusieurs fois. Consulte {path}.",
        "server.noNode": "Node.js est introuvable.",
        "server.launchFailed": "Impossible de lancer Node : {error}",
        "server.musicExternal": "Le bureau utilise un serveur déjà lancé sur le port {port} (par exemple npm start) : ta musique ne peut être servie que par le serveur intégré de l'app. Arrête ce serveur puis relance l'app.",
        "server.musicUnreadable": "Ce fichier n'est pas lisible comme musique (formats : mp3, m4a, aac, wav, aiff).",
        "server.musicRefused": "Le serveur du bureau n'a pas accepté la musique ({error}).",
        "notif.waitTitle": "🔔 {project} attend ta réponse",
        "notif.someCompany": "Une session",
        "notif.fires": "Il frappe à la porte de ton bureau.",
        "notif.limit95": "⚠️ Limite 5 h presque atteinte",
        "notif.limit80": "⚠️ Limite 5 h à 80 %",
        "notif.limitBody": "{pct} % de la limite d'usage de Claude sur 5 h.",
        "notif.resetIn": " Reset dans {left}.",
        "notif.testTitle": "🔔 Test — les notifications du bureau fonctionnent",
        "notif.testBody": "Tu seras prévenu ici quand un agent attend ta réponse.",
        "wait.permission": "Demande la permission d'utiliser {tool}",
        "wait.input": "Attend ta réponse",
        "wait.attention": "Réclame ton attention",
        "wait.plan": "Plan à approuver",
        "dur.s": "{n} s",
        "dur.m": "{n} min",
        "dur.hm": "{h} h {mm}",
        "dur.dh": "{d} j {h} h",
        "fmt.k": "{n} k",
        "fmt.M": "{n} M",
        "fmt.G": "{n} G",
        "fmt.usd": "{n} $",
        "alert.ok": "OK",
        "alert.deniedTitle": "Notifications refusées",
        "alert.deniedText": "macOS bloque les notifications de Bureau des agents. Dans Réglages Système > Notifications (qui viennent de s'ouvrir), choisis Bureau des agents et active « Autoriser les notifications ».",
        "alert.notAuthTitle": "Notifications non autorisées",
        "alert.notAuthText": "L'autorisation n'a pas été accordée (état : {state}). Réessaie depuis ce menu.",
        "alert.nodeTitle": "Node.js est introuvable",
        "alert.nodeText": "Le bureau a besoin de Node.js (version 18 ou plus) pour faire tourner son serveur local.\nEmplacements cherchés : /opt/homebrew/bin/node, /usr/local/bin/node, ~/.nvm/versions/node/*/bin/node, puis « command -v node » dans un shell de connexion zsh.\nInstalle Node (par exemple « brew install node » ou nvm), puis relance l'app.",
        "alert.nodeOpen": "Ouvrir nodejs.org",
        "hooks.installQ": "Installer les hooks Claude Code ?",
        "hooks.uninstallQ": "Désinstaller les hooks Claude Code ?",
        "hooks.installText": "Les hooks du bureau vont être ajoutés à {settings} (tes autres réglages et hooks sont conservés, sauvegarde dans settings.json.bak-office).\n\nScript utilisé : {script}",
        "hooks.uninstallText": "Les hooks du bureau vont être retirés de {settings} (sauvegarde dans settings.json.bak-office). Tes autres hooks sont conservés.",
        "hooks.install": "Installer",
        "hooks.uninstall": "Désinstaller",
        "hooks.cancel": "Annuler",
        "hooks.installed": "Hooks installés",
        "hooks.uninstalled": "Hooks désinstallés",
        "hooks.failed": "Échec",
        "hooks.relaunch": "Relance tes sessions Claude Code (ou /hooks) pour les activer.",
        "music.errorTitle": "Impossible d'utiliser cette musique",
        "music.panelTitle": "Choisir ta musique",
        "music.panelMessage": "Le fichier reste à sa place : le bureau ne mémorise que son emplacement.",
        "music.panelPrompt": "Choisir",
        "main.about": "À propos de Bureau des agents",
        "main.hide": "Masquer Bureau des agents",
        "main.hideOthers": "Masquer les autres",
        "main.edit": "Édition",
        "main.copy": "Copier",
        "main.paste": "Coller",
        "main.selectAll": "Tout sélectionner",
        "main.view": "Présentation",
        "main.fullScreen": "Plein écran",
        "main.reload": "Recharger",
        "main.window": "Fenêtre",
        "main.close": "Fermer",
        "main.minimize": "Réduire",
        "main.map": "Bureau",
        "waiting.title": "Le bureau ouvre ses portes…",
        "waiting.starting": "Le serveur du bureau démarre sur le port {port}…",
        "waiting.retry": "Nouvel essai chaque seconde.",
        "focus.menuSessions": "Sessions",
        "focus.menuNoSession": "Aucune session active",
        "focus.menuSettings": "Aller aux sessions",
        "focus.menuDesktopHeader": "Sessions de l'app Claude (bureau) :",
        "focus.menuDesktopLink": "Lien direct vers la session",
        "focus.menuDesktopApp": "Juste ouvrir Claude",
        "focus.menuNotifHeader": "Clic sur une notification « attend ta réponse » :",
        "focus.menuNotifSession": "Aller à la session",
        "focus.menuNotifMap": "Ouvrir le bureau",
        "focus.menuWaitingTip": "Clique pour aller à cette session",
        "focus.ok": "OK",
        "focus.cancel": "Annuler",
        "focus.resume": "Reprendre",
        "focus.openMap": "Ouvrir le bureau",
        "focus.goneTitle": "Session introuvable",
        "focus.goneText": "Cet agent n'est plus sur le bureau.",
        "focus.demoTitle": "Session de démonstration",
        "focus.demoText": "Les sessions du mode démo n'ont pas de vraie session Claude Code.",
        "focus.noOriginTitle": "Origine de la session inconnue",
        "focus.noOriginText": "Le bureau ne sait pas où tourne cette session : elle a été vue avant la mise à jour des hooks, ou son terminal n'est pas reconnu. Elle le saura au prochain événement de la session.",
        "focus.unknownApp": "Cette session tourne dans « {what} », que le bureau ne sait pas mettre au premier plan. Ouvre-la à la main.",
        "focus.resumeTitle": "Reprendre cette session ?",
        "focus.resumeEnded": "La session de {project} est terminée. La reprendre dans une nouvelle fenêtre du Terminal (claude --resume) ?",
        "focus.resumeTabMissing": "Aucun onglet de {app} ne correspond à la session de {project} (fermé ?). La reprendre dans une nouvelle fenêtre du Terminal (claude --resume) ?",
        "focus.resumeNoId": "L'identifiant de cette session n'est pas valide : impossible de la reprendre automatiquement.",
        "focus.automationTitle": "Autorisation nécessaire",
        "focus.automationText": "macOS empêche Bureau des agents de piloter {app}. Dans Réglages Système > Confidentialité et sécurité > Automatisation, autorise Bureau des agents à contrôler {app}, puis réessaie.",
        "focus.scriptFailedTitle": "Impossible d'aller à la session",
        "focus.appMissingTitle": "Application introuvable",
        "focus.appMissingText": "{name} n'est pas installée sur ce Mac.",
        "focus.thisCompany": "cette session",
    ]

}

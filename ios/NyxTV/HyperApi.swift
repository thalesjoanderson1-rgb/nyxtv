import Foundation
import CryptoKit
import Security

/// Hyper (protocolo novo do app 4.x): passe assinado (HMAC) -> cookie -> token da página -> /api/play.
actor HyperApi {
    static let shared = HyperApi()

    private let base = "https://hyper.hyperapps.site"
    private let chave = "917hfRJCw-3JIvWRn_mzaevX8Wimvy66DNlgqyGe2-0ikTCw8Vtoodktm7I1adOQ"
    private let ua = "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0 Mobile Safari/537.36"
    private var cookie = ""
    private var expira: Double = 0

    private func b64u(_ d: Data) -> String {
        d.base64EncodedString()
            .replacingOccurrences(of: "+", with: "-")
            .replacingOccurrences(of: "/", with: "_")
            .replacingOccurrences(of: "=", with: "")
    }

    private func passe() async throws -> String {
        let agora = Int(Date().timeIntervalSince1970)
        if !cookie.isEmpty && expira > Double(agora) + 120 { return cookie }
        var bytes = [UInt8](repeating: 0, count: 18)
        _ = SecRandomCopyBytes(kSecRandomDefault, 18, &bytes)
        let n = b64u(Data(bytes))
        let mac = HMAC<SHA256>.authenticationCode(for: Data("\(agora)|\(n)".utf8), using: SymmetricKey(data: Data(chave.utf8)))
        let sig = b64u(Data(mac))
        let corpo: [String: Any] = ["ts": agora, "n": n, "sig": sig, "v": 11]
        guard let url = URL(string: base + "/api/app-session") else { throw NetError.dados }
        var req = URLRequest(url: url)
        req.httpMethod = "POST"
        req.timeoutInterval = 20
        req.setValue(ua, forHTTPHeaderField: "User-Agent")
        req.setValue("application/json; charset=utf-8", forHTTPHeaderField: "Content-Type")
        req.setValue("*/*", forHTTPHeaderField: "Accept")
        req.httpBody = try JSONSerialization.data(withJSONObject: corpo)
        let (d, h) = try await httpData(req)
        guard h.statusCode < 400,
              let o = try? JSONSerialization.jsonObject(with: d) as? [String: Any],
              let pass = o["pass"] as? String, !pass.isEmpty else { throw NetError.dados }
        let nome = strDe(o["cookie"]).isEmpty ? "hyper_app" : strDe(o["cookie"])
        cookie = "\(nome)=\(pass)"
        expira = doubleDe(o["exp"])
        return cookie
    }

    private func abrir(_ urlStr: String) async throws -> String {
        guard let url = URL(string: urlStr) else { throw NetError.dados }
        var req = URLRequest(url: url)
        req.timeoutInterval = 25
        req.setValue(ua, forHTTPHeaderField: "User-Agent")
        req.setValue("https://hyper.hyperapps.site/", forHTTPHeaderField: "Referer")
        req.setValue("*/*", forHTTPHeaderField: "Accept")
        req.setValue(try await passe(), forHTTPHeaderField: "Cookie")
        let (d, h) = try await httpData(req)
        guard h.statusCode < 400 else { throw NetError.http(h.statusCode) }
        return String(data: d, encoding: .utf8) ?? ""
    }

    private static func acharToken(_ html: String) -> String {
        guard let re = try? NSRegularExpression(pattern: #"\\?"token\\?":\\?"([^"\\]+)"#) else { return "" }
        let ns = html as NSString
        guard let m = re.firstMatch(in: html, range: NSRange(location: 0, length: ns.length)) else { return "" }
        return ns.substring(with: m.range(at: 1))
    }

    func fontes(_ fonte: String, _ legendado: Bool) async -> [Fonte] {
        var caminho = fonte
        if caminho.hasPrefix("hyper://") { caminho = String(caminho.dropFirst("hyper://".count)) }
        caminho = caminho.trimmingCharacters(in: CharacterSet(charactersIn: "/"))
        if caminho.isEmpty { return [] }
        let pagina = base + "/" + caminho
        var token = Self.acharToken((try? await abrir(pagina)) ?? "")
        if token.isEmpty {
            token = Self.acharToken((try? await abrir(pagina + "/assistir")) ?? "")
        }
        if token.isEmpty { return [] }
        guard let enc = token.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) else { return [] }
        guard let js = try? await abrir(base + "/api/play?t=" + enc),
              let dados = js.data(using: .utf8),
              let o = try? JSONSerialization.jsonObject(with: dados) as? [String: Any],
              let src = o["sources"] as? [[String: Any]] else { return [] }
        var saida: [(Fonte, Int)] = []
        for s in src {
            if strDe(s["kind"]).lowercased() != "file" { continue }
            let url = strDe(s["url"])
            if url.isEmpty { continue }
            let audio = strDe(s["audio"])
            var notaAudio = 1
            if legendado && audio == "sub" { notaAudio = 3 }
            else if !legendado && audio == "dub" { notaAudio = 3 }
            else if audio == "dub" || audio == "sub" { notaAudio = 2 }
            var notaQ = 1
            switch strDe(s["quality"]).lowercased() {
            case "2160p", "4k": notaQ = 5
            case "1080p": notaQ = 4
            case "720p": notaQ = 3
            case "480p": notaQ = 2
            default: break
            }
            saida.append((Fonte(id: url, url: url, audio: audio, qualidade: strDe(s["quality"])), notaAudio * 10 + notaQ))
        }
        return saida.sorted { $0.1 > $1.1 }.map { $0.0 }
    }
}

import Foundation
import CryptoKit
import Security

/// Every Cine (mesmo protocolo do app/desktop): handshake X25519 + HKDF, AES-256-GCM por chamada, HMAC X-Sign.
actor EveryCineApi {
    static let shared = EveryCineApi()

    private let host = "https://media-api.ziecrx.com"
    private let appId = "android-v2"
    private let segredo = Data("d17a68b81b07ab6fa7978b7a8bce16e882fc456d8e0d951492ee38807f2e20fa".utf8)
    private let deviceId: String

    private var privKey: Curve25519.KeyAgreement.PrivateKey?
    private var sessionId = ""
    private var segredoKey = Data()
    private var token = ""

    init() {
        let uid = UUID().uuidString.replacingOccurrences(of: "-", with: "").lowercased()
        deviceId = "d_" + String(uid.prefix(12))
    }

    // MARK: - Cripto

    private func hmacHex(_ chave: Data, _ texto: String) -> String {
        let mac = HMAC<SHA256>.authenticationCode(for: Data(texto.utf8), using: SymmetricKey(data: chave))
        return mac.map { String(format: "%02x", $0) }.joined()
    }

    private func sha256Hex(_ texto: String) -> String {
        let d = SHA256.hash(data: Data(texto.utf8))
        return d.map { String(format: "%02x", $0) }.joined()
    }

    private func hkdf(_ ikm: Data, _ salt: Data, _ info: String, _ bytes: Int = 32) -> Data {
        let chave = HKDF<SHA256>.deriveKey(inputKeyMaterial: SymmetricKey(data: ikm), salt: salt, info: Data(info.utf8), outputByteCount: bytes)
        return chave.withUnsafeBytes { Data($0) }
    }

    private func hexAleatorio(_ qtd: Int) -> String {
        var bytes = [UInt8](repeating: 0, count: qtd)
        _ = SecRandomCopyBytes(kSecRandomDefault, qtd, &bytes)
        return bytes.map { String(format: "%02x", $0) }.joined()
    }

    private func cifrar(_ chave: Data, _ texto: String) -> String {
        guard let sealed = try? AES.GCM.seal(Data(texto.utf8), using: SymmetricKey(data: chave)),
              let combined = sealed.combined else { return "" }
        return combined.base64EncodedString()
    }

    private func decifrar(_ chave: Data, _ b64: String) -> String {
        let limpo = b64.trimmingCharacters(in: .whitespacesAndNewlines)
        guard let raw = Data(base64Encoded: limpo),
              let box = try? AES.GCM.SealedBox(combined: raw),
              let aberto = try? AES.GCM.open(box, using: SymmetricKey(data: chave)) else { return "" }
        return String(data: aberto, encoding: .utf8) ?? ""
    }

    // MARK: - Sessão e chamadas

    private func garantirSessao() async throws {
        if !sessionId.isEmpty { return }
        let priv = Curve25519.KeyAgreement.PrivateKey()
        let pubB64 = priv.publicKey.rawRepresentation.base64EncodedString()
        let ts = Int(Date().timeIntervalSince1970 * 1000)
        let corpo: [String: Any] = [
            "appId": appId,
            "clientPub": pubB64,
            "timestamp": ts,
            "sign": hmacHex(segredo, "\(appId)\n\(ts)"),
        ]
        guard let url = URL(string: host + "/api/handshake") else { throw NetError.dados }
        var req = URLRequest(url: url)
        req.httpMethod = "POST"
        req.timeoutInterval = 25
        req.setValue("application/json", forHTTPHeaderField: "content-type")
        req.httpBody = try JSONSerialization.data(withJSONObject: corpo)
        let (d, h) = try await httpData(req)
        guard h.statusCode < 400,
              let raiz = try? JSONSerialization.jsonObject(with: d) as? [String: Any] else { throw NetError.http(h.statusCode) }
        let dados = (raiz["data"] as? [String: Any]) ?? raiz
        let id = strDe(dados["sessionId"])
        guard let serverData = Data(base64Encoded: strDe(dados["serverPub"])), serverData.count == 32, !id.isEmpty else { throw NetError.dados }
        let serverPub = try Curve25519.KeyAgreement.PublicKey(rawRepresentation: serverData)
        let bruto = try priv.sharedSecretFromKeyAgreement(with: serverPub)
        let segredoCompartilhado = bruto.withUnsafeBytes { Data($0) }
        privKey = priv
        sessionId = id
        segredoKey = hkdf(segredoCompartilhado, Data(id.utf8), "karo-v1", 32)
    }

    private func abrir(_ texto: String, _ chave: Data) -> String {
        let limpo = texto.trimmingCharacters(in: .whitespacesAndNewlines)
        if limpo.hasPrefix("{") {
            if let raiz = try? JSONSerialization.jsonObject(with: Data(limpo.utf8)) as? [String: Any] {
                if let s = raiz["data"] as? String {
                    return s.hasPrefix("{") ? limpo : decifrar(chave, s)
                }
                if let o = raiz["data"] as? [String: Any], let ct = o["ciphertext"] as? String {
                    return decifrar(chave, ct)
                }
            }
            return limpo
        }
        return decifrar(chave, limpo)
    }

    private func executar(_ caminho: String, _ corpo: [String: Any], _ autorizacao: String?) async throws -> String {
        let ts = Int(Date().timeIntervalSince1970 * 1000)
        let nonce = hexAleatorio(16)
        let chave = hkdf(segredoKey, Data(repeating: 0, count: 32), "\(ts):\(nonce):\(caminho)", 32)
        let corpoJson: [String: Any] = corpo.isEmpty ? [:] : corpo
        let corpoJsonTxt = (try? JSONSerialization.data(withJSONObject: corpoJson))
            .flatMap { String(data: $0, encoding: .utf8) } ?? "{}"
        let corpoCifrado = cifrar(chave, corpoJsonTxt)
        let assinatura = hmacHex(segredo, "\(appId)\n\(sessionId)\n\(ts)\n\(nonce)\n\(sha256Hex(corpoCifrado))")
        guard let url = URL(string: host + caminho) else { throw NetError.dados }
        var req = URLRequest(url: url)
        req.httpMethod = "POST"
        req.timeoutInterval = 30
        req.setValue(appId, forHTTPHeaderField: "X-App-Id")
        req.setValue(sessionId, forHTTPHeaderField: "X-Session-Id")
        req.setValue(String(ts), forHTTPHeaderField: "X-Timestamp")
        req.setValue(nonce, forHTTPHeaderField: "X-Nonce")
        req.setValue(assinatura, forHTTPHeaderField: "X-Sign")
        req.setValue("default", forHTTPHeaderField: "X-Portal-Code")
        req.setValue(deviceId, forHTTPHeaderField: "X-Device-Id")
        req.setValue(deviceId, forHTTPHeaderField: "X-Karo-Device-Id")
        req.setValue("iPhone", forHTTPHeaderField: "X-Karo-Device-Model")
        req.setValue("10003", forHTTPHeaderField: "X-Karo-Apk-Version")
        req.setValue("iOS", forHTTPHeaderField: "X-Karo-Sys-Version")
        req.setValue("ec-ows", forHTTPHeaderField: "X-Karo-Channel-Code")
        req.setValue("arm64", forHTTPHeaderField: "X-Karo-Cpu")
        req.setValue("application/octet-stream", forHTTPHeaderField: "content-type")
        if let a = autorizacao { req.setValue("Bearer " + a, forHTTPHeaderField: "Authorization") }
        req.httpBody = Data(corpoCifrado.utf8)
        let (d, h) = try await httpData(req)
        let texto = String(data: d, encoding: .utf8) ?? ""
        if h.statusCode >= 400 { throw NetError.http(h.statusCode) }
        return abrir(texto, chave)
    }

    private func autenticar() async throws -> String {
        let claro = try await executar("/api/user/auth/anonymous", [:], nil)
        guard let raiz = try JSONSerialization.jsonObject(with: Data(claro.utf8)) as? [String: Any] else { throw NetError.dados }
        let dados = (raiz["data"] as? [String: Any]) ?? raiz
        let valor = strDe(dados["accessToken"]).isEmpty ? strDe(dados["token"]) : strDe(dados["accessToken"])
        if valor.isEmpty { throw NetError.dados }
        return valor
    }

    func chamar(_ caminho: String, _ corpo: [String: Any] = [:]) async throws -> String {
        try await garantirSessao()
        if token.isEmpty { token = try await autenticar() }
        do {
            return try await executar(caminho, corpo, token)
        } catch NetError.http(let code) where code == 401 {
            sessionId = ""
            token = ""
            segredoKey = Data()
            try await garantirSessao()
            token = try await autenticar()
            return try await executar(caminho, corpo, token)
        }
    }

    func json(_ caminho: String, _ corpo: [String: Any] = [:]) async throws -> [String: Any] {
        let texto = try await chamar(caminho, corpo)
        guard let d = texto.data(using: .utf8),
              let o = try? JSONSerialization.jsonObject(with: d) as? [String: Any] else { throw NetError.dados }
        return o
    }

    // MARK: - VOD

    private func itemDe(_ prog: [String: Any], _ ehAnime: Bool) -> VodItem? {
        let id = strDe(prog["id"])
        if id.isEmpty { return nil }
        let capas = prog["covers"] as? [String: Any]
        var poster = strDe(capas?["portrait"])
        if poster.isEmpty { poster = strDe(capas?["square"]) }
        let serie = strDe(prog["programType"]).uppercased() != "MOVIE"
        let bruto = strDe(prog["title"])
        let titulo = bruto.isEmpty ? "Sem título" : bruto
        let tituloFinal = (serie || ehAnime) ? baseDoTitulo(titulo) : titulo
        return VodItem(id: "ec:" + id, fonte: "ec", tipo: ehAnime ? "anime" : (serie ? "serie" : "filme"),
                       titulo: tituloFinal, ano: 0, poster: poster, sinopse: "", urls: [], eps: [], totalEps: 0)
    }

    func carregarCatalogo() async -> [VodItem] {
        guard let raiz = try? await json("/api/media/v2/bundle") else { return [] }
        let dados = (raiz["data"] as? [String: Any]) ?? raiz
        guard let abas = dados["tabs"] as? [[String: Any]] else { return [] }
        var itens: [String: VodItem] = [:]
        var ordem: [String] = []
        var bases = Set<String>()
        let limite = 4000
        var cortou = false

        for aba in abas {
            if (aba["enabled"] as? Bool) == false { continue }
            let codigo = strDe(aba["categoryCode"])
            if codigo.isEmpty { continue }
            let ehAnime = codigo.contains("vod-db8s") || strDe(aba["name"]).lowercased().contains("anime")
            guard let tab = try? await json("/api/media/v2/bundle/tab", ["tabCode": codigo]) else { continue }
            let cont = (tab["data"] as? [String: Any]) ?? tab
            guard let cols = cont["columns"] as? [[String: Any]] else { continue }
            for col in cols {
                guard let progs = col["programs"] as? [[String: Any]] else { continue }
                for p in progs {
                    guard let item = itemDe(p, ehAnime) else { continue }
                    if let atual = itens[item.id] {
                        if item.tipo == "anime" && atual.tipo != "anime" {
                            itens[item.id] = VodItem(id: atual.id, fonte: atual.fonte, tipo: "anime", titulo: atual.titulo, ano: atual.ano, poster: atual.poster, sinopse: atual.sinopse, urls: [], eps: [], totalEps: 0)
                        }
                    } else {
                        let chaveBase = item.tipo == "filme" ? "" : normTitulo(baseDoTitulo(item.titulo))
                        if !chaveBase.isEmpty && !bases.insert(chaveBase).inserted { continue }
                        itens[item.id] = item
                        ordem.append(item.id)
                    }
                    if itens.count >= limite { cortou = true; break }
                }
                if cortou { break }
            }
            if cortou { break }
        }
        return ordem.compactMap { itens[$0] }
    }

    private func midiasDe(_ lista: [[String: Any]]?) -> [String] {
        guard let lista = lista else { return [] }
        var notas: [(String, Int)] = []
        for m in lista {
            let cid = strDe(m["contentId"])
            if cid.isEmpty || notas.contains(where: { $0.0 == cid }) { continue }
            var n = 0
            if strDe(m["codec"]).lowercased() == "h264" { n += 4 }
            if strDe(m["format"]).lowercased() == "mp4" { n += 3 }
            switch strDe(m["quality"]) {
            case "1080p": n += 3
            case "720p": n += 2
            case "480p": n += 1
            default: break
            }
            notas.append((cid, n))
        }
        return notas.sorted { $0.1 > $1.1 }.map { $0.0 }
    }

    func preparar(_ item: VodItem) async -> VodItem {
        let pid = String(item.id.dropFirst(3))
        guard let raiz = try? await json("/api/media/programs/v2/detail", ["programId": pid]) else { return item }
        let d = (raiz["data"] as? [String: Any]) ?? raiz
        let capas = d["covers"] as? [String: Any]
        let poster = strDe(capas?["portrait"]).isEmpty ? item.poster : strDe(capas?["portrait"])
        let ano = Int(strDe(d["year"])) ?? 0
        let sinopse = strDe(d["description"])
        let serie = strDe(d["programType"]).uppercased() != "MOVIE"

        if serie {
            var ids: [String] = [pid]
            if let irmaos = d["seriesList"] as? [[String: Any]] {
                for ir in irmaos {
                    if ids.count >= 60 { break }
                    let sid = strDe(ir["id"])
                    if !sid.isEmpty && sid != pid && !ids.contains(sid) { ids.append(sid) }
                }
            }
            var eps: [VodEp] = []
            var vistos = Set<String>()
            for sid in ids {
                let det: [String: Any]
                if sid == pid {
                    det = d
                } else {
                    guard let rr = try? await json("/api/media/programs/v2/detail", ["programId": sid]) else { continue }
                    det = (rr["data"] as? [String: Any]) ?? rr
                }
                let season = max(intDe(det["seasonNo"]), 1)
                let lista = det["episodes"] as? [[String: Any]] ?? []
                for (i, ep) in lista.enumerated() {
                    let epId = strDe(ep["id"])
                    if epId.isEmpty || !vistos.insert(epId).inserted { continue }
                    let midias = midiasDe(ep["availableMedia"] as? [[String: Any]])
                    if midias.isEmpty { continue }
                    let urls = midias.map { "ec-play://\(epId)|\($0)" }
                    let numero = intDe(ep["episodeOrder"]) > 0 ? intDe(ep["episodeOrder"]) : (i + 1)
                    eps.append(VodEp(id: epId, t: season, e: numero, titulo: strDe(ep["title"]), urls: urls))
                }
            }
            eps.sort { ($0.t, $0.e) < ($1.t, $1.e) }
            let principal = eps.first?.urls.first ?? ""
            let titulo = baseDoTitulo(strDe(d["title"]).isEmpty ? item.titulo : strDe(d["title"]))
            let total = intDe(d["totalEpisodes"])
            return VodItem(id: item.id, fonte: item.fonte, tipo: item.tipo == "anime" ? "anime" : "serie",
                           titulo: titulo, ano: ano, poster: poster, sinopse: sinopse,
                           urls: principal.isEmpty ? [] : [principal], eps: eps, totalEps: total > 0 ? total : eps.count)
        }

        let midias = midiasDe(d["availableMedia"] as? [[String: Any]])
        let urls = midias.map { "ec-play://\(pid)|\($0)" }
        return VodItem(id: item.id, fonte: item.fonte, tipo: item.tipo, titulo: item.titulo, ano: ano,
                       poster: poster, sinopse: sinopse, urls: urls, eps: [], totalEps: 0)
    }

    func resolver(_ fonte: String) async -> [Fonte] {
        let limpo = fonte.replacingOccurrences(of: "ec-play://", with: "")
        let partes = limpo.components(separatedBy: "|")
        if partes.count != 2 { return [] }
        guard let raiz = try? await json("/api/media/programs/play", ["programId": partes[0], "mediaResourceId": partes[1]]) else { return [] }
        let dados = (raiz["data"] as? [String: Any]) ?? raiz
        let url = strDe(dados["url"])
        return url.isEmpty ? [] : [Fonte(id: url, url: url, audio: "", qualidade: "")]
    }
}

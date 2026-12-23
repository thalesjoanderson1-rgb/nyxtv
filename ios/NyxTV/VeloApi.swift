import Foundation

/// Cliente do Velo Play (mesma API do app Android): login, catálogo, detalhe, episódios e playinfo.
actor VeloApi {
    static let shared = VeloApi()

    private let bases = ["https://fastcdn.bond/velo/tv", "https://vodcast.sbs/velo/tv"]
    private let ua = "Velo Play/1.5.0 (Linux; Android 7.1.2; SM-G977N) com.global.veloplaytv/10500"

    private var access = ""
    private var refreshTok = ""
    private var exp: Double = 0

    // MARK: - HTTP

    private func exec(_ method: String, _ path: String, _ corpo: [String: Any]?, _ token: String) async throws -> [String: Any] {
        var ultimo: Error = NetError.dados
        for base in bases {
            guard let url = URL(string: base + path) else { continue }
            var req = URLRequest(url: url)
            req.httpMethod = method
            req.timeoutInterval = 25
            req.setValue(ua, forHTTPHeaderField: "User-Agent")
            req.setValue("pt", forHTTPHeaderField: "Accept-Language")
            req.setValue("application/json", forHTTPHeaderField: "Accept")
            req.setValue("Bearer " + token, forHTTPHeaderField: "Authorization")
            if method == "POST" {
                req.setValue("application/json; charset=UTF-8", forHTTPHeaderField: "Content-Type")
                req.httpBody = try? JSONSerialization.data(withJSONObject: corpo ?? [:])
            }
            do {
                let (d, h) = try await httpData(req)
                if h.statusCode >= 400 { throw NetError.http(h.statusCode) }
                guard let o = try? JSONSerialization.jsonObject(with: d) as? [String: Any] else { throw NetError.dados }
                return o
            } catch NetError.http(let code) {
                throw NetError.http(code)
            } catch {
                ultimo = error
            }
        }
        throw ultimo
    }

    private func entrar() async throws {
        let corpo: [String: Any] = [
            "canal_code": "yeqY",
            "device_id": "b313dcab-85b8-4768-8937-da1731c8508b",
            "password": "pbkdf2_sha256$1200000$L1Lp7AVtej4jpV2OAdUMsb$iLfYUQ6Pw9H84wl5nr65Ub0WU1z011Tyuf6ETrjduo8=",
            "username": "Uk4bTBudcx",
        ]
        let r = try await exec("POST", "/user/v1/login", corpo, "")
        if intDe(r["code"]) != 0 { throw NetError.dados }
        guardar(r["token"] as? [String: Any])
    }

    private func renovar() async throws -> Bool {
        if refreshTok.isEmpty { return false }
        guard let r = try? await exec("POST", "/user/v1/token/refresh", ["refresh_token": refreshTok], access),
              intDe(r["code"]) == 0, let t = r["token"] as? [String: Any] else { return false }
        guardar(t)
        return true
    }

    private func guardar(_ token: [String: Any]?) {
        guard let token = token else { return }
        let novo = strDe(token["access"])
        if novo.isEmpty { return }
        access = novo
        let nr = strDe(token["refresh"])
        if !nr.isEmpty { refreshTok = nr }
        let jwtExp = expDoJwt(novo)
        exp = jwtExp > 0 ? jwtExp : Date().timeIntervalSince1970 + 1500
    }

    private func expDoJwt(_ jwt: String) -> Double {
        let partes = jwt.components(separatedBy: ".")
        if partes.count < 2 { return 0 }
        var b64 = partes[1].replacingOccurrences(of: "-", with: "+").replacingOccurrences(of: "_", with: "/")
        while b64.count % 4 != 0 { b64 += "=" }
        guard let d = Data(base64Encoded: b64),
              let o = try? JSONSerialization.jsonObject(with: d) as? [String: Any] else { return 0 }
        return doubleDe(o["exp"])
    }

    func chamar(_ method: String, _ path: String, _ corpo: [String: Any]? = nil) async throws -> [String: Any] {
        let agora = Date().timeIntervalSince1970
        if access.isEmpty || exp <= agora + 45 {
            if !(try await renovar()) { try await entrar() }
        }
        do {
            return try await exec(method, path, corpo, access)
        } catch NetError.http(let code) where code == 401 {
            if !(try await renovar()) { try await entrar() }
            return try await exec(method, path, corpo, access)
        }
    }

    // MARK: - Catálogo

    func carregarCatalogo() async -> [VodItem] {
        var itens: [String: VodItem] = [:]
        var ordem: [String] = []
        var basesTitulo = Set<String>()

        func processar(_ lista: [[String: Any]], _ tipoRaiz: String) {
            for a in lista {
                let id = strDe(a["_id"])
                if id.isEmpty { continue }
                var tipo = tipoRaiz
                let tp = strDe(a["_type"]).uppercased()
                if tipo == "infantil" { tipo = tp == "MOVIE" ? "filme" : "serie" }
                let bruto = strDe(a["title"]).trimmingCharacters(in: .whitespacesAndNewlines)
                let tituloBruto = bruto.isEmpty ? "Sem título" : bruto
                let serie = tipo == "serie" || (tipo == "anime" && tp != "MOVIE")
                let titulo = serie ? baseDoTitulo(tituloBruto) : tituloBruto
                if serie {
                    let chave = normTitulo(titulo)
                    if !chave.isEmpty && !basesTitulo.insert(chave).inserted { continue }
                }
                let idFinal = "vl:" + id
                if itens[idFinal] != nil { continue }
                let poster = (a["posters"] as? [String])?.first ?? ""
                itens[idFinal] = VodItem(id: idFinal, fonte: "velo", tipo: tipo, titulo: titulo, ano: 0,
                                         poster: poster, sinopse: "", urls: [], eps: [], totalEps: 0)
                ordem.append(idFinal)
            }
        }

        func baixar(_ categoria: String, _ tipo: String) async {
            var pagina = 1
            var lidos = 0
            var total = Int.max
            while lidos < total && pagina <= 40 {
                do {
                    let r = try await self.chamar("GET", "/mar/v1/assets?id=\(categoria)&page=\(pagina)&page_size=1000")
                    let t = intDe(r["total"])
                    if t > 0 { total = t }
                    guard let lista = r["assets"] as? [[String: Any]], !lista.isEmpty else { break }
                    processar(lista, tipo)
                    lidos += lista.count
                    pagina += 1
                } catch {
                    break
                }
            }
        }

        let raizes: [(String, String, String)] = [
            ("hgKe", "U9RV", "anime"),
            ("r5Vv", "HCNB", "infantil"),
            ("FFDE", "xyC5", "serie"),
            ("nELh", "huPJ", "filme"),
        ]
        for (pai, cat, tipo) in raizes {
            await baixar(cat, tipo)
            if tipo == "infantil" {
                if let r = try? await chamar("GET", "/mar/v1/categories?pid=\(pai)"),
                   let subs = r["categories"] as? [[String: Any]] {
                    for s in subs {
                        let cid = strDe(s["_id"])
                        if !cid.isEmpty && cid != cat { await baixar(cid, tipo) }
                    }
                }
            }
        }
        return ordem.compactMap { itens[$0] }
    }

    // MARK: - Detalhe (temporadas/episódios)

    func preparar(_ item: VodItem) async -> VodItem {
        let id = String(item.id.dropFirst(3))
        guard let det = try? await chamar("GET", "/mar/v1/asset/\(id)/detail"),
              let asset = det["asset"] as? [String: Any] else { return item }
        let tp = strDe(asset["_type"]).uppercased()
        let bruto = strDe(asset["title"]).trimmingCharacters(in: .whitespacesAndNewlines)
        let tituloBruto = bruto.isEmpty ? item.titulo : bruto
        var ano = 0
        let ra = strDe(asset["release_at"])
        if ra.count >= 4 { ano = Int(ra.prefix(4)) ?? 0 }
        let sinopse = strDe(asset["description"])
        var poster = item.poster
        if let imgs = asset["images"] as? [[String: Any]] {
            var icon = "", post = ""
            for img in imgs {
                let u = strDe(img["url"])
                if u.isEmpty { continue }
                let tipoImg = strDe(img["type"])
                if tipoImg == "icon" && icon.isEmpty { icon = u }
                if tipoImg == "poster" && post.isEmpty { post = u }
            }
            if !post.isEmpty { poster = post } else if !icon.isEmpty { poster = icon }
        }
        let tituloFinal = (item.tipo == "serie" || item.tipo == "anime") ? baseDoTitulo(tituloBruto) : tituloBruto
        if tp == "MOVIE" {
            let fonte = "vl-play://" + id
            return VodItem(id: item.id, fonte: item.fonte, tipo: item.tipo, titulo: tituloFinal, ano: ano,
                           poster: poster, sinopse: sinopse, urls: [fonte], eps: [], totalEps: 0)
        }

        var temps: [Int: String] = [numeroTemporada(tituloBruto): id]
        if let irmaos = asset["brothers"] as? [[String: Any]] {
            for b in irmaos {
                let sid = strDe(b["_id"])
                if sid.isEmpty { continue }
                let num = numeroTemporada(strDe(b["title"]))
                if temps[num] == nil { temps[num] = sid }
            }
        }

        var eps: [VodEp] = []
        var vistos = Set<String>()
        for num in temps.keys.sorted() {
            guard let sid = temps[num] else { continue }
            var inicio = 1
            var total = Int.max
            while inicio <= total && vistos.count < 2000 {
                let fim = inicio + 499
                guard let resp = try? await chamar("GET", "/mar/v1/asset/\(sid)/children?seq_s=\(inicio)&seq_e=\(fim)"),
                      let lista = resp["items"] as? [[String: Any]], !lista.isEmpty else { break }
                let t = intDe(resp["total"])
                if t > 0 { total = t }
                var maior = inicio
                for (i, e) in lista.enumerated() {
                    let eid = strDe(e["_id"])
                    if eid.isEmpty || !vistos.insert(eid).inserted { continue }
                    let seq = intDe(e["seq"]) > 0 ? intDe(e["seq"]) : (inicio + i)
                    if seq > maior { maior = seq }
                    var tep = strDe(e["title"])
                    if tep == "null" { tep = "" }
                    let fonte = "vl-play://" + eid
                    eps.append(VodEp(id: eid, t: num, e: seq, titulo: tep, urls: [fonte]))
                }
                let proximo = total != Int.max ? maior + 1 : inicio + lista.count
                if proximo <= inicio { break }
                inicio = proximo
            }
        }
        eps.sort { ($0.t, $0.e) < ($1.t, $1.e) }
        let principal = eps.first?.urls.first ?? ""
        return VodItem(id: item.id, fonte: item.fonte, tipo: item.tipo == "anime" ? "anime" : "serie",
                       titulo: tituloFinal, ano: ano, poster: poster, sinopse: sinopse,
                       urls: principal.isEmpty ? [] : [principal], eps: eps, totalEps: eps.count)
    }

    // MARK: - Play

    func resolver(_ fonte: String) async -> [Fonte] {
        let id = String(fonte.replacingOccurrences(of: "vl-play://", with: "").split(separator: "|").first ?? "")
        if id.isEmpty { return [] }
        guard let pi = try? await chamar("GET", "/mar/v1/asset/\(id)/playinfo"),
              let info = pi["info"] as? [String: Any],
              let play = info["play"] as? [[String: Any]] else { return [] }
        var vistos = Set<String>()
        var lista: [(Fonte, Int)] = []
        for p in play {
            let url = strDe(p["url"])
            if url.isEmpty || !vistos.insert(url).inserted { continue }
            let q = strDe(p["resolution"]).lowercased()
            let nota = (q == "2160p" || q == "4k") ? 4 : q == "1080p" ? 3 : q == "720p" ? 2 : q == "480p" ? 1 : 0
            lista.append((Fonte(id: url, url: url, audio: "", qualidade: q), nota))
        }
        return lista.sorted { $0.1 > $1.1 }.map { $0.0 }
    }
}

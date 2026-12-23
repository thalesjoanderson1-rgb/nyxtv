import SwiftUI

final class VodStore: ObservableObject {
    @Published var canais: [Canal] = []
    @Published var vod: [VodItem] = []
    @Published var carregando = true

    private let base = "https://thalesjoanderson1-rgb.github.io/nyxtv"
    private var iniciado = false

    @MainActor
    func carregar() async {
        if iniciado { return }
        iniciado = true
        async let c: Void = carregarCanais()
        async let v: Void = carregarVod()
        _ = await (c, v)
        carregando = false
    }

    @MainActor
    private func carregarCanais() async {
        guard let url = URL(string: base + "/channels.json") else { return }
        guard let resp = try? await httpData(URLRequest(url: url)), resp.1.statusCode < 400 else { return }
        guard let o = try? JSONSerialization.jsonObject(with: resp.0) as? [String: Any],
              let lista = o["channels"] as? [[String: Any]] else { return }
        var out: [Canal] = []
        for c in lista {
            let urls = (c["urls"] as? [String] ?? []).filter { $0.hasPrefix("http") }
            if urls.isEmpty { continue }
            let id = strDe(c["id"]).isEmpty ? UUID().uuidString : strDe(c["id"])
            let grupo = strDe(c["group"]).isEmpty ? "Outros" : strDe(c["group"])
            out.append(Canal(id: id, nome: strDe(c["name"]), grupo: grupo, logo: strDe(c["logo"]), urls: urls))
        }
        self.canais = out
    }

    @MainActor
    private func carregarVod() async {
        async let veloTask = VeloApi.shared.carregarCatalogo()
        async let ecTask = EveryCineApi.shared.carregarCatalogo()
        let hiper = await carregarHiper()
        let velo = await veloTask
        let ec = await ecTask
        self.vod = velo + hiper + ec
    }

    @MainActor
    private func carregarHiper() async -> [VodItem] {
        let fm = FileManager.default
        guard let caches = fm.urls(for: .cachesDirectory, in: .userDomainMask).first else { return [] }
        let cache = caches.appendingPathComponent("vod-hiper.ndjson")
        if !fm.fileExists(atPath: cache.path) {
            guard let remoto = URL(string: base + "/vod-hiper.ndjson") else { return [] }
            if let baixado = try? await URLSession.shared.download(from: remoto),
               let resp = baixado.1 as? HTTPURLResponse, resp.statusCode == 200 {
                try? fm.moveItem(at: baixado.0, to: cache)
            }
        }
        guard let dados = fm.contents(atPath: cache.path),
              let texto = String(data: dados, encoding: .utf8) else { return [] }
        var out: [VodItem] = []
        for linha in texto.split(separator: "\n") {
            if linha.isEmpty { continue }
            guard let d = linha.data(using: .utf8),
                  let o = try? JSONSerialization.jsonObject(with: d) as? [String: Any] else { continue }
            let id = strDe(o["id"])
            if id.isEmpty { continue }
            let urls = (o["urls"] as? [String] ?? []).filter { !$0.isEmpty }
            var eps: [VodEp] = []
            if let arr = o["episodios"] as? [[String: Any]] {
                for e in arr {
                    let eu = (e["urls"] as? [String] ?? []).filter { !$0.isEmpty }
                    if eu.isEmpty { continue }
                    let t = intDe(e["t"])
                    let n = intDe(e["e"])
                    eps.append(VodEp(id: "\(id)#\(t)x\(n)", t: t, e: n, titulo: strDe(e["titulo"]), urls: eu))
                }
            }
            let tipo = strDe(o["tipo"]).isEmpty ? "filme" : strDe(o["tipo"])
            out.append(VodItem(id: id, fonte: "hyper", tipo: tipo, titulo: strDe(o["titulo"]), ano: intDe(o["ano"]),
                               poster: strDe(o["poster"]), sinopse: strDe(o["sinopse"]), urls: urls,
                               eps: eps, totalEps: eps.count))
        }
        return out
    }
}

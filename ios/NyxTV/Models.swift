import Foundation

struct Canal: Identifiable, Hashable {
    let id: String
    let nome: String
    let grupo: String
    let logo: String
    let urls: [String]
}

struct VodEp: Identifiable, Hashable {
    let id: String
    let t: Int
    let e: Int
    let titulo: String
    let urls: [String]
}

struct VodItem: Identifiable, Hashable {
    let id: String
    let fonte: String
    let tipo: String
    let titulo: String
    let ano: Int
    let poster: String
    let sinopse: String
    let urls: [String]
    let eps: [VodEp]
    let totalEps: Int
}

struct Fonte: Identifiable, Hashable {
    let id: String
    let url: String
    let audio: String
    let qualidade: String
}

struct Tocando: Identifiable {
    let id = UUID()
    let titulo: String
    let urls: [String]
}

func intDe(_ v: Any?) -> Int {
    (v as? NSNumber)?.intValue ?? 0
}

func doubleDe(_ v: Any?) -> Double {
    (v as? NSNumber)?.doubleValue ?? 0
}

func strDe(_ v: Any?) -> String {
    v as? String ?? ""
}

func normTitulo(_ s: String) -> String {
    let base = s.folding(options: [.diacriticInsensitive, .caseInsensitive], locale: Locale(identifier: "pt_BR"))
    let semRuido = base.replacingOccurrences(
        of: "\\b(dublado|legendado|dublada|legendada|dub|leg|hd|fhd|sd|4k|hdr|completo)\\b",
        with: " ", options: .regularExpression)
    let limpo = semRuido.replacingOccurrences(of: "[^a-z0-9]+", with: " ", options: .regularExpression)
    return limpo.trimmingCharacters(in: CharacterSet(charactersIn: " "))
}

func baseDoTitulo(_ s: String) -> String {
    var t = s.replacingOccurrences(
        of: "\\s*[-–—]?\\s*(Temp\\.?|Temporada)\\s*\\d+\\s*$", with: "",
        options: [.regularExpression, .caseInsensitive])
    t = t.replacingOccurrences(
        of: "\\s*[-–—]?\\s*\\(\\s*(Temp\\.?|Temporada)\\s*\\d+\\s*\\)\\s*$", with: "",
        options: [.regularExpression, .caseInsensitive])
    t = t.trimmingCharacters(in: CharacterSet(charactersIn: " "))
    return t.isEmpty ? s : t
}

func numeroTemporada(_ titulo: String) -> Int {
    guard let re = try? NSRegularExpression(pattern: "(?i)(?:Temp\\.?|Temporada)\\s*(\\d+)") else { return 1 }
    let ns = titulo as NSString
    if let m = re.firstMatch(in: titulo, range: NSRange(location: 0, length: ns.length)) {
        return Int(ns.substring(with: m.range(at: 1))) ?? 1
    }
    return 1
}

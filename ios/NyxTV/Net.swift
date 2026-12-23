import Foundation

enum NetError: Error {
    case http(Int)
    case dados
}

func httpData(_ req: URLRequest) async throws -> (Data, HTTPURLResponse) {
    let (d, r) = try await URLSession.shared.data(for: req)
    guard let h = r as? HTTPURLResponse else { throw NetError.dados }
    return (d, h)
}

func httpJson(_ req: URLRequest) async throws -> [String: Any] {
    let (d, h) = try await httpData(req)
    guard h.statusCode < 400 else { throw NetError.http(h.statusCode) }
    guard let o = try? JSONSerialization.jsonObject(with: d) as? [String: Any] else { throw NetError.dados }
    return o
}

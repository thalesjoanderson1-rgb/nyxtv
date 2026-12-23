import SwiftUI
import Foundation
import AVKit

struct RootView: View {
    @StateObject private var store = VodStore()

    var body: some View {
        TabView {
            CanaisView()
                .tabItem { Label("Canais", systemImage: "tv") }
            VodTabView(tipo: "filme", titulo: "Filmes")
                .tabItem { Label("Filmes", systemImage: "film") }
            VodTabView(tipo: "serie", titulo: "Séries")
                .tabItem { Label("Séries", systemImage: "play.tv") }
            VodTabView(tipo: "anime", titulo: "Animes")
                .tabItem { Label("Animes", systemImage: "sparkles.tv") }
        }
        .environmentObject(store)
        .preferredColorScheme(.dark)
        .task { await store.carregar() }
    }
}

// MARK: - Canais

struct CanaisView: View {
    @EnvironmentObject var store: VodStore
    @State private var busca = ""
    @State private var tocando: Canal?

    private var filtrados: [Canal] {
        let t = busca.trimmingCharacters(in: CharacterSet(charactersIn: " "))
        if t.isEmpty { return store.canais }
        return store.canais.filter { $0.nome.range(of: t, options: [.caseInsensitive, .diacriticInsensitive]) != nil }
    }

    private var grupos: [String] {
        var ordem: [String] = []
        for c in filtrados where !ordem.contains(c.grupo) { ordem.append(c.grupo) }
        return ordem
    }

    var body: some View {
        NavigationView {
            List {
                if store.carregando && store.canais.isEmpty {
                    HStack(spacing: 10) { ProgressView(); Text("Carregando canais…") }
                }
                ForEach(grupos, id: \.self) { g in
                    Section(header: Text(g)) {
                        ForEach(filtrados.filter { $0.grupo == g }) { c in
                            Button {
                                tocando = c
                            } label: {
                                HStack(spacing: 12) {
                                    AsyncImage(url: URL(string: c.logo)) { img in
                                        img.resizable().scaledToFit()
                                    } placeholder: {
                                        Color.white.opacity(0.08)
                                    }
                                    .frame(width: 46, height: 32)
                                    .clipped()
                                    Text(c.nome).lineLimit(1).foregroundColor(.primary)
                                }
                            }
                        }
                    }
                }
            }
            .listStyle(.plain)
            .searchable(text: $busca, prompt: "Buscar canal")
            .navigationTitle("Canais")
        }
        .navigationViewStyle(StackNavigationViewStyle())
        .fullScreenCover(item: $tocando) { c in
            PlayerTela(titulo: c.nome, urls: c.urls)
        }
    }
}

// MARK: - VOD

struct VodTabView: View {
    @EnvironmentObject var store: VodStore
    let tipo: String
    let titulo: String
    @State private var busca = ""

    private var itens: [VodItem] {
        let base = store.vod.filter { $0.tipo == tipo }
        let t = busca.trimmingCharacters(in: CharacterSet(charactersIn: " "))
        if t.isEmpty { return base }
        return base.filter { $0.titulo.range(of: t, options: [.caseInsensitive, .diacriticInsensitive]) != nil }
    }

    var body: some View {
        NavigationView {
            Group {
                if store.carregando && store.vod.isEmpty {
                    VStack(spacing: 12) {
                        ProgressView()
                        Text("Carregando catálogo…").foregroundColor(.secondary)
                    }
                } else {
                    List(itens) { item in
                        NavigationLink(destination: VodDetailView(item: item)) {
                            HStack(spacing: 12) {
                                AsyncImage(url: URL(string: item.poster)) { img in
                                    img.resizable().scaledToFill()
                                } placeholder: {
                                    Color.white.opacity(0.08)
                                }
                                .frame(width: 46, height: 68)
                                .clipped()
                                .cornerRadius(6)
                                VStack(alignment: .leading, spacing: 3) {
                                    Text(item.titulo).font(.subheadline).lineLimit(2)
                                    Text(item.ano > 0 ? String(item.ano) : (item.fonte == "velo" ? "Velo" : (item.fonte == "ec" ? "EveryCine" : "Hyper")))
                                        .font(.caption).foregroundColor(.secondary)
                                }
                            }
                        }
                    }
                    .listStyle(.plain)
                }
            }
            .searchable(text: $busca, prompt: "Buscar")
            .navigationTitle(titulo)
        }
        .navigationViewStyle(StackNavigationViewStyle())
    }
}

struct VodDetailView: View {
    let item: VodItem
    @State private var cheio: VodItem?
    @State private var tocando: Tocando?
    @State private var resolvendo = false
    @State private var erro = ""

    private var atual: VodItem { cheio ?? item }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                HStack(alignment: .top, spacing: 14) {
                    AsyncImage(url: URL(string: atual.poster)) { img in
                        img.resizable().scaledToFill()
                    } placeholder: {
                        Color.white.opacity(0.08)
                    }
                    .frame(width: 104, height: 156)
                    .clipped()
                    .cornerRadius(8)
                    VStack(alignment: .leading, spacing: 6) {
                        Text(atual.titulo).font(.headline)
                        if atual.ano > 0 {
                            Text(String(atual.ano)).font(.caption).foregroundColor(.secondary)
                        }
                        Text(atual.tipo == "filme" ? "Filme" : (atual.tipo == "anime" ? "Anime" : "Série"))
                            .font(.caption).foregroundColor(.secondary)
                        if resolvendo {
                            HStack(spacing: 6) { ProgressView(); Text("Buscando o vídeo…").font(.caption) }
                        }
                        if !erro.isEmpty {
                            Text(erro).font(.caption).foregroundColor(.orange)
                        }
                    }
                    Spacer(minLength: 0)
                }
                if !atual.sinopse.isEmpty {
                    Text(atual.sinopse).font(.footnote).foregroundColor(.secondary)
                }
                if atual.eps.isEmpty {
                    if !atual.urls.isEmpty {
                        Button {
                            abrir(ep: nil)
                        } label: {
                            Label("Assistir", systemImage: "play.fill")
                                .frame(maxWidth: .infinity)
                                .padding(.vertical, 6)
                        }
                        .buttonStyle(.borderedProminent)
                        .disabled(resolvendo)
                    } else if !resolvendo {
                        Text("Sem fonte para este título.").font(.caption).foregroundColor(.secondary)
                    }
                } else {
                    VStack(spacing: 0) {
                        ForEach(atual.eps) { ep in
                            Button {
                                abrir(ep: ep)
                            } label: {
                                HStack {
                                    Text(String(format: "T%dE%d", ep.t, ep.e))
                                        .font(.caption).foregroundColor(.secondary)
                                        .frame(width: 54, alignment: .leading)
                                    Text(ep.titulo.isEmpty ? "Episódio \(ep.e)" : ep.titulo)
                                        .font(.subheadline).lineLimit(1).foregroundColor(.primary)
                                    Spacer()
                                    Image(systemName: "play.circle")
                                }
                                .padding(.vertical, 10)
                            }
                            Divider()
                        }
                    }
                    .disabled(resolvendo)
                }
            }
            .padding()
        }
        .navigationTitle(atual.titulo)
        .navigationBarTitleDisplayMode(.inline)
        .task { await carregar() }
        .fullScreenCover(item: $tocando) { t in
            PlayerTela(titulo: t.titulo, urls: t.urls)
        }
    }

    private func carregar() async {
        if cheio != nil || item.fonte == "hyper" { return }
        let pronto: VodItem
        switch item.fonte {
        case "velo": pronto = await VeloApi.shared.preparar(item)
        case "ec": pronto = await EveryCineApi.shared.preparar(item)
        default: pronto = item
        }
        cheio = pronto
    }

    private func abrir(ep: VodEp?) {
        let base = atual
        let bruto = ep?.urls.first ?? base.urls.first ?? ""
        if bruto.isEmpty { erro = "Sem fonte"; return }
        resolvendo = true
        erro = ""
        Task { @MainActor in
            var fontes: [Fonte] = []
            if bruto.hasPrefix("vl-play://") {
                fontes = await VeloApi.shared.resolver(bruto)
            } else if bruto.hasPrefix("ec-play://") {
                fontes = await EveryCineApi.shared.resolver(bruto)
            } else if bruto.hasPrefix("hyper://") {
                fontes = await HyperApi.shared.fontes(bruto, false)
            } else {
                fontes = [Fonte(id: bruto, url: bruto, audio: "", qualidade: "")]
            }
            resolvendo = false
            if fontes.isEmpty {
                erro = "Sem link agora — tente de novo."
            } else {
                tocando = Tocando(titulo: base.titulo, urls: fontes.map { $0.url })
            }
        }
    }
}

// MARK: - Player

struct PlayerTela: View {
    let titulo: String
    let urls: [String]
    @Environment(\.dismiss) private var dismiss
    @State private var indice = 0

    var body: some View {
        ZStack(alignment: .topTrailing) {
            Color.black.ignoresSafeArea()
            if indice < urls.count, let u = URL(string: urls[indice]) {
                PlayerRepresentable(url: u, aoFalhar: { avancar() })
                    .ignoresSafeArea()
            } else {
                Text("Não foi possível abrir o vídeo").foregroundColor(.white)
            }
            Button {
                dismiss()
            } label: {
                Image(systemName: "xmark.circle.fill")
                    .font(.title)
                    .foregroundColor(.white)
                    .padding()
            }
        }
        .statusBar(hidden: true)
    }

    private func avancar() {
        if indice + 1 < urls.count { indice += 1 }
    }
}

struct PlayerRepresentable: UIViewControllerRepresentable {
    let url: URL
    let aoFalhar: () -> Void

    func makeCoordinator() -> Coord {
        Coord(url: url, aoFalhar: aoFalhar)
    }

    func makeUIViewController(context: Context) -> AVPlayerViewController {
        let vc = AVPlayerViewController()
        let p = AVPlayer(url: url)
        vc.player = p
        p.play()
        context.coordinator.iniciar(item: p.currentItem)
        return vc
    }

    func updateUIViewController(_ vc: AVPlayerViewController, context: Context) {
        context.coordinator.aoFalhar = aoFalhar
        if context.coordinator.url != url {
            context.coordinator.url = url
            let p = AVPlayer(url: url)
            vc.player = p
            p.play()
            context.coordinator.iniciar(item: p.currentItem)
        }
    }

    final class Coord {
        var url: URL
        var aoFalhar: () -> Void
        private var obs: [NSKeyValueObservation] = []

        init(url: URL, aoFalhar: @escaping () -> Void) {
            self.url = url
            self.aoFalhar = aoFalhar
        }

        func iniciar(item: AVPlayerItem?) {
            obs.removeAll()
            guard let item = item else { return }
            obs.append(item.observe(\.status, options: [.new]) { [weak self] it, _ in
                if it.status == .failed {
                    DispatchQueue.main.async { self?.aoFalhar() }
                }
            })
        }
    }
}

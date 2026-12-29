# NyxTV — Documentação completa

Atualizado em: **29/12/2026**
Versão publicada: **Android 1.0.392** (oficial + teste) · **Windows 1.0.391** · **Watch 1.0.6-watch**
Build no emulador: **1.0.392-test** (testada no Nox)
Este arquivo fica na **raiz do projeto**, junto dos outros `.md`.

---

## Índice

```
 1. O que é o app
 2. Links e endereços
 3. Versões, build e publicação
 4. Arquitetura de código (arquivo por arquivo)
 5. Canais ao vivo — 679 canais
 6. Player ao vivo — troca de fonte, selo, loop, nota e qualidade
 7. Navegação com controle (home, barra, tela do título)
 8. Catálogo VOD — fontes, números e carregamento
 9. Tomate — fonte extra e itens novos
10. animesonlinecc e animesdigital
11. Every Cine — engenharia reversa (bloqueado)
12. Licença offline, AppGuard e ativação
13. Monetização — anúncios e tier pago
14. Estratégia de venda
15. Atualização automática
16. Play Protect e instalação
17. Ferramentas (tools/)
18. Emulador e testes (com evidências)
19. Pendências e bloqueios
20. Comandos rápidos
21. Histórico de versões
25. Atualizações 1.0.381–1.0.392 (VOD, canais, logos, vistoria anti-travamento)
```

---

## 1. O que é o app

App de **IPTV ao vivo + VOD** para celular, tablet e TV box Android.

```
Ao vivo .... 679 canais, vários grupos, cada canal com 1..N fontes
VOD ........ 41.421 títulos: filmes, séries, animes (dublado e legendado)
Interface .. nativa (Kotlin), feita para controle remoto
Dados ...... catálogo inteiro embutido no APK (abre offline; só o vídeo vem da rede)
```

Camadas:

```
HTML/JS (WebView) ... telas antigas, ajustes, ponte window.NyxNative
Kotlin .............. home nativa, player ao vivo, catálogo VOD, player VOD,
                      licença, atualização, busca, anúncios
ExoPlayer 2.18 ...... decodificação (HLS e progressivo), escolha de faixa
```

Por que nativo em vez de tudo WebView:

```
1. TV box tem pouco CPU: card nativo de canal é muito mais leve que <div>
2. foco do controle no WebView é imprevisível (era o problema antigo)
3. player nativo deixa trocar de fonte sem recarregar a tela
```

---

## 2. Links e endereços

```
Site / atualização
  https://thalesjoanderson1-rgb.github.io/nyxtv/

Manifesto de versão (é o primeiro que o app lê)
  https://thalesjoanderson1-rgb.github.io/nyxtv/version.json
  espelho 1: cdn.jsdelivr.net/gh/thalesjoanderson1-rgb/nyxtv@main/version.json
  espelho 2: raw.githubusercontent.com/thalesjoanderson1-rgb/nyxtv/main/version.json

APK oficial   com.nyxtv.app        (licença + anúncios)
  https://thalesjoanderson1-rgb.github.io/nyxtv/NyxTV.apk

APK de teste  com.nyxtv.app.test   (sem licença, sem anúncios)
  https://thalesjoanderson1-rgb.github.io/nyxtv/NyxTV-teste.apk

Jogos do dia (não é grupo: vira FONTE EXTRA de canal)
  https://thalesjoanderson1-rgb.github.io/nyxtv/jogos.json

Canal de vendas dentro do app
  @nyxtvapp

Repositório
  https://github.com/thalesjoanderson1-rgb/nyxtv
```

Cópias locais para instalar rápido:
`C:\Users\Thales\Desktop\NyxTV.apk` e `NyxTV-teste.apk`.

---

## 3. Versões, build e publicação

```
versão ....... android/app/build.gradle.kts  (versionCode / versionName)
flavors
  sale ....... com.nyxtv.app        licença + anúncios   → assembleSaleRelease
  demo ....... com.nyxtv.app.test   sem licença/ads      → assembleDemoRelease
TEST_BUILD ... BuildConfig.TEST_BUILD libera tudo no flavor demo
```

Build (PowerShell):

```powershell
$env:JAVA_HOME="D:/Tools\jdk-21.0.13+9"
$env:ANDROID_HOME="D:/Tools\Android\Sdk"
cd android
.\gradlew.bat assembleDemoRelease          # teste
.\gradlew.bat assembleSaleRelease          # oficial (um de cada vez!)
```

Compilar só o Kotlin (verificação rápida, ~5s):

```powershell
.\gradlew.bat compileDemoReleaseKotlin
```

Publicar:

```powershell
node tools/bump-version.mjs                # sobe versionCode/versionName
Copy-Item android/app/build/outputs/apk/sale/release/app-sale-release.apk NyxTV.apk -Force
Copy-Item android/app/build/outputs/apk/demo/release/app-demo-release.apk NyxTV-teste.apk -Force
Copy-Item NyxTV.apk,C:\Users\Thales\Desktop\ -Force
Copy-Item NyxTV-teste.apk,C:\Users\Thales\Desktop\ -Force
node tools/publish-update.mjs --notes "texto da versão"
$env:GH_TOKEN="<token>"
node tools/github-upload.mjs
```

**Regras de ouro (todas já custaram tempo uma vez):**

```
1. um build de cada vez — dois simultâneos quebram um deles
2. teste primeiro; oficial só com ordem explícita (ou hotfix de erro no oficial)
3. nunca publicar version.json apontando para APK que não subiu
4. assinatura fixa: android/nyxtv-release.jks + keystore.properties (CN=NyxTV)
   sem ela o cliente perde a licença ao atualizar
5. hotfix no oficial é espelhado no teste depois
```

---

## 4. Arquitetura de código

`android/app/src/main/java/com/nyxtv/app/`

| Arquivo | Tamanho | Papel |
|---|---|---|
| `MainActivity.kt` | 55 KB | ciclo do app, ponte JS, abre VOD/detalhe/player, zaps por número, busca, anúncios, licença |
| `NativeHome.kt` | 103 KB | home nativa: canais, fileiras, barra superior, foco, hero |
| `NativePlayer.kt` | 30 KB | player AO VIVO: fila de fontes, vigias, selo, etiqueta, notas |
| `VodCatalog.kt` | 21 KB | catálogo VOD: carga, merge de fontes, episódios preguiçosos, progresso |
| `DetailScreen.kt` | 18 KB | tela do título (Assistir/Dublado/Legendado/temporadas/episódios) |
| `VodPlayer.kt` | 17 KB | player VOD (barra 5C2, ícones vetoriais, some em 5 s) |
| `License.kt` | 11 KB | licença offline (HMAC, aparelho, dias) |
| `LocalApi.kt` | 11 KB | endpoints locais usados pelo HTML |
| `CatalogScreen.kt` | 12 KB | grade do catálogo (abas, gêneros, continuar assistindo) |
| `UpdateBanner.kt` | 9 KB | caixa de atualização |
| `LicenseScreen.kt` | 8 KB | tela de ativação |
| `SearchScreen.kt` | 8 KB | busca |
| `GridScreen.kt` | 6 KB | grade auxiliar |
| `UnityAdsProvider.kt` | 7 KB | anúncios (Unity Ads) |
| `LocalProxy.kt` | 6 KB | proxy local: resolve 403/redirect e cabeçalhos |
| `NyxBridge.kt` | 6 KB | ponte JS |
| `HyperResolver.kt` | 5 KB | resolvedor `hyper://` |
| `UpdateInstaller.kt` | 4 KB | instala o APK baixado |
| `DeviceProfile.kt` | 3 KB | código do aparelho (licença) |
| `Imagens.kt` | 3 KB | Glide |
| `FontesNota.kt` | 3 KB | nota/aprendizado das fontes ao vivo |
| `TomateResolver.kt` | 3 KB | `tomate://` → m3u8 assinado |
| `AppGuard.kt` | 2 KB | integridade do app |
| `Ads.kt` | 2 KB | interface de anúncios + `PremiumStore` |

### Trechos que explicam o comportamento

**Troca de fonte com loop e selo** (`NativePlayer.kt`):

```kotlin
private fun avancarFonte(onState: (String) -> Unit): Boolean {
    // uma volta inteira sem imagem = todas mortas: fecha o canal
    if (sourceQueue.isEmpty() || tentativasSemImagem + 1 >= sourceQueue.size) return false

    FontesNota.perdeu(canalAtual, sourceQueue.getOrNull(sourceIndex))  // -1 na que saiu

    trocandoAgora = renderedFrame      // é troca "em reprodução"?
    if (renderedFrame) capturarQuadro() // congela o último quadro

    // chegou na última? volta pra primeira (loop 8/8 → 1/8)
    sourceIndex = if (sourceIndex + 1 < sourceQueue.size) sourceIndex + 1 else 0
    tentativasSemImagem += 1
    ...
}
```

**Selo em vez de tela cheia** (`NativePlayer.kt`):

```kotlin
val emTroca = trocandoAgora
trocandoAgora = false
qualidade = ""                       // a etiqueta perde a qualidade antiga
atualizarTagFonte()
pararTudo(limparQuadro = !emTroca)    // NA TROCA, não apaga o quadro congelado

if (emTroca) {
    loadingOverlay?.visibility = View.GONE
    mostrarSeloTroca()                // "⟳ trocando fonte" ao lado do FONTE x/y
} else {
    loadingLabel?.text = "Conectando…" // abertura continua exatamente como era
    loadingOverlay?.visibility = View.VISIBLE
}
```

**Nota das fontes** (`FontesNota.kt`):

```kotlin
private const val BASE = 100
// +1 aos 60 s tocando · +1 aos 240 s tocando (máx 2 por sessão de canal)
// -1 cada vez que a fonte é trocada por falha

fun ordenar(canal: String?, urls: List<String>): List<String> =
    urls.withIndex()
        .sortedWith(
            compareByDescending<IndexedValue<String>> { nota(canal, it.value) }
                .thenBy { it.index },       // empate mantém a ordem original
        )
        .map { it.value }
```

**Barra superior independente** (`NativeHome.kt`):

```kotlin
// foco na barra: troca a aba, mas NUNCA puxa o foco pro conteúdo
if (hasFocus) { focoNoMenu = true; ativarNav(chave, vod) }

// todo auto-foco é guardado
if (!focoNoMenu) firstCard?.requestFocus()
if (!focoNoMenu) focarPrimeiroDaGrade()
rails.postDelayed({ if (!focoNoMenu) irParaPrimeiroCard() }, 300)
```

---

## 5. Canais ao vivo — 679 canais

```
Esportes ......... 90   (1..90)     inclui Canal 3 e VIVO 9
TV Aberta ....... 150   (91..240)
Filmes 24h ....... 60   (241..300)
Séries 24h ....... 55   (301..355)
Notícias ......... 22   (356..377)
Documentários .... 37   (378..414)
Infantil ......... 56   (415..470)
Variedades ...... 209   (471..679)
```

Regras que o app segue:

```
número ......... posição na ordem da home (mudou de grupo, muda o número)
fonte nova ..... vira fonte EXTRA do canal (nunca canal duplicado)
"Jogos" ........ o grupo não existe mais; os links viraram fonte de canal
```

Arquivos: `data/channels.json` e `android/app/src/main/assets/data/channels.json` (idênticos, um é fonte o outro é o que vai no APK).

---

## 6. Player ao vivo — troca, selo, loop, nota e qualidade

**Etiqueta no canto:** `FONTE 2/8 · 1080p`

```
de onde vem o 1080p ... player.videoSize.height do próprio stream
quando aparece ........ no primeiro frame (antes disso não dá pra saber)
ao trocar de fonte .... zera e mostra a qualidade da nova
fonte sem resolução ... mostra só "FONTE 2/8"
canal de 1 fonte ...... etiqueta escondida (não faz sentido)
```

**Selo de troca** (`⟳ trocando fonte`):

```
aparece ....... só quando a troca acontece COM o vídeo rodando
posição ....... ao lado esquerdo do FONTE x/y, com folga (nunca por cima)
desenho ....... pílula escura + bolinha girando + texto
some .......... no primeiro frame da fonte nova
teto .......... 7 s (mesmo que a fonte demore, o selo não fica preso)
foco .......... não recebe foco, não é clicável, não reaparece sozinho
quadro ........ o último quadro fica congelado atrás (TextureView.bitmap)
                para a tela não piscar preta enquanto a nova fonte prepara
```

**Quando troca** (tudo só vale depois do primeiro quadro):

```
rodinha/buffer por 2 s ................... troca
imagem congelada 2 s (posição não anda) .. troca
2 engasgos em 20 s ....................... troca
3 s somados travado em 30 s .............. troca
app em segundo plano ..................... NÃO troca
vídeo pausado ............................ NÃO troca
abertura lenta (14 s sem frame) .......... tenta a próxima
erro nativo .............................. tenta a próxima
```

**Loop:** chegou na última fonte, volta pra primeira (`8/8 → 1/8 → 2/8 …`) com a mesma troca e o mesmo selo.

**Sem fonte viva:** deu uma volta inteira sem nenhuma imagem → `semFonteViva()` → fecha o canal e volta pra tela inicial (não fica tentando eternamente).

**Nota das fontes (aprendizado):**

```
base ............ 100 por fonte, por canal (chave = canal + url)
+1 .............. 60 s tocando sem ser trocada
+1 .............. 240 s tocando sem ser trocada (240 é o total, não 60+240)
máximo .......... 2 pontos por sessão de canal
-1 .............. cada troca por falha
ordem ........... nota maior primeiro; empate mantém a ordem original
sessão .......... mudou de canal e voltou → contagem zera e pode pontuar de novo
volta a subir .... a penalizada sobe quando as da frente caem abaixo dela
aplicação ....... ao abrir o canal (nunca no meio da reprodução)
contador ........ só corre com READY + play + app na frente
persistência .... SharedPreferences "nyx_fontes_nota" (sobrevive a atualização)
```

Exemplo medido no emulador (SPORTV, 8 fontes):

```
60 s  → 101   240 s → 102 (teto)
fonte trocada  → -1 (log NYXNOTA)
reabrir canal  → abre na fonte de 102, mesmo depois de fechar o app
```

---

## 7. Navegação com controle

**Barra superior — independente do conteúdo:**

```
direita/esquerda .... percorre a barra e NÃO pula pro conteúdo
                      (busca · Início · Filmes · Séries · Animes · atualizar · config)
ao passar por aba ... o conteúdo troca junto, sem ENTER
baixo ............... é a única tecla que entra no conteúdo
cima ................ volta pro item da aba atual (não pra busca)
moldura ............. mesma forma em todos (raio 9, traço 2)
item ativo sem foco . barrinha verde embaixo (modelo B)
```

**Home (canais):**

```
direita/esquerda .... percorre a fileira; rola quando o card ainda não montou
fim da fileira ...... volta pro 1º card da MESMA fileira
1º card + esquerda .. vai pro ÚLTIMO da mesma fileira
cima ................ volta pro item ativo do menu
```

**Tela do título (corrigida no 318):**

```
scroll não recebe foco ......... era ele que engolia a seta (anel "sumia")
Dublado/Legendado .............. a tela refaz e o foco VOLTA no mesmo botão
temporadas ..................... refaz a lista e o foco volta na temporada
cima na barra .................. trava (não escapa pro fundo)
baixo no último episódio ....... trava
fundo .......................... home/grade escondidas enquanto o detalhe está aberto
BACK ........................... fecha o detalhe e devolve o foco no card aberto
```

**Grade de animes:** 6 por linha; na última coluna volta pro 1º da linha.

Implementação: `envolverFileira`, `moverNaFileira`, `focarComRetentativa`, `irParaPosicao`,
`focoNoMenu`, `fundoNav`, `focar(marca)`.

---

## 8. Catálogo VOD — fontes, números e carregamento

Total no app: **41.421 itens**

```
M3U (ramys/iptv-brasil-2026 · Filmes-Series.m3u8 · 84 MB · 316.354 links)
  filmes ................. 30.007
  séries .................  7.893   (258.422 episódios)
  animes .................    226
  fontes extras ..........  8.861   (links repetidos do mesmo título → fonte)
  arquivo ................ data/vod-m3u.ndjson (46 MB)

animesonlinecc (aocc)
  animes .................  2.009   (1.876 legendado · 125 dublado · 8 sem etiqueta)
  episódios .............. 39.684
  arquivo ................ data/aocc-vod.ndjson (5,8 MB)

animesdigital
  animes dublados ........    365   (5.753 episódios)
  arquivo ................ data/animesdigital-vod.ndjson (0,7 MB)

Tomate
  animes .................  1.016   (28.357 episódios)
  95 casados ............. viraram FONTE EXTRA de títulos existentes
  921 novos .............. entraram como item próprio
  arquivo ................ data/tomate.ndjson (2,5 MB)
```

**Carregamento (desde o 316):** o catálogo carrega **junto com o app**, em segundo plano — como os canais, sem segurar a home.

```
abriu o app ....... home aparece normal (canais prontos)
segundo plano ..... lê 46 MB + aocc + animesdigital + Tomate (~10–18 s no Nox)
entrou antes ...... "Carregando catálogo..." e a grade se monta sozinha
entrou depois ..... abre instantâneo
publicação ........ lê numa lista separada e publica de uma vez
                     (nunca mostra tela pela metade)
```

Por que assim: antes o primeiro toque em Filmes travava a tela por segundos. Lendo fora da thread principal e publicando de uma vez, o usuário nunca vê o app congelado.

**Episódios preguiçosos:** o item guarda só `totalEps`; a lista sai do arquivo quando abre a série (`comEpisodios`). No Tomate, os episódios casados entram nessa hora (`tomatePendente`), sem reler o arquivo grande.

**Regra de ouro do catálogo:** título repetido de fontes diferentes vira **fonte extra**; nunca item duplicado.

---

## 9. Tomate — fonte extra e itens novos

Estado: **API no ar** (29/11) e o token salvo continua válido.

```
raiz ............... 200  {"status":true,"message":"alive!"}
/v2/anime/1044 ..... 200  Black Clover
token .............. tom-token.txt (JWT 185 chars) — também embutido no código
```

O que o app faz:

```
asset ......... data/tomate.ndjson (1.016 animes · 28.357 eps · 2,5 MB)
merge ......... por título normalizado (sem acento, sem dublado/legendado/hd)
  mesma temporada+episódio → URL do Tomate entra como FONTE EXTRA
  episódio que não existe  → entra novo
  título que não existe    → entra como item próprio (no começo da aba)
play .......... `tomate://<ep_id>` → TomateResolver pede o m3u8 assinado
                (o link expira em segundos: nunca é guardado)
qualidades .... fhd → shd → mhd (fallback)
```

Código do merge (`VodCatalog.kt`):

```kotlin
private fun fundirEpisodios(atuais: List<VodEpisodio>, extras: List<VodEpisodio>): List<VodEpisodio> {
    val saida = atuais.toMutableList()
    for (extra in extras) {
        val i = saida.indexOfFirst { it.temporada == extra.temporada && it.numero == extra.numero }
        if (i >= 0) {                                 // mesma posição → fonte extra
            val ep = saida[i]
            saida[i] = ep.copy(urls = (ep.fontes + extra.fontes).distinct())
        } else saida.add(extra)                       // episódio novo
    }
    return saida.sortedWith(compareBy({ it.temporada }, { it.numero }))
}
```

Pendência: só **95** casaram por título (os nomes do Tomate diferem de aocc/animesdigital). Melhorar a normalização (tirar "T1/E1", numerais romanos, sufixos de temporada) aumenta o casamento sem tocar no resto.

Arquivos: `data/tomate-*.ndjson` (colheita), `tools/tomate-virar-asset.mjs` (gera o asset),
`tools/tom-status.mjs` / `tom-status2.mjs` (checam se a API está de pé).

---

## 10. animesonlinecc e animesdigital

**animesonlinecc**

```
lista .......... /animes/ + gêneros /genero/dublado/ e /genero/legendado/
episódio ....... página do anime lista `/video/a/...`
player ......... iframe blogger.com/video.g?token=… → o app resolve `aocc://`
tools .......... aocc-colher.mjs · aocc-generos-colher.mjs
```

**animesdigital** (só dublado)

```
lista .......... POST /func/listanime (token `data-secury`, 30 por página)
anime .......... /anime/a/<slug>   (HTML puro)
episódio ....... /video/a/<id>     (id alfanumérico)
tools .......... animesdigital-colher.mjs · animesdigital-lista.mjs
```

Os dois entram com `id` próprio (`aocc-…`, `adub-…`) e o player escolhe o resolvedor pelo prefixo da URL.

---

## 11. Every Cine — engenharia reversa (bloqueado)

```
APK ............ com.android.everycine.mob 1.0.3 (Jiagu)
DEX ............ empacotados; despejados da memória (~24 mil classes) ec/ecreal/dump/
heap ........... /proc/pid/mem (sem frida; libjgcaem mata o frida)
```

Protocolo descoberto:

```
handshake ..... POST /api/handshake { appId, clientPub, timestamp, sign }
                sign = HMAC-SHA256(segredo, appId \n ts)
segredo ....... d17a68b81b07ab6fa7978b7a8bce16e882fc456d8e0d951492ee38807f2e20fa
x-sign ........ HMAC(segredo, appId \n sessionId \n ts \n nonce \n sha256hex(corpo))
corpo ......... base64(iv12 + AES-256-GCM + tag16)
play .......... resposta cifrada {"data":{"url":"https://cdn.xhuui.com/…mp4"}} (~6 h)
```

Falta a **derivação por requisição** (HKDF) que vive no `libjgcaem.so`. O REA/Ghidra não abre ELF ARM32 nesse ambiente; precisa Ghidra headless.

---

## 12. Licença offline, AppGuard e ativação

```
formato ....... NYX-XXXXX-XXXXX-XXXXX-XXXXX-XXXX  (v5, 24 chars)
v5 ............ [versão][dias][telas][3 bytes aparelho][3 bytes serial][HMAC 5]
                o serial aleatório garante chave diferente em cada venda
v4 ............ 2 bytes do aparelho (formato antigo, ainda aceito)
v2 ............ chave solta (sem aparelho) — aceita, mas não é emitida
segredo ....... license/hmac.secret (embutido no app em 3 partes com XOR)
telas ......... 1 ou 4 (no v5, a chave é sempre 1 tela; o "4" vive no pedido)
validade ...... vitalícia (exp 0xFFFF) ou N dias
```

```powershell
node tools/license-keygen.mjs emit --device 1WW26 --days 0 --screens 1
node tools/license-keygen.mjs verify NYX-...
```

Fluxo no app:

```
1. onCreate → licencaValida() = TEST_BUILD || (AppGuard.intact && License.valid)
2. sem licença → LicenseScreen (mostra o CÓDIGO do aparelho, ex.: 1WW26)
3. ativou → License.activate salva no aparelho
4. a cada 10 min → verificarLicencaPeriodica() (AppGuard + License)
5. relógio atrasado mais de 24h → licença com prazo é recusada
```

Teste real (oficial 1.0.318 no emulador): código `1WW26` → chave v5 emitida →
digitada → app abriu direto na home (licença aceita).

Tela de ativação (319, modelo 1 do pacote de design):

```
cartão centrado de 456dp (cai pra largura da tela em celular estreito)
Nyx + TV, "ATIVAÇÃO", "Cole a chave que você recebeu"
campo mono, agrupando NYX-XXXXX-XXXXX-XXXXX-XXXXX enquanto digita
botão 48dp · link @nyxtvapp · divisor
caixa "CÓDIGO DESTE APARELHO" com o código em mono 24
"Envie este código no ato da compra" + versão
```

---

## 13. Monetização — anúncios e tier pago

**Estado real (não é teoria):**

```
rede ......... Unity Ads 4.22.0  (build.gradle.kts)
GAME_ID ...... 800450304
placements ... BP_Banner_Android · BP_Interstitial_Android · BP_Rewarded_Android
provider ..... UnityAdsProvider  (Ads.provider = UnityAdsProvider(this) no onCreate)
fallback ..... NoOpAds (nada aparece se não houver rede de anúncio)
```

**Política de frequência (implementada em MainActivity):**

```
intersticial .... a cada 3 aberturas de canal (INTERSTITIAL_EVERY = 3)
cooldown ........ 2 minutos entre intersticiais (INTERSTITIAL_COOLDOWN_MS)
premium ativo ... nada é exibido (premium.isActive())
sem rede ........ Ads.isLive == false → nada é exibido
banner .......... escondido enquanto o player está aberto
```

**Tier pago local (`PremiumStore` em `Ads.kt`):**

```
chaves ....... "lifetime" (boolean) e "expires_at" (millis)
isActive() ... lifetime true, ou expires_at no futuro
grantDays(n) . soma n dias ao que já existe
setLifetime() marca vitalício
```

**Portões de código (o que é pago e o que é grátis):**

```
demo (com.nyxtv.app.test) .. TEST_BUILD = licença liberada, sem anúncio
sale (com.nyxtv.app) ....... exige licença válida; anúncio só se não for premium
premium .................... libera sem intersticial/banner
```

**Caminho para cobrança automática (o que falta):**

```
1. server.js/Api de licença ... /api/license/check · /api/license/buy
2. gateway PIX (Asaas, Mercado Pago) cria a cobrança
3. webhook confirma o pagamento → bot gera o código NYX e envia ao cliente
4. alternativa Play Store ..... Play Billing + verificação de recibo
```

Hoje a ativação é **manual pelo bot** (não existe servidor): isso é simples, não cai e não tem custo mensal. O preço disso é atendimento humano em cada venda.

---

## 14. Estratégia de venda

**Modelo:** venda direta ao cliente final. O produto é o **app + licença**, não um painel/servidor.

### 14.1 Produto

```
APK oficial ..... 679 canais + 41.421 títulos embutidos
                  funciona com qualquer internet; nada de login/painel
APK de teste .... demonstração sem licença e sem anúncio (para vender)
```

### 14.2 Funil

```
1. demonstração ... manda o APK de teste (ou instala no aparelho do cliente)
2. plano .......... 1 tela (celular/TV) ou 4 telas (casa toda)
3. pagamento ...... PIX / link
4. ativação ....... bot gera o código NYX-… preso ao aparelho
5. entrega ........ APK oficial + código + instruções
6. pós-venda ...... atualizações automáticas mantêm a mesma licença
```

### 14.3 Planos (pedido com saldo de telas)

```
modelo ......... o cliente compra um PEDIDO com N telas
                 cada tela gera UMA chave presa a UM aparelho (padrão 1 tela)
                 o cliente ativa quando quiser: hoje a TV, amanhã o celular
                 chave vazada libera 1 aparelho, nunca o pedido inteiro

planos (valores a definir)
1 tela  · 30 dias ....... teste pago / curto prazo    preço: [definir]
1 tela  · vitalícia ..... plano principal             preço: [definir]
4 telas · vitalícia ..... família                     preço: [definir]
revenda (lote) .......... códigos em quantidade       preço: [definir]

validade ....... ancorada na COMPRA: comprou 30 dias, ativou a 4ª tela no dia 20,
                 vence no dia 30 do mesmo jeito
```

Comandos do bot (`tools/licencas/bot_licenca.py`, registro em `pedidos.json`):

```
cliente
  /ativar CODIGO ... gasta 1 tela do pedido e devolve a chave daquele aparelho
  /saldo ............ pedido, telas usadas/restantes, validade
  /ajuda ............ instruções

admin
  /pedido TG TELAS DIAS [nome]   cria pedido (DIAS 0 = vitalícia)
  /pedidos                       lista pedidos e saldo
  /cliente #ID                   detalhe do pedido
  /add #ID TELAS [DIAS]          aumenta o saldo
  /trocar #ID ANTIGO NOVO        troca de aparelho (devolve e gasta a mesma tela)
  /cancelar #ID                  não gera mais chave
  /ligar #ID TG                  liga o pedido a um cliente que entrou depois
  /verificar CHAVE               confere a assinatura
  /revogar CHAVE                 marca no registro local
```

Travas implementadas:

```
1. /ativar só funciona para quem tem pedido aberto naquele Telegram
2. mesmo aparelho não gasta duas telas (devolve a mesma chave)
3. validade ancorada na compra, não na ativação
4. chave de 1 tela: vazou, libera um aparelho só
5. pedidos.json grava tudo (ids, datas, aparelhos, chaves, trocas)
```

Limite honesto: a licença é offline. `/revogar` só marca no registro — o app do
cliente continua funcionando até uma atualização que traga a lista de revogadas.

### 14.4 Por que o cliente não cancela / não compartilha

```
licença offline .... não depende de servidor nosso → não "cai"
presa ao aparelho .. código de outro aparelho não ativa (v4)
assinatura fixa .... atualizar não perde a licença
sem mensalidade .... argumento forte de venda (paga uma vez)
anúncio ........... quem não paga vê intersticial a cada 3 canais
```

### 14.5 Argumentos de venda (o que o app entrega de verdade)

```
1. 679 canais ao vivo, com troca automática de fonte (quase não trava)
2. catálogo com 41.421 títulos, dublado e legendado
3. 3.521 animes (só o Tomate tem 28 mil episódios)
4. abre rápido: catálogo carrega junto com o app
5. feito para controle remoto (TV box), não é app de celular adaptado
6. atualização automática dentro do app
7. paga uma vez, sem mensalidade
```

### 14.6 Canais de venda

```
@nyxtvapp .......... canal dentro do app (avisos, contato, novidades)
WhatsApp/Telegram .. atendimento e envio do APK
indicação .......... cliente de 4 telas cobre a casa; sobra motivo para indicar
```

### 14.7 Custos e riscos (e a defesa de cada um)

```
hospedagem ....... GitHub Pages: zero
canal cair ....... loop + nota das fontes + várias fontes por canal
fonte VOD morrer . várias fontes por título; Tomate e aocc como reserva
Play Protect ..... aviso na 1ª instalação é inevitável fora da loja
                  (atualização não avisa: mesma assinatura)
processo ......... APK direto (site/WhatsApp/Telegram) não passa por revisão
                  de loja — é onde a revenda funciona melhor
```

### 14.8 O que NÃO prometer

```
não é Netflix: o catálogo vem de fontes públicas e pode mudar
não garante 4K em todo canal (o app mostra a qualidade real no canto)
não é "painel" nem "servidor" — é o app + licença
```

### 14.9 Se for para a Play Store (proteção contra ban)

```
evitar na ficha: IPTV, canais grátis, M3U, lista, esporte ao vivo
evitar screenshots com logo de canal de terceiros
```

---

## 15. Atualização automática

```
3 espelhos: github.io → jsdelivr → raw.githubusercontent
o app compara versionCode e oferece instalar
mesma assinatura = atualiza sem Play Protect
```

Se aparecer "não consegui consultar o servidor":

```powershell
adb shell settings get global http_proxy    # tem que ser :0
adb shell settings put global http_proxy :0
```

---

## 16. Play Protect e instalação

```
1ª instalação ..... aviso "App scan recommended" (inevitável fora da Play Store)
atualizações ...... sem aviso (mesma assinatura)
instalação limpa .. desinstalar apaga as notas das fontes e o progresso do VOD
```

---

## 17. Ferramentas (`tools/`)

```
Catálogo / fontes
  m3u-virar-catalogo.mjs ......... M3U → NDJSON do app (dedupe em fontes)
  aocc-colher.mjs ................ animesonlinecc (lista + episódios)
  aocc-generos-colher.mjs ........ marca Dublado/Legendado
  animesdigital-colher.mjs ....... dublados (lista + episódios)
  tomate-virar-asset.mjs ......... colheita Tomate → data/tomate.ndjson
  tom-status.mjs ................. API do Tomate está no ar?
  tom-status2.mjs ................ idem, testando o token salvo
  jogos-virar-fonte.mjs .......... jogos.json → fonte extra de canal

Publicação
  bump-version.mjs ............... sobe versão
  publish-update.mjs ............. gera version.json + notas
  github-upload.mjs .............. sobe APK / APK-teste / version.json

Teste no emulador
  nyx-nav.mjs .................... sequência de teclas + quem está com foco
  nyx-tela.mjs ................... tap + print + dump de textos
  nyx-print.mjs .................. print puro (sem tap)
  nyx-foco.mjs ................... mostra o nó focado

Licença
  license-keygen.mjs ............. emite/verifica código (v2 · v4 · v5)
  teste-licenca.mjs .............. testa a licença no app
  licencas/bot_licenca.py ........ bot em uso: pedido com saldo de telas
  licencas/pedidos.json .......... registro dos pedidos (criado pelo bot)
  licencas/teste_fluxo.py ........ testa pedido/saldo/chave sem Telegram
  licencas/antigos/ .............. bot.py + Code.gs (modelo antigo, não usar)

Every Cine (pesquisa)
  ec-api.mjs / ec-vod.mjs / ec-plano-b.mjs … handshake, x-sign, GCM, heap
```

---

## 18. Emulador e testes

```
emulador ....... Nox 7.1.2 · 127.0.0.1:62001
adb ............ D:\Program Files\Nox\bin\adb.exe
root ........... adb root funciona (usado para testar "sem rede")
proxy global ... PRECISA ficar :0 senão nada de rede no app
                 adb shell settings put global http_proxy :0
```

Testes que já rodaram (evidência real):

```
canal ao vivo ....... FONTE 2/8 · 720p; troca com selo; vídeo sem tela cheia
nota ................ 60 s → 101, 240 s → 102, -1 na troca, ordem mantida no restart
sem fonte viva ...... rede desligada: tentou todas e voltou pra home
tomate .............. "Eromanga Sensei" tocou (m3u8 1080p assinado)
catálogo ............ log "vod pronto: 41421 itens"
tela do título ...... foco não escapa; Dublado mantém foco; BACK correto
barra superior ...... direita troca aba sem pular pro conteúdo
```

---

## 19. Pendências e bloqueios

```
catálogo
  casamento do Tomate ... 95 de 1.016 (melhorar normalização de títulos)
  animesdigital ......... 11 páginas sem link de episódio (ignoradas)

players
  VOD no Nox ............ buffering no emulador (o link é bom fora dele)
  Every Cine ............ bloqueado (HKDF + derivação por requisição no .so)

app
  licença ............... valores de plano a definir
  anúncios .............. conta Unity já plugada; falta acompanhar eCPM
```

Backup do catálogo anterior ao pré-carregamento: `_backup/antes-do-preaquecimento/`
(`VodCatalog.kt`, `NativeHome.kt`, `MainActivity.kt`, `CatalogScreen.kt`).

---

## 20. Comandos rápidos

```powershell
# versão publicada
(Invoke-RestMethod https://thalesjoanderson1-rgb.github.io/nyxtv/version.json).versionName

# build + instalar no emulador
cd android; .\gradlew.bat assembleDemoRelease
& "D:\Program Files\Nox\bin\adb.exe" -s 127.0.0.1:62001 install -r app\build\outputs\apk\demo\release\app-demo-release.apk

# navegação com controle (sequência + quem está com foco)
node tools/nyx-nav.mjs "right,right,down,up"

# print da tela
node tools/nyx-print.mjs nome

# refazer catálogo VOD a partir do M3U
node tools/m3u-virar-catalogo.mjs

# refazer o asset do Tomate
node tools/tomate-virar-asset.mjs

# licença para cliente
node tools/license-keygen.mjs emit --device <CODIGO> --days 0 --screens 1
```

---

## 21. Histórico de versões
25. Atualizações 1.0.381–1.0.392 (VOD, canais, logos, vistoria anti-travamento)

```
274  correção da licença (comparação de bytes do aparelho)
301  base estável publicada
302  VOD grande no app; Tomate removido
303  catálogo de animes (animesonlinecc)
305  pacote de design 1C/2C/3C/4A/5C2/M2
306  +278 dublados (animesdigital)
307  dublados completos (365 animes · 5.753 episódios)
308  player: controles somem em 5 s; toque não atravessa
309  barra superior independente (seta não pula pro conteúdo)
310  foco do cabeçalho desacoplado do conteúdo (focoNoMenu)
311  moldura da barra com a mesma forma em todos os itens
314  selo de troca + loop + nota das fontes + fecha canal sem fonte viva
315  qualidade na etiqueta (FONTE 2/8 · 1080p)
316  catálogo carrega junto com o app (segundo plano)
317  Tomate de volta (fonte extra + 921 novos)
318  navegação da tela do título corrigida (foco não escapa)
319  licença v5 (chave única por venda) + tela de ativação remodelada
     + bot com pedido de saldo de telas (pedidos.json)
332  referência de comportamento (usada depois como base do retorno)
346  retorno ao comportamento da 332 (sem escudos/DoH/modo salvo)
348  abertura rápida: dados fora da main thread, tarefas adiadas
349  prévia: troca de fonte ao travar
350  prévia: análise por fonte (viva/morta, 10 min)
351  escudos: DNS de plano B (DoH 1.1.1.1)
352  escudos: cadeia de 4 caminhos (images.weserv.nl, wsrv.nl, allorigins)
354  mini: teto 1080p + troca depois de todas as fontes
358  mini unificada com o reprodutor da tela cheia (ConfigReprodutor)
359  volta ao estado da 354 (unificação não validada)
360  republica o conteúdo da 358 (mesma coisa, número novo)
361  mini com categorias; jogos: rótulos andando + canal do jogo primeiro
362  relógio na etiqueta + botão "delay baixo" + jogos só com canal deles
363  categoria "Jogos" no painel da mini + mini 400×234
364  mini 416×234 (16:9 exato) + zoom (sem faixas laterais)
365  tecla → inverte tela cheia ↔ mini (mini continua na tela)
366  correção da navegação do painel quando o canal em tela está na categoria
```

---

## 22. Sessão de 02 e 03/12/2026 — o que foi feito, com detalhe

### 22.1 Mini janela: categorias

**Problema:** a lista da mini era uma lista única com centenas de canais, sem organização.

**O que mudou (`MiniPanel.kt`):**

```
- CanalMini ganhou "grupo" (vem de Channel.group no NativeHome)
- estado da lista: categoriaAtual (vazio = tela de categorias)
- categorias(): monta a lista na ordem do catálogo
- canaisDaCategoria(): filtra pelo grupo escolhido
- ItemAdapter desenha em dois modos:
     categorias -> "Esportes   ·   91 canais"
     canais     -> "1  SPORTV   ·   no ar"
- ← dentro da categoria volta pras categorias; na raiz fecha o painel
- título do painel mostra o nome da categoria aberta
```

**Arquivo auxiliar:** `NativeHome.canaisParaMini()` passou a preencher `grupo = canal.group`.

### 22.2 Categoria "Jogos" dentro da mini

**O que mudou (`MiniPanel.kt`):**

```
- jogosDoDia(): converte JogosCatalog.visiveis() em itens da lista
     nome   = "Casa x Fora"
     estado = "no ar" | "16:30" | "sem canal"
     urls   = canais do jogo (canal deles primeiro)
- "Jogos" entra como PRIMEIRA categoria (só aparece se existir jogo)
- contagem aparece como "38 jogos" (não "canais")
- item de jogo não mostra número (numero = 0)
- escolher jogo com chave OFF → toca na tela cheia
- escolher jogo com chave ON  → toca na mini (sem som)
```

**Regra mantida:** jogo usa **só** o canal que veio do servidor deles, sem canal nosso e sem pontuação (`semNota = true`).

### 22.3 Tamanho da mini

```
antes .... 380 × 214 dp
363 ...... 400 × 234 dp
364 ...... 416 × 234 dp (16:9 exato) + resize_mode="zoom"
```

`mini_player.xml`: `app:resize_mode` passou de `fit` para `zoom` (enche o quadro; em canal 4:3 corta um pouco em cima/baixo em vez de deixar faixa preta).

### 22.4 Tecla → inverte tela cheia e mini

**Comportamento:**

```
com a mini LIGADA e com canal nela, no player:
  →  a tela cheia recebe o canal da mini (com som)
     a mini recebe o canal que estava na tela cheia (muda)
```

**Implementação (`NativePlayer.kt` + `MainActivity.kt` + `MiniPanel.kt`):**

```
inverterComMini():
   1. lê o canal que está na mini
   2. monta o "canal A" com a fila atual da tela cheia (sourceQueue)
   3. playSources(canal da mini)  -> tela cheia primeiro (prioridade)
   4. aoTrocarTela(nome)          -> MainActivity atualiza canalAtual e a lista
   5. 500 ms depois: mini.religarCom(A)  -> mini entra depois (não prepara os 2 juntos)
```

**Detalhe que gerou bug e foi corrigido:** trocar a fonte da tela cheia passa por
`pararTudo()`, que desligava a mini (`esconderTudo()` → `ativo=false`,
`canalMini=null`). Por isso a mini sumia na troca. Correções:

```
MiniPanel.religarCom(canal) .... liga a chave em ON, mostra a mini e toca o canal
NativePlayer.pararTudo(..., fecharMini) ... troca de FONTE não fecha a mini;
                                            troca de CANAL fecha (como antes)
```

**Tecla → com o painel aberto:** passou a trocar também (e fecha o painel na hora),
porque o painel não usa →.

### 22.5 Relógio na etiqueta de fonte

```
antes .... FONTE 1/6 · 720p
depois ... 20:56  FONTE 1/16 · 720p     (hora em verde #8EF0C0)
```

`atualizarTagFonte()` monta `SpannableString` com a hora; um handler atualiza a
cada 15 s (minuto nunca fica errado). A etiqueta agora aparece mesmo com uma
fonte só (antes sumia quando `total <= 1`).

### 22.6 Botão "Delay baixo" (só ao vivo)

**Onde:** painel da mini, abaixo de "Mostrar outro canal".

**O que faz:**

```
LIGADO
  buffer ....... 30/90 s -> 6/15 s (ConfigReprodutor.loadControlDelayBaixo)
  ao vivo ..... MediaItem.LiveConfiguration com targetOffset 12 s
                 e velocidade entre 0.97x e 1.06x
  perseguição .. se ficar mais de 14,5 s atrás da borda, acelera 1.06x;
                 abaixo de 12,8 s volta a 1.00x (cacador, a cada 2 s)
  selo ........ "DELAY BAIXO" no canto superior ESQUERDO, mesma transparência
                 da etiqueta de fonte (fundo 0x99050912, borda 0x332E3F52)
                 esconde com o painel aberto e ao fechar o canal
                 só aparece em canal ao vivo (VOD/MP4 não mostra)
DESLIGADO
  volta ao buffer do modo de desempenho e velocidade 1.00x
SE ENGASGAR
  3 transições para BUFFERING em 60 s -> desliga sozinho,
  aviso de 5 s no canto ("delay normal · o canal engasgou com o buffer curto")
```

**Persistência:** `SharedPreferences("nyx_repro")` → chave `delay_baixo`.

**Limitação conhecida:** no canal que já está tocando, o ExoPlayer 2.18 não troca
`LoadControl` ao vivo; nesse canal o ganho vem só do acelerar. O buffer curto
entra a partir do próximo canal aberto.

### 22.7 Aba Jogos: canal só do servidor deles

```
EsportesEveryCine: resolve o channelId PRIMEIRO e marca dele = true
                   canais do nosso catálogo NÃO entram mais na aba Jogos
JogosCatalog:      fallback da ESPN e jogos.json agora entram sem canal
                   (antes usavam nossos canais por nome)
                   se a API deles falhar e já existir lista com canal do jogo,
                   mantém a lista boa em vez de trocar pela da ESPN
tocarJogo():       fontes do jogo na frente + semNota = true
                   (FontesNota não ordena e não grava ponto nesse modo)
```

**Efeito:** partida só abre com o canal que veio no bundle deles; jogo sem
`channelId` no cache aparece como "sem canal".

### 22.8 Atualização automática da aba Jogos

```
rótulos .... "Não começou" / "Em breve" / "Reproduzindo" recalculados de 20 em 20 s
             na home e na aba Jogos, sem remontar a lista (só o texto do selo)
busca ...... a cada 5 min, e só se existir jogo no radar
             (até 2 h na frente ou em andamento)
trava ...... no máximo 1 busca por minuto
redesenho .. só quando muda a assinatura da lista (entrou/saiu jogo ou canal)
```

### 22.9 Correção da navegação do painel (366)

**Bug:** com o canal em tela pertencendo à categoria aberta (ex.: SPORTV na aba
Esportes), o cursor tentava focar o item esmaecido "na tela" (que não é focável),
ficava sem foco e o ↑↓ não andava.

**Correção (2 linhas):**

```
abrirCategoria(): foco = -1 e navegar(1)  -> o navegar pula o item "na tela"
chaveDelay -> DOWN: foco = -1 e navegar(1)
```

### 22.10 Diagnóstico de VOD (não corrigido ainda)

```
base vod.json (33 MB, 17.888 títulos) NÃO carrega: o asset está comprimido
no APK e o código usa assets.openFd() -> "can not be opened as a file descriptor"
    10.284 títulos já existem no m3u por título
     7.604 só existem no vod.json  -> não aparecem no app
     5.888 séries da base têm episódios embutidos (também perdidos)
Every Cine entra só pelas fileiras da home (~629 títulos)
    catálogo completo deles está em /api/media/program-categories/tree
    e /api/media/program-categories/v1/programs (não usados)
```

### 22.11 YouCine — investigação (bloqueada)

```
apk .......... empacotado (StubApp + libs do protetor)
API .......... portal por IP: /api/portalCore/... (getSlbInfo, getShelve,
                getAllMatch, getShelveMatch, getScoreboard, getNearestMatch)
portal_code ... CB7ijzqYJGIojO0jgTVVkw==
transporte .... WebSocket em dush82.yamtsewhg.com:80 com handshake próprio
                frame = 0x30 | flag | tamanho | corpo
                X25519 (0x03 app / 0x04 servidor) e payload cifrado
                20 bytes fixos iguais nos dois sentidos (marcador de sessão)
bloqueio ...... a KDF não está na libtnet (só transporte) nem nos dex dumpados
                -> exige engenharia reversa da criptografia (projeto, não tarefa)
arquivos ...... D:\NyxTV-Projeto\yc\ (apk, dumps, mitm.py, tunel.py, ws_*.bin)
```

### 22.12 Divulgação (TikTok)

```
perfil ....... @NyxTV (king078303) · bio com "Telegram: nyxtvapp"
               (a versão 39.3.3 não desenha a bio no perfil)
posts ........ 21 artes 1080x1920 geradas por código (PIL), cada uma com
               legenda própria, todas citando "Telegram: nyxtvapp" (sem @)
comentários .. em vídeos de futebol, sempre terminando em
               "no nosso app NyxTV, venha conhecer" (nunca em live)
receita ...... compartilhar a imagem -> TikTok -> tira o som -> Avançar ->
               legenda (até 150 caracteres) -> Publicar (2 toques)
gerador ...... tools/posters_tiktok.py, posters2.py ... posters9.py
pasta ........ D:\NyxTV-Projeto\divulgacao\ e Desktop\NyxTV-divulgacao\
```

### 22.13 Emulador (Nox) usado nos testes

```
CPU/RAM ..... 4 núcleos e 4 GB (aplicado via NoxConsole modify)
TikTok ...... 39.3.3 (versão anterior; a nova dava tela preta no login)
adb ......... 127.0.0.1:62025
imagens ..... /sdcard/DCIM/Camera (precisa reboot para o MediaStore indexar)
```



## 23. Análise geral do app e correções (1.0.368)

Revisão completa do código nativo (Kotlin), do WebView e do fluxo de mídia.
Método: leitura de todos os módulos + Android Lint + teste no emulador.

### 23.1 Correções aplicadas

```
1  crash em Android 6 (API 23)
   NativeHome usava HashMap.putIfAbsent (API 24). Trocado por containsKey/put.

2  catálogo VOD base não carregava (7.604 títulos ausentes)
   data/vod.json tem 32 MB e é comprimido no APK: openFd falha e readText
   estourava a memória. Agora é lido em streaming (android.util.JsonReader),
   sem os episódios/sinopse em memória; episódios e sinopse são lidos do
   próprio arquivo quando o título abre (com cache).
   resultado: base 17.888 + demais fontes = 59.697 títulos (antes 41.809).

3  VOD não pulava/retomava posição em arquivos progressivos
   o proxy local (127.0.0.1:8765) descartava os headers do player.
   Agora repassa Range/If-Range, devolve 206 + Content-Range + Accept-Ranges
   e responde HEAD. HLS continua reescrevendo o manifesto.

4  ANR ao abrir detalhe de série
   episódios eram lidos do asset na thread principal (séries grandes travavam
   a tela). A carga foi para thread de fundo, com aviso "Carregando o título...".

5  áudio continuava tocando ao sair do app
   onPause agora pausa o player principal e o player de VOD; onResume retoma
   somente o que estava tocando.

6  ponte JS chamava View fora da thread principal
   setPerfMode, setHeroPreview e setChannelStatus agora vão para a main thread
   (evita CalledFromWrongThreadException).

7  vazamentos e timers órfãos
   onDestroy agora para todos os Handlers, tickers (jogos, status, etiquetas),
   libera os players, remove banner/ativação, remove a interface JS e destrói
   a WebView; o Foco solta a última view; a mini janela é removida no release.

8  banner do Unity
   ficava uma faixa preta quando não havia anúncio. Agora o slot só aparece
   quando o anúncio chega; novas tentativas com espera crescente (15/30/60 s,
   até 20) e recarga ao voltar para o app.

9  jank no controle remoto
   o Foco repintava TODAS as views registradas a cada mudança de foco.
   Agora guarda o último estado e só repinta quem mudou de fato.

10 sonda de status dos canais
   90 s e sem limite de canais por ciclo. Agora 3 min, no máximo 10 canais por
   ciclo, e não sonda com canal aberto (o provedor libera 1 conexão).

11 busca
   varria 59 mil títulos a cada letra. Agora espera 180 ms (debounce).

12 segurança / memória
   allowBackup=false (licença não vai por backup), largeHeap=true,
   geolocalização e saveFormData desligados no WebView, logs de JS só em debug.

13 DNS
   cache de 5 min por host (antes cada segmento novo repetia a consulta).

14 atualização
   falha no download agora avisa no cartão e deixa tentar de novo.

15 acabamento
   horários com Locale fixo (não vira dígito local), contentDescription nos
   ícones (acessibilidade) e remoção de código morto no botão voltar.
```

### 23.2 O que foi analisado e deixado como está

```
- troca de canal recriando o ExoPlayer: funciona; reutilizar o player daria
  zap mais rápido, mas mexe no ponto mais sensível do app (fonte, mini janela,
  snapshot) -> candidato para uma versão dedicada, com teste na TV.
- lista de episódios em LinearLayout: série com 100+ episódios cria 100+ views.
  Funciona; virtualizar é melhoria futura.
- SSL sem validação no proxy/API local: necessário para provedores com
  certificado quebrado; é o que mantém canais e logos funcionando.
- WebView permanece carregada em segundo plano: é ela que abre Ajustes e
  recebe o aviso de atualização.
```

### 23.3 Testes feitos (sem publicar)

```
build ......... demo e sale compilando
lint .......... 3 erros -> 0 (o WRITE_SECURE_SETTINGS é intencional e agora
                está documentado/suprimido)
emulador ...... instalação limpa do demo e do sale, sem crash/ANR
home .......... canais, jogos e status renderizando
filmes ........ 42.288 itens na grade
séries ........ 13.116 itens na grade
detalhe ....... filme da base com sinopse e opções dublado/legendado
                série da base com 5 episódios, "Começar do E1" e lista
VOD pronto .... ~25 s no emulador (em thread de fundo, sem travar a home)
APK ........... 16,4 MB (sale)
```

### 23.4 Pendências conhecidas

```
- VOD remoto (vod.ndjson.gz) continua opcional; a base embutida agora cobre
  o catálogo antigo inteiro.
- miniatura + tela cheia usam duas conexões; o painel informa 1. Se o
  provedor apertar o limite, a mini pode cair.
- PDF da documentação não foi regerado nesta versão.
```


## 24. App para Windows (1.0.368)

Criado do zero em `desktop/`. Usa Electron 33 + um servidor local embutido.
É a mesma interface do NyxTV (a pasta `public/`), agora instalável no PC.

### 24.1 Como funciona

```
janela ......... Electron (Chromium) em 1280x720, lembra tamanho/posição
servidor ....... http 127.0.0.1 em porta aleatória (nada exposto na rede)
rotas .......... /api/state, /api/channels, /api/epg, /api/proxy,
                 /api/refresh, /api/export.m3u, /api/health
proxy .......... busca o m3u8, reescreve os segmentos e repassa Range
                 (mesma ideia do LocalProxy do Android)
canais ......... 685 (base 679 + 6 novos + 9 com fonte extra do Every Cine)
```

### 24.2 Recursos

```
tela cheia ..... F11 alterna, Esc sai
recarregar ..... F5 ou Ctrl+R
anti-sono ...... impede o monitor de apagar com o app aberto
links .......... abrem no navegador, nunca dentro do app
instância ...... só uma cópia aberta por vez
TLS ............ confia em certificado vencido (igual ao app Android)
service worker . desligado no desktop (não serve cache velho entre versões)
```

### 24.3 Build

```
cd desktop
npm install
npm start ................ abre em modo desenvolvimento
npm run dist ............. gera instalador e portátil
```

Saída em `desktop/dist`:

```
NyxTV-Setup-1.0.368.exe ............ instalador (atalho na área de trabalho)
NyxTV-1.0.368-portable.exe ......... portátil, roda sem instalar
```

### 24.4 Testes feitos

```
npm start .......... janela abre com 679 canais (antes do merge)
captura ............ home com herói, fileiras e status dos canais
proxy .............. manifesto m3u8 + segmento de 600 KB baixados pelo app
build .............. instalador e portátil gerados sem erro
```

### 24.5 Pendências

```
- executável sem assinatura digital: SmartScreen pede "executar mesmo assim"
- ícone do exe interno ficou o padrão do Electron (o do instalador e da
  janela é o NyxTV) porque o Windows bloqueou o symlink do winCodeSign
- sem atualização automática ainda (instalar por cima)
- licença do Android não é exigida no Windows
```


### 24.6 Mesma função do Android (o que já entrou)

```
aba Jogos ......... mesma API do Every Cine (X25519 + AES-GCM no servidor),
                    mesmos 41 jogos do dia, liga, times, horário, status e
                    canal que transmite; clicar abre o canal do jogo.
zapping ............ digitar o número no teclado/controle (1..N) mostra a
                    caixa no canto e sintoniza sozinho (igual ao Android).
mini janela ........ tecla P ou botão PiP no player: janela flutuante do
                    Windows com o canal, enquanto usa o resto do PC.
delay baixo ........ tecla D ou a opção nova em Ajustes: hls.js em modo de
                    baixa latência (buffer curto), com selo "DELAY BAIXO".
ajustes ............ Desempenho, Delay baixo, tema; a seção de atualização
                    do APK não aparece no Windows.
```

### 24.7 O que falta para ficar 100% igual ao Android

```
VOD ................ 38.126 títulos (30 mil filmes + 8 mil séries/animes,
                    265 mil episódios). O catálogo podado dá 41 MB: precisa
                    de carga sob demanda (servidor lê o NDJSON por id) em vez
                    de embutir tudo no instalador.
licença ............ validar a mesma chave NYX-... no PC.
atualização ........ aviso + instalador novo (hoje é manual).
```


### 24.8 VOD no Windows (entrou)

```
catálogo ....... 38.126 títulos (30.007 filmes, 7.893 séries e animes)
dados .......... app/data/vod.ndjson (32,9 MB): id, tipo, nome, ano, poster,
                 urls e episódios [temporada, episódio, título, url]
servidor ....... índice leve em memória; episódios lidos sob demanda por id,
                 sem carregar o arquivo inteiro na memória
interface ...... botão "Catálogo" na barra, com abas Filmes / Séries / Animes,
                 grade com rolagem infinita e detalhe com temporadas
player ......... mp4 e HLS pelo mesmo proxy local (Range/206 funcionando)
```

O que ainda falta para ficar 100% como o Android:

```
licença por chave (NYX-...) no PC
atualização automática (hoje é instalar por cima)
```


### 24.9 Barra e organização iguais às do Android

```
barra ......... Início · Jogos · Filmes · Séries · Animes
                (antes eram os grupos ocupando a barra e empurrando Jogos
                para fora da tela)
fileira Jogos . entra na home logo depois de Esportes, com liga, times,
                horário, status e canal; clicar abre o canal da partida
ordem ......... Esportes, Jogos, TV Aberta, Filmes 24h, Séries 24h,
                Notícias, Documentários, Infantil, Variedades
abas VOD ...... Filmes/Séries/Animes abrem o catálogo já na aba certa
voltar ........ ao fechar Jogos ou Catálogo, a barra volta para "Início"
```

Testes desta etapa (no pacote):

```
home .......... barra nova + fileira Jogos com 41 partidas
Filmes ........ 30.007 títulos, posters e rolagem infinita
zapping ....... 102 sintonizou e abriu o canal
Jogos ......... clique abriu o canal da partida
Séries ........ detalhe com temporada e episódio
```


### 24.10 Paridade com o Android (estado atual)

O que já está igual (testado no pacote):

```
barra ......... Início · Jogos · Filmes · Séries · Animes + busca/refresh/ajustes
home .......... herói com prévia ao vivo (sem som), relógio, fileiras na ordem
                do Android (Esportes, Jogos, TV Aberta, Filmes 24h, Séries 24h,
                Notícias, Documentários, Infantil, Variedades)
cards ......... número do canal, nome, status NO AR/INSTÁVEL/FORA
Jogos ......... agrupado por campeonato, status, horário e canal; clique abre
busca ......... canais + filmes/séries/animes, com teclado
player ........ FONTE x/y · qualidade · relógio; ← mini janela com lista de
                canais; → tela cheia; Esc fecha; P PiP opcional
VOD ........... abas Filmes/Séries/Animes, detalhe com ano/gêneros/temporadas,
                episódios, ←/→ pula 10s, retoma de onde parou
ajustes ....... desempenho, delay baixo, prévia do herói, verificar canais,
                exportar M3U, tema
splash ........ logo NyxTV na abertura
```

O que ainda difere do Android:

```
VOD ........... sinopse/backdrop (o catálogo M3U não traz) e os botões
                Dublado/Legendado (as fontes são únicas)
player ........ overlay de reconexão é a tela cheia do web (o Android usa um
                aviso pequeno no canto)
licença ....... o PC não pede chave
atualização ... manual (instalar por cima)
anúncios ...... não existem no Windows
```


---

## 25. Atualizações 1.0.381–1.0.392 (VOD, canais, logos, vistoria anti-travamento)

### 25.1 Android 1.0.392 — vistoria anti-travamento (TV box "sem internet" / próximo canal não abre)

Sintoma relatado: saía de um canal e o próximo não abria; só voltava reiniciando a TV box.

Causa encontrada no **proxy local** (`LocalProxy.kt`, 127.0.0.1:8765, por onde passam todos os canais):

```
fila infinita ....... pool de 12 threads com fila sem limite: zap rápido enfileirava
                      centenas de requisições de segmentos mortos; o canal novo
                      ficava atrás de requisição velha na fila
accept morria ....... RejectedExecutionException (fila cheia) matava a thread que
                      aceita conexões; como `server != null`, o start() nunca mais
                      religava — proxy morto até reiniciar o processo
socket sem timeout .. leitura de headers/corpo podia prender a thread pra sempre
corpo sem limite .... copyTo infinito quando o Content-Length é desconhecido
conexões zumbis ..... pool de conexões do OkHttp guardando conexão morta
DNS sem retry ....... uma falha transitória de DNS derrubava a abertura do canal
```

Correções (todas em `LocalProxy.kt` / `DnsSeguro.kt` / `NativePlayer.kt` / `MiniPanel.kt`):

```
pool ................ ThreadPoolExecutor 6–12 threads, fila ArrayBlockingQueue(48),
                      AbortPolicy; rejeição fecha só aquela conexão
accept resiliente ... try/catch por conexão; se a thread de accept morrer, loga,
                      limpa `server` e se religa sozinha em 1s
timeout ............. socket.soTimeout 20s; OkHttp connect 20s / read 40s / write 20s
cópia limitada ....... corpo com tamanho desconhecido: cópia manual com teto de 16MB
reiniciarCliente() ... dispatcher.cancelAll() + connectionPool.evictAll(), chamado
                      ao abrir canal novo (playSources)
DNS ................. DnsSeguro: 2 voltas (sistema → DoH 1.1.1.1) com 250ms de pausa
mini ................ pararMini() remove os callbacks do vigia
```

Verificado e **OK** na vistoria (não era o problema):

```
players ............. tela cheia, prévia da home, mini e VOD fazem stop()+release()
sem WakeLock ........ nenhum WakeLock/WifiLock no app
rede do aparelho .... o app nunca altera DNS/Wi-Fi do sistema (WRITE_SECURE_SETTINGS
                      só mexe no verificador de pacotes, via adb)
sonda da home ....... pool 3, timeout 7s, não roda com canal aberto
imagens ............. pool 6 + LRU 1/6 da heap
```

Teste no Nox (build `-PnyxEmu=true`, 1.0.392-test): home carrega, prévia SPORTV ok;
SPORTV e SPORTV 2 abrem em tela cheia; canal morto (SPORTV 4) cicla fontes e fecha
limpo pra home; threads do processo conferidas (`nyx-proxy` = 6, sem vazamento);
após sair e reabrir, o proxy religou sozinho (`Address already in use` → `proxy local
em 127.0.0.1:8765` em ~2s) e o SPORTV abriu de novo (FONTE 1/30, 1080p).
Os `proxy falhou: Canceled/Broken pipe` no log são os segmentos da fonte anterior
sendo cancelados na troca — normais.

### 25.2 Android 1.0.388–1.0.391 — VOD

```
388 splash .......... ícone da splash do Android 12+ pré-girado -90° (o sistema gira
                      pelo sensorLandscape e o "N" aparecia deitado parecendo K/Z)
389 (idem) .......... conferido com screenshot no aparelho: N em pé
390 voltar .......... sair do player volta pro detalhe NA MESMA temporada e rolagem
                      (o DetailScreen fica montado atrás do player e só atualiza);
                      último episódio assistido marcado (selo "último"/"último · m:ss"
                      e botão "Continuar T5E3 · mm:ss"); ao terminar um episódio,
                      STATE_ENDED dispara o próximo automaticamente; progresso do ep
                      limpo ao terminar
391 legenda aocc .... animesonlinecc: página do episódio → iframe do Blogger →
                      MP4 itag 18 (video/mp4) direto por HTTP, sem WebView; antes
                      pegava o itag 13 (3gpp, não toca) ou formato errado
```

### 25.3 Windows 1.0.379–1.0.391

```
379 VOD completo .... Velo (24.152) + Hyper (17.888) + EveryCine (616) + M3U no índice
380 áudio ........... botões Dublado/Legendado no detalhe (localStorage), leg= no play
381 catálogo ........ grade dentro da home (igual Android), busca por tipo sem perder
                      foco, sem empilhar detalhe no clique repetido; repetidos fundidos
                      (80.782 → 64.560 cards; repetido vira fonte extra e ep novo entra)
382 seek ............ barra de progresso arrasta e busca com o mouse (aplica no input,
                      não só no change — o pointerup resetava antes do seek)
383 voltar/auto ..... BACK do player reabre o detalhe na mesma temporada/rolagem,
                      marca o último ep ("último visto") e toca o próximo ao terminar;
                      temporada por título salva (temp:/ultEp: no localStorage)
384 filme ........... clique em filme do catálogo abre o DETALHE (áudio + Assistir)
                      em vez de tocar direto; voltar do player também reabre o detalhe
385 aocc ............ entra o catálogo animesonlinecc (2.009 animes) no VOD; resolve
                      aocc:// → iframe Blogger → MP4 itag 18 (legenda queimada), com
                      proxy IPv4 próprio (googlevideo amarra o IP de quem pediu)
386 canais (revert) . REMOVE o dns.setDefaultResultOrder('ipv4first') global colocado
                      na 385: quebrava canais (acaidopt/governosptx/Cloudflare travam
                      por IPv4, funcionam por IPv6). IPv4 forçado só no aocc.
387 ordem ........... canais voltam à ordem ORIGINAL do channels.json dentro de cada
                      grupo (normalizeChannels: order = índice do arquivo; antes era
                      alfabético — Esportes começava em Amazon/DAZN/Disney)
388 ícone exe ....... NyxTV.exe instalado estava com o ícone padrão do Electron:
                      afterPack roda rcedit (cache do electron-builder) e aplica
                      app/icon.ico (signAndEditExecutable continua false porque o
                      winCodeSign exige privilégio de symlink)
389 logos redirect .. /api/escudo segue redirecionamentos (ESPN 5/6 i.ibb.co
                      http→https voltava HTML); logo que falha vira iniciais
390 logos cover ..... remove object-fit: cover (logo cortado/zoom) → contain;
                      logo escuro ganha fundo claro medindo luminância média
391 logos fundo ..... fundo claro/escuro pela FRAÇÃO de pixels escuros do logo
                      (≥30% escuros e ≥ claros×0.85 → claro): Telecine Cult/Fun/
                      Premium/Touch, Aratu On e Clube do Terror ganham card claro;
                      HBO, BM&C, Comedy Central e J3News ficam no escuro
```

### 25.4 Legenda no VOD — o que existe e o que não existe

```
Hyper ............... /api/play devolve MP4 assinados (wasabi). Quando o título tem
                      fonte legendada, o arquivo é ...LEG.mp4 com a legenda QUEIMADA
                      (ex.: 1x1LEG.mp4) — toca em qualquer player. A maioria dos
                      filmes Hyper só tem audio:"dub" (1 fonte, sem sub e sem .vtt):
                      não há legenda pra ligar nesses.
aocc (animesonlinecc) o player do site usa iframe Blogger; o MP4 itag 18 já traz a
                      legenda queimada em PT (é o vídeo do print do Black Clover 2 Ep 11
                      = Episódio 181 do card "Black Clover - Animes Online").
M3U [L] ............. itens "[L]" são vídeo em outro idioma com legenda queimada
                      no arquivo do provedor (áudio pode ser italiano no stream).
Velo/EveryCine ...... stream único (m3u8/mp4); sem faixa de legenda separada.
```

Ou seja: onde a fonte tem `LEG`/aocc, a legenda aparece sozinha; onde a fonte só
tem `dub`, o botão Legendado não tem o que trocar (vale igual no site).

### 25.5 Relógio (APK separado, flavor watch — não altera os outros)

```
1.0.0-watch ......... primeiro APK exclusivo pro relógio (S12A)
1.0.1-watch ......... + VOD (Filmes/Séries/Animes Hyper 17.888, eps, DUB/LEG)
1.0.2-watch ......... visual igual ao app (abas, hero, fileiras) + boost de volume
1.0.3/1.0.4-watch ... visual de LISTA igual à tela Canais (sem hero/fileiras) +
                      corrige assets VOD embutidos (build renomeava .gz → ler .dat)
1.0.5-watch ......... boost refeito: ganho nos samples PCM via AudioProcessor do
                      ExoPlayer (LoudnessEnhancer não pegava)
1.0.6-watch ......... botões do rodapé do player centralizados
pacote .............. com.nyxtv.app.watch, portrait; mesmo motor (ExoPlayer/LocalProxy)
```

### 25.6 Publicação (conferido em 29/12/2026)

```
Android ... 1.0.392 no GitHub main (version.json + NyxTV.apk + NyxTV-teste.apk)
            e no Pages; _APKs + Desktop atualizados
Windows ... 1.0.391 (release windows-v1.0.391 + desktop-version.json);
            _Instaladores só com o par 1.0.391
Relógio ... 1.0.6-watch (NyxTV-Watch.apk + watch-version.json no Pages)
```


/**
 * Atualiza TODO o catálogo do animesonlinecc (animesonlinecc.to):
 *   1) re-raspa todas as páginas da lista (/anime/page/N/) e adiciona animes novos em data/aocc-lista.txt
 *   2) revisita TODOS os animes da lista e grava os detalhes atualizados em data/aocc-detalhes-novo.ndjson
 *      (retomável: pula URLs já presentes no arquivo novo; o aocc-detalhes.ndjson antigo não é tocado)
 *   3) monta data/aocc-vod.ndjson (mesmo formato do app) usando detalhes novos quando existirem,
 *      com fallback para os detalhes antigos.
 *
 *   node tools/aocc-atualizar.mjs            (lista + detalhes + monta)
 *   node tools/aocc-atualizar.mjs lista      (só atualiza a lista)
 *   node tools/aocc-atualizar.mjs detalhes   (só a varredura de detalhes, retomando)
 *   node tools/aocc-atualizar.mjs montar     (só monta o vod + relatório)
 *   node tools/aocc-atualizar.mjs teste <url> (testa o parser numa página, sem gravar)
 *
 *  Modo detalhes com FORCAR=1 refaz URLs já presentes no arquivo novo (reescreve o arquivo novo).
 *  Logs/status/relatório ficam em C:\Users\Thales\AppData\Local\Temp\opencode\aocc-*
 */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const BASE = 'https://animesonlinecc.to';
const DIR = process.env.AOCC_DIR || 'D:/NyxTV-Projeto/data';
const TMP = process.env.AOCC_TMP || 'C:/Users/Thales/AppData/Local/Temp/opencode';
const LISTA = `${DIR}/aocc-lista.txt`;
const DET_ANTIGO = `${DIR}/aocc-detalhes.ndjson`;
const DET_NOVO = `${DIR}/aocc-detalhes-novo.ndjson`;
const SAIDA = `${DIR}/aocc-vod.ndjson`;
const GENEROS = `${DIR}/aocc-generos.json`;
const STATUS = `${TMP}/aocc-status.json`;
const FALHAS = `${TMP}/aocc-falhas.json`;
const PENDENCIAS = `${DIR}/aocc-detalhes-pendencias.json`;
const RUNSTATE = `${TMP}/aocc-run-state.json`;
const MANIFEST = `${DIR}/aocc-manifest.json`;
const RELATORIO = `${TMP}/aocc-relatorio.json`;
const BACKUP_VOD = `${TMP}/aocc-vod-antigo.ndjson`;
const BACKUP_LISTA = `${TMP}/aocc-lista-antiga.txt`;

const UA = {
  'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0 Safari/537.36',
  accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'accept-language': 'pt-BR,pt;q=0.9,en;q=0.8',
};

const modo = process.argv[2] || 'tudo';
const argUrl = process.argv[3];
const FORCAR = process.env.FORCAR === '1';
fs.mkdirSync(TMP, { recursive: true });

const espera = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

// ------------------------------------------------------------------ HTTP educado
let atrasoBase = 600; // ms entre requisições (pedido: ~500-700ms)
let penalidade = 0; // ms extras após bloqueio (429/403/503/Cloudflare)
let bloqueios = 0;
let requisicoes = 0;
let ultimoStatus = 0;
const falhasRede = [];

function anotarFalha(url, status, motivo) {
  falhasRede.push({ url, status, motivo, quando: new Date().toISOString() });
  try {
    fs.writeFileSync(FALHAS, JSON.stringify(falhasRede, null, 2), 'utf8');
  } catch {}
}

function ehBloqueio(html) {
  if (!html) return false;
  const cab = html.slice(0, 4000);
  return /<title>\s*(Just a moment|Attention Required|Access denied|Too Many Requests)/i.test(cab) || /cf-chl-|challenge-platform|cf-browser-verification/i.test(cab);
}

async function pegar(url, { tentativas = 4, aceitar404 = true } = {}) {
  for (let t = 1; t <= tentativas; t++) {
    requisicoes++;
    try {
      const r = await fetch(url, { headers: UA, redirect: 'follow', signal: AbortSignal.timeout(30000) });
      ultimoStatus = r.status;
      if (r.status === 200) {
        const html = await r.text();
        if (ehBloqueio(html)) {
          bloqueios++;
          log(`BLOQUEIO (desafio Cloudflare) em ${url} | tentativa ${t}/${tentativas} | aumentando atraso`);
          penalidade = Math.min(penalidade + 400, 2500);
          await espera(15000 * t);
          continue;
        }
        return { status: 200, html };
      }
      if (r.status === 404 || r.status === 410) {
        if (aceitar404) return { status: r.status, html: null };
        await espera(3000 * t);
        continue;
      }
      if (r.status === 403 || r.status === 429 || r.status === 503) {
        bloqueios++;
        log(`BLOQUEIO HTTP ${r.status} em ${url} | tentativa ${t}/${tentativas} | aumentando atraso`);
        penalidade = Math.min(penalidade + 400, 2500);
        await espera((r.status === 429 ? 20000 : 12000) * t);
        continue;
      }
      log(`HTTP ${r.status} em ${url} | tentativa ${t}/${tentativas}`);
      await espera(3000 * t);
    } catch (e) {
      ultimoStatus = 0;
      log(`ERRO rede em ${url}: ${String(e?.message || e).slice(0, 80)} | tentativa ${t}/${tentativas}`);
      await espera(3000 * t);
    }
  }
  return { status: ultimoStatus || 0, html: null, falhou: true };
}

async function pausaEducada() {
  const jitter = Math.floor(Math.random() * 120);
  await espera(atrasoBase + penalidade + jitter);
  // alivia a penalidade aos poucos depois de muitas requisições boas
  if (penalidade > 0 && requisicoes % 25 === 0) penalidade = Math.max(0, penalidade - 50);
}

// ------------------------------------------------------------------ HTML helpers
const NAMED = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', hellip: '…',
  laquo: '«', raquo: '»', ldquo: '“', rdquo: '”', lsquo: '‘', rsquo: '’', lsaquo: '‹', rsaquo: '›',
  bull: '•', middot: '·', copy: '©', reg: '®', trade: '™', deg: '°', ordf: 'ª', ordm: 'º', sect: '§',
  aacute: 'á', agrave: 'à', acirc: 'â', atilde: 'ã', auml: 'ä', eacute: 'é', egrave: 'è', ecirc: 'ê', euml: 'ë',
  iacute: 'í', igrave: 'ì', icirc: 'î', iuml: 'ï', oacute: 'ó', ograve: 'ò', ocirc: 'ô', otilde: 'õ', ouml: 'ö',
  uacute: 'ú', ugrave: 'ù', ucirc: 'û', uuml: 'ü', ccedil: 'ç', ntilde: 'ñ', szlig: 'ß',
  Aacute: 'Á', Agrave: 'À', Acirc: 'Â', Atilde: 'Ã', Auml: 'Ä', Eacute: 'É', Egrave: 'È', Ecirc: 'Ê', Euml: 'Ë',
  Iacute: 'Í', Igrave: 'Ì', Icirc: 'Î', Iuml: 'Ï', Oacute: 'Ó', Ograve: 'Ò', Ocirc: 'Ô', Otilde: 'Õ', Ouml: 'Ö',
  Uacute: 'Ú', Ugrave: 'Ù', Ucirc: 'Û', Uuml: 'Ü', Ccedil: 'Ç', Ntilde: 'Ñ',
};

function decodeEnt(s) {
  if (!s) return '';
  return String(s)
    .replace(/&#x([0-9a-fA-F]+);/g, (m, h) => {
      try { return String.fromCodePoint(parseInt(h, 16)); } catch { return m; }
    })
    .replace(/&#(\d+);/g, (m, d) => {
      try { return String.fromCodePoint(Number(d)); } catch { return m; }
    })
    .replace(/&([a-zA-Z][a-zA-Z0-9]+);/g, (m, n) => (Object.prototype.hasOwnProperty.call(NAMED, n) ? NAMED[n] : NAMED[n.toLowerCase()] ?? m));
}

const limpaEspaco = (s) => String(s || '').replace(/\s+/g, ' ').trim();

function urlAbsoluta(href) {
  try {
    const u = new URL(decodeEnt(href.trim()), BASE + '/');
    if (!/animesonlinecc\.to$/i.test(u.hostname)) return null;
    u.protocol = 'https:';
    u.hash = '';
    return u.href;
  } catch {
    return null;
  }
}

function extrairLinksAnime(html) {
  const out = [];
  const re = /href=["']([^"']+)["']/gi;
  let m;
  while ((m = re.exec(html))) {
    const bruto = decodeEnt(m[1]);
    if (!/\/anime\//i.test(bruto)) continue;
    let u;
    try {
      u = new URL(bruto, BASE + '/');
    } catch { continue; }
    if (!/animesonlinecc\.to$/i.test(u.hostname)) continue;
    const caminho = u.pathname.replace(/\/{2,}/g, '/');
    if (!/^\/anime\/[^/]+\/$/.test(caminho)) continue;
    if (/^\/anime\/(page|feed|tag|category)\//i.test(caminho)) continue;
    out.push({ url: `https://animesonlinecc.to${caminho}`, ordem: m.index });
  }
  out.sort((a, b) => a.ordem - b.ordem);
  const vistos = new Set();
  const unicos = [];
  for (const o of out) {
    if (vistos.has(o.url)) continue;
    vistos.add(o.url);
    unicos.push(o.url);
  }
  return unicos;
}

function parseEpisodios(html) {
  const out = [];
  const vistos = new Set();

  // Prefere a seção "Temporadas e Episodios" (blocos .se-c com <ul class="episodios">)
  let seg = html;
  const i = html.search(/<div[^>]+class=["'][^"']*\btempep\b/i);
  if (i >= 0) {
    const j = html.slice(i + 10).search(/<div[^>]+class=["'][^"']*\b(sidebar|dtw_content|footer)\b/i);
    seg = html.slice(i, j > 0 ? i + 10 + j : undefined);
  }

  const blocos = seg.split(/<div[^>]*class=["'][^"']*\bse-c\b[^"']*["'][^>]*>/i).slice(1);
  if (blocos.length) {
    for (const bloco of blocos) {
      const ms = /<span[^>]*class=["'][^"']*\bse-t\b[^"']*["'][^>]*>\s*(\d+)\s*<\/span>/i.exec(bloco);
      const temporada = ms ? Number(ms[1]) : 1;
      const partes = bloco.split(/<li[^>]*>/i).slice(1);
      let ordemNaTemporada = 0;
      for (const li of partes) {
        const mh = /href=["']([^"']*\/episodio\/[^"']+)["']/i.exec(li);
        if (!mh) continue;
        const u = urlAbsoluta(mh[1]);
        if (!u || !/\/episodio\//i.test(u)) continue;
        if (vistos.has(u)) continue;
        vistos.add(u);
        ordemNaTemporada++;

        let n = null;
        const mn = /<div[^>]*class=["'][^"']*\bnumerando\b[^"']*["'][^>]*>([\s\S]*?)<\/div>/i.exec(li);
        if (mn) {
          const txt = limpaEspaco(decodeEnt(mn[1].replace(/<[^>]+>/g, ' ')));
          // aceita decimais: "Ep - 7.5" / "Ep - 7,5" (especiais .5)
          const num = /(\d+(?:[.,]\d+)?)\s*$/.exec(txt) || /(\d+(?:[.,]\d+)?)/.exec(txt);
          if (num) n = Number(num[1].replace(',', '.'));
        }
        if (n === null) {
          const mt = /class=["'][^"']*\bepisodiotitle\b[^"']*["'][^>]*>([\s\S]*?)<\/div>/i.exec(li);
          const txt = limpaEspaco(decodeEnt((mt ? mt[1] : '').replace(/<[^>]+>/g, ' ')));
          const num = /epis[oó]dio\s*(?:n[º°o.]*\s*)?(\d+)/i.exec(txt);
          if (num) n = Number(num[1]);
        }
        if (n === null) {
          const mu = /-episodio-(\d+)\/?$/i.exec(u);
          if (mu) n = Number(mu[1]);
        }
        if (n === null) n = ordemNaTemporada;
        out.push({ n, url: u, temporada });
      }
    }
  }

  // Fallback: se a estrutura mudou e nada foi achado, pega todos os hrefs /episodio/ da página
  if (!out.length) {
    const re = /href=["']([^"']*\/episodio\/[^"']+)["']/gi;
    let m;
    let idx = 0;
    while ((m = re.exec(html))) {
      const u = urlAbsoluta(m[1]);
      if (!u || !/\/episodio\//i.test(u) || vistos.has(u)) continue;
      vistos.add(u);
      idx++;
      const mu = /-episodio-(\d+)\/?$/i.exec(u);
      let n = mu ? Number(mu[1]) : null;
      if (n === null || Number.isNaN(n)) {
        const mt = /-(\d+)\/?$/.exec(u.replace(/^.*\/episodio\//, ''));
        n = mt && idx > 1 ? Number(mt[1]) : idx;
      }
      out.push({ n, url: u, temporada: 1 });
    }
  }
  return out;
}

function parseDetalhe(html, url) {
  const mTitle = /<title>([\s\S]*?)<\/title>/i.exec(html);
  let titulo = decodeEnt(mTitle ? mTitle[1] : '');
  titulo = limpaEspaco(titulo.replace(/\s*Todos os Ep[ií]s[oó]dios Online\s*/i, ' '));

  const mImg = /<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i.exec(html) || /<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i.exec(html);
  let poster = decodeEnt(mImg ? mImg[1] : '').trim();
  if (poster.startsWith('//')) poster = 'https:' + poster;

  const mDesc = /<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']*)["']/i.exec(html) ||
    /<meta[^>]+content=["']([^"']*)["'][^>]+property=["']og:description["']/i.exec(html) ||
    /<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)["']/i.exec(html);
  const sinopse = limpaEspaco(decodeEnt(mDesc ? mDesc[1] : '')).slice(0, 500);

  // etiqueta (Dublado/Legendado) pelas tags da página
  let etiqueta = '';
  const mGen = /<div[^>]*class=["'][^"']*\bsgeneros\b[^"']*["'][^>]*>([\s\S]*?)<\/div>/i.exec(html);
  const tagsTxt = mGen ? mGen[1] : '';
  if (/\/genero\/dublado\//i.test(tagsTxt)) etiqueta = 'Dublado';
  else if (/\/genero\/legendado\//i.test(tagsTxt)) etiqueta = 'Legendado';

  const episodios = parseEpisodios(html);
  return { url, titulo, poster, sinopse, etiqueta, episodios };
}

/** Páginas de paginação da lista de episódios do próprio anime (/anime/<slug>/page/N/), se existirem. */
function extrairPaginasDoAnime(html, url) {
  const base = new URL(url);
  const caminhoBase = base.pathname.endsWith('/') ? base.pathname : base.pathname + '/';
  const paginas = new Set();
  const re = /href=["']([^"']+)["']/gi;
  let m;
  while ((m = re.exec(html))) {
    const bruto = decodeEnt(m[1]);
    let u;
    try { u = new URL(bruto, url); } catch { continue; }
    if (u.origin !== base.origin) continue;
    if (!u.pathname.startsWith(caminhoBase)) continue;
    const resto = u.pathname.slice(caminhoBase.length);
    const mp = /^page\/(\d+)\/?$/i.exec(resto);
    if (mp) {
      const n = Number(mp[1]);
      if (n > 1 && n <= 200) paginas.add(n);
    }
  }
  return [...paginas].sort((a, b) => a - b);
}

/**
 * Busca a página do anime e, se a lista de episódios for paginada (/anime/<slug>/page/N/),
 * percorre todas as páginas de episódios e junta tudo (deduplicado por URL).
 */
async function pegarDetalheCompleto(url) {
  const r = await pegar(url);
  if (!r.html) return { status: r.status, html: null, falha: true };
  let html = r.html;
  const paginas = extrairPaginasDoAnime(html, url);
  let episodios = parseEpisodios(html);
  let paginasLidas = 1;
  if (paginas.length) {
    const vistos = new Set(episodios.map((e) => e.url));
    const baseLimpa = url.replace(/\/+$/, '') + '/';
    for (const n of paginas) {
      const rp = await pegar(`${baseLimpa}page/${n}/`);
      await pausaEducada();
      if (!rp.html) {
        return { status: rp.status, html: null, falha: true, motivo: `paginação de episódios page/${n}/ falhou (HTTP ${rp.status})` };
      }
      paginasLidas++;
      for (const e of parseEpisodios(rp.html)) {
        if (!vistos.has(e.url)) {
          vistos.add(e.url);
          episodios.push(e);
        }
      }
      // a página seguinte pode revelar mais páginas
      for (const p of extrairPaginasDoAnime(rp.html, url)) {
        if (!paginas.includes(p)) paginas.push(p);
      }
    }
  }
  return { status: 200, html, episodios, paginasLidas, falha: false };
}

// ------------------------------------------------------------------ 1) LISTA
async function atualizarLista() {
  const antiga = fs.existsSync(LISTA) ? fs.readFileSync(LISTA, 'utf8').split(/\r?\n/).map((l) => l.trim()).filter(Boolean) : [];
  if (!fs.existsSync(BACKUP_LISTA)) fs.writeFileSync(BACKUP_LISTA, antiga.join('\n') + '\n', 'utf8');
  const ordem = [...antiga];
  const vistos = new Set(antiga.map((u) => u.replace(/^http:/, 'https:')));

  const paginasComFalha = [];
  let totalPaginas = 0;
  let paginasLidas = 0;
  const novos = [];

  // descobre o total de páginas pela paginação
  const p1 = await pegar(`${BASE}/anime/page/1/`);
  await pausaEducada();
  if (p1.html) {
    const m = /Pagina\s+\d+\s+de\s+(\d+)/i.exec(p1.html) || /page\/(\d+)\/?["'][^>]*class=["'][^"']*arrow_pag/i.exec(p1.html);
    if (m) totalPaginas = Number(m[1]);
    const links = extrairLinksAnime(p1.html);
    paginasLidas++;
    for (const u of links) {
      if (!vistos.has(u)) {
        vistos.add(u);
        ordem.push(u);
        novos.push(u);
      }
    }
    log(`lista pagina 1: ${links.length} links | novos até agora ${novos.length} | total de páginas ${totalPaginas || '?'}`);
    fs.writeFileSync(LISTA, ordem.join('\n') + '\n', 'utf8');
  } else {
    paginasComFalha.push(1);
    anotarFalha(`${BASE}/anime/page/1/`, p1.status, 'lista pagina 1');
  }

  const limite = totalPaginas > 0 ? totalPaginas + 2 : 400;
  let vaziasSeguidas = 0;
  for (let pagina = 2; pagina <= limite; pagina++) {
    if (totalPaginas > 0 && pagina > totalPaginas) {
      // confere uma página além da última informada, só para garantir
      if (pagina > totalPaginas + 1) break;
    }
    const r = await pegar(`${BASE}/anime/page/${pagina}/`);
    if (!r.html) {
      if (r.status === 404 || r.status === 410) {
        if (totalPaginas === 0) break;
        continue;
      }
      paginasComFalha.push(pagina);
      anotarFalha(`${BASE}/anime/page/${pagina}/`, r.status, 'lista pagina');
      await pausaEducada();
      continue;
    }
    paginasLidas++;
    const links = extrairLinksAnime(r.html);
    if (!links.length) {
      vaziasSeguidas++;
      if (totalPaginas === 0 ? vaziasSeguidas >= 2 : pagina >= totalPaginas) {
        await pausaEducada();
        if (vaziasSeguidas >= 2) break;
        continue;
      }
    } else {
      vaziasSeguidas = 0;
    }
    let add = 0;
    for (const u of links) {
      if (!vistos.has(u)) {
        vistos.add(u);
        ordem.push(u);
        novos.push(u);
        add++;
      }
    }
    if (pagina % 1 === 0 && (add > 0 || pagina % 10 === 0 || pagina >= totalPaginas - 1)) {
      log(`lista pagina ${pagina}: ${links.length} links, +${add} novos | total ${ordem.length}`);
    }
    if (add > 0 || pagina % 10 === 0) fs.writeFileSync(LISTA, ordem.join('\n') + '\n', 'utf8');
    await pausaEducada();
  }

  // retenta páginas que falharam
  for (const pagina of paginasComFalha) {
    log(`retentando página da lista ${pagina}...`);
    await espera(5000);
    const r = await pegar(`${BASE}/anime/page/${pagina}/`, { tentativas: 5 });
    if (!r.html) continue;
    const links = extrairLinksAnime(r.html);
    for (const u of links) {
      if (!vistos.has(u)) {
        vistos.add(u);
        ordem.push(u);
        novos.push(u);
      }
    }
  }
  fs.writeFileSync(LISTA, ordem.join('\n') + '\n', 'utf8');

  const aindaFalham = [];
  for (const pagina of paginasComFalha) {
    const r = await pegar(`${BASE}/anime/page/${pagina}/`, { tentativas: 2, aceitar404: true });
    await pausaEducada();
    if (!r.html) aindaFalham.push(pagina);
    else {
      for (const u of extrairLinksAnime(r.html)) {
        if (!vistos.has(u)) {
          vistos.add(u);
          ordem.push(u);
          novos.push(u);
        }
      }
    }
  }
  fs.writeFileSync(LISTA, ordem.join('\n') + '\n', 'utf8');

  const resumo = {
    antigos: antiga.length,
    total: ordem.length,
    novos: novos.length,
    paginasInformadas: totalPaginas,
    paginasLidas,
    paginasComFalha: aindaFalham,
    exemplosNovos: novos.slice(0, 20),
  };
  log(`LISTA FINAL: ${ordem.length} animes (antes ${antiga.length}, novos ${novos.length}) | páginas lidas ${paginasLidas}/${totalPaginas} | falhas ${aindaFalham.length}`);
  salvarStatus({ lista: resumo });
  return resumo;
}

// ------------------------------------------------------------------ 2) DETALHES
const slugDoAnime = (url) => (String(url).split('/anime/')[1] || '').replace(/\/+$/, '');
const slugDoEpisodio = (url) => (String(url).split('/episodio/')[1] || '').replace(/\/+$/, '');

function prefixoComum(a, b) {
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  return i;
}

/** Heurística para separar episódios realmente do anime de links de "Relacionados" do coletor antigo. */
function episodioPertenceAoAnime(animeUrl, episodioUrl) {
  const a = slugDoAnime(animeUrl);
  const e = slugDoEpisodio(episodioUrl);
  if (!a || !e) return false;
  if (e === a || e.startsWith(a + '-')) return true;
  return prefixoComum(a, e) >= 6;
}

/**
 * Normaliza a lista de episódios de um anime:
 *  - família da URL do episódio = parte antes de "-episodio-" (ex.: "shy-2", "dr-stone-new-world-part-2")
 *  - corrige temporada de episódios que o site colocou no bloco errado: cada família vai
 *    para a temporada onde ela mais aparece (ex.: "shy-2-episodio-6" -> Temporada 2;
 *     "boku-no-hero-academia-7-episodio-1" -> Temporada 7; "dr-stone-new-world-part-2-episodio-7" -> Temporada 3)
 *  - remove duplicados reais (mesma temporada, mesmo número, mesma família e mesmo episódio local)
 *    preferindo o episódio do próprio anime e o que já estava no bloco certo
 *  - mantém episódios distintos que o site rotulou com o mesmo número (ex.: Dr. Stone S3 ep 18 e 19
 *    ambos com "Ep - 18"); a numeração final contínua resolve isso depois
 */
function normalizarEpisodios(animeUrl, epsInput) {
  const slug = slugDoAnime(animeUrl);
  const eps = [];
  const vistosUrl = new Set();
  (epsInput || []).forEach((e, idx) => {
    if (!e || !e.url || vistosUrl.has(e.url)) return;
    vistosUrl.add(e.url);
    const num = Number.isFinite(Number(e.n)) && Number(e.n) >= 0 ? Number(e.n) : 0;
    const temp = Number.isFinite(Number(e.temporada)) && Number(e.temporada) >= 1 ? Number(e.temporada) : 1;
    const epSlug = slugDoEpisodio(e.url);
    const mf = /^(.*)-episodio-/i.exec(epSlug);
    const familia = mf ? mf[1] : null;
    const ml = /-episodio-(\d+(?:-\d+)?)\/?$/i.exec(epSlug);
    let local = null;
    if (ml) {
      const partes = ml[1].split('-');
      local = Number(partes[0]);
      if (partes.length > 1) {
        const seg = Number(partes[1]);
        if (seg === 2) local = Number(partes[0]);          // sufixo -2 de slug duplicado do WordPress
        else if (seg >= 3) local = Number(partes[0] + '.' + partes[1]); // 7-5 -> 7.5
      }
    }
    eps.push({ n: num, temporada: temp, url: e.url, idx, reassign: false, familia, local });
  });

  // --- 1) contagem de famílias por temporada
  const votos = new Map(); // família -> Map(temporada -> qtd)
  for (const e of eps) {
    if (!e.familia) continue;
    if (!votos.has(e.familia)) votos.set(e.familia, new Map());
    const m = votos.get(e.familia);
    m.set(e.temporada, (m.get(e.temporada) || 0) + 1);
  }

  // --- 2) corrige episódio fora do bloco: só quando na mesma temporada existe OUTRO episódio
  //     com o mesmo número (colisão) e a família desse episódio pertence claramente a outra temporada
  //     (ex.: shy-2-ep6 na Temporada 1 colidindo com shy-ep6, mas shy-2 tem 5 episódios na Temporada 2)
  let porChave = new Map();
  const agrupar = () => {
    porChave = new Map();
    for (const e of eps) {
      const k = e.temporada + ':' + e.n;
      if (!porChave.has(k)) porChave.set(k, []);
      porChave.get(k).push(e);
    }
  };
  agrupar();
  for (const [, grupo] of porChave) {
    if (grupo.length < 2) continue;
    for (const e of grupo) {
      if (!e.familia) continue;
      const m = votos.get(e.familia);
      if (!m) continue;
      const atual = m.get(e.temporada) || 0;
      let melhor = null, qtd = -1;
      for (const [t, q] of m) {
        if (t !== e.temporada && (q > qtd || (q === qtd && (melhor === null || t < melhor)))) { melhor = t; qtd = q; }
      }
      if (melhor !== null && qtd >= 2 && qtd > atual) {
        e.temporada = melhor;
        e.reassign = true;
      }
    }
  }

  // --- 2b) resolve número repetido na mesma temporada usando o número da URL vizinha (ex.: ...-episodio-17 rotulado 16)
  const urlNumSimples = (url) => {
    const m = /-episodio-(\d+)\/?$/.exec(url);
    return m ? Number(m[1]) : null;
  };
  agrupar();
  for (const [, grupo] of [...porChave.entries()]) {
    if (grupo.length < 2) continue;
    for (const c of grupo) {
      const un = urlNumSimples(c.url);
      if (un === null || un === c.n) continue;
      if (Math.abs(un - c.n) > 2) continue;
      const alvoKey = c.temporada + ':' + un;
      if (porChave.has(alvoKey)) continue;
      const outros = grupo.filter((o) => o !== c);
      if (outros.some((o) => urlNumSimples(o.url) === un)) continue;
      if (outros.length && outros.every((o) => o.n === c.n)) {
        c.n = un;
        break;
      }
    }
  }
  agrupar();

  // --- 3) deduplica: só remove quando é realmente o mesmo episódio (mesma família + mesmo local),
  //     ou quando um é claramente o mesmo número com URL duplicada/errada. Episódios distintos com
  //     o mesmo rótulo (ex.: Dr. Stone parte 2 ep 7 e ep 8 ambos "Ep - 18") ficam os dois.
  const chaveDe = (e) => e.temporada + ':' + e.n;
  porChave = new Map();
  for (const e of eps) {
    if (!porChave.has(chaveDe(e))) porChave.set(chaveDe(e), []);
    porChave.get(chaveDe(e)).push(e);
  }
  const mantidos = [];
  for (const [, grupo] of porChave) {
    if (grupo.length === 1) { mantidos.push(grupo[0]); continue; }
    const ehRelacionado = (c) => {
      const epSlug = slugDoEpisodio(c.url);
      return epSlug === slug || epSlug.startsWith(slug + '-') || prefixoComum(slug, epSlug) >= 6;
    };
    let cands = grupo.filter(ehRelacionado);
    if (!cands.length) cands = grupo;
    // dentro dos relacionados, agrupa por identidade (família + local)
    const ident = new Map();
    for (const c of cands) {
      const chave = c.familia && c.local !== null ? c.familia + '|' + c.local : c.url;
      if (!ident.has(chave)) ident.set(chave, []);
      ident.get(chave).push(c);
    }
    let escolhidos = [...ident.values()].map((arr) => {
      if (arr.length === 1) return arr[0];
      return arr.sort((a, b) => (Number(a.reassign) - Number(b.reassign)) || (a.idx - b.idx))[0];
    });
    // dois candidatos no mesmo grupo com locais diferentes: se um deles tem local "perto" do número
    // e o outro tem local totalmente diferente (ex.: 1005 vs 10051), o diferente é post duplicado/errado
    if (escolhidos.length > 1) {
      const perto = escolhidos.filter((c) => c.local !== null && Math.abs(c.local - c.n) <= 2);
      const longe = escolhidos.filter((c) => c.local !== null && Math.abs(c.local - c.n) > 2);
      if (perto.length >= 1 && longe.length >= 1) {
        if (longe.length === 1 && Math.abs(longe[0].local - longe[0].n) > 10) {
          escolhidos = escolhidos.filter((c) => c !== longe[0]);
        }
      }
    }
    mantidos.push(...escolhidos);
  }

  // --- 4) ordena: temporada; dentro dela, ordem das famílias (como aparecem no site) e número local
  const ordemFamilia = new Map(); // temporada -> Map(familia -> min idx)
  for (const e of mantidos) {
    if (!e.familia) continue;
    if (!ordemFamilia.has(e.temporada)) ordemFamilia.set(e.temporada, new Map());
    const m = ordemFamilia.get(e.temporada);
    if (!m.has(e.familia) || e.idx < m.get(e.familia)) m.set(e.familia, e.idx);
  }
  const ordemDe = (e) => {
    const m = ordemFamilia.get(e.temporada);
    if (!e.familia || !m || !m.has(e.familia)) return e.idx;
    const base = m.get(e.familia);
    // se só há uma família na temporada, ordena pelo número local (ou idx se não houver)
    if (m.size === 1) return e.local !== null ? e.local : e.idx;
    return base * 10000 + (e.local !== null ? e.local : e.n);
  };
  return mantidos
    .sort((a, b) => a.temporada - b.temporada || ordemDe(a) - ordemDe(b) || a.idx - b.idx)
    .map((e) => ({ n: e.n, url: e.url, temporada: e.temporada }));
}

/**
 * Numeração final do app: t=1 para todos, episódios ordenados por e e SEM e repetido.
 * - Se os números originais já são inteiros, únicos e crescentes (ex.: One Piece 835..1180,
 *   ou anime de temporada única 1..12), mantém a numeração original.
 * - Se há repetição entre temporadas (ex.: Black Clover S1 1..170 + S2 1..12) ou especiais .5,
 *   renumera continuamente na ordem (temporada, episódio): 1..N (ou 0..N-1 se começar em 0).
 */
function numerarEpisodiosUnicos(eps) {
  const ordenados = [...eps].sort((a, b) => a.temporada - b.temporada || a.n - b.n);
  if (!ordenados.length) return [];
  let manterOriginal = true;
  for (let i = 0; i < ordenados.length; i++) {
    const n = ordenados[i].n;
    if (!Number.isInteger(n) || n < 0) { manterOriginal = false; break; }
    if (i > 0 && n <= ordenados[i - 1].n) { manterOriginal = false; break; }
  }
  if (manterOriginal) {
    return ordenados.map((e) => ({ t: 1, e: e.n, titulo: `Episódio ${e.n}`, urls: ['aocc://' + e.url] }));
  }
  const base = ordenados[0].n === 0 ? 0 : 1;
  return ordenados.map((e, i) => {
    const num = base + i;
    return { t: 1, e: num, titulo: `Episódio ${num}`, urls: ['aocc://' + e.url] };
  });
}

function lerNdjson(caminho) {
  if (!fs.existsSync(caminho)) return [];
  const out = [];
  for (const l of fs.readFileSync(caminho, 'utf8').split(/\r?\n/)) {
    if (!l.trim()) continue;
    try { out.push(JSON.parse(l)); } catch {}
  }
  return out;
}

function salvarStatus(patch) {
  let atual = {};
  try { atual = JSON.parse(fs.readFileSync(STATUS, 'utf8')); } catch {}
  const novo = { ...atual, ...patch, atualizadoEm: new Date().toISOString() };
  try { fs.writeFileSync(STATUS, JSON.stringify(novo, null, 2), 'utf8'); } catch {}
}

async function atualizarDetalhes() {
  const lista = fs.readFileSync(LISTA, 'utf8').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const antigos = new Map();
  for (const d of lerNdjson(DET_ANTIGO)) if (d.url) antigos.set(d.url, d);

  // Execução incremental retomável: cada execução completa revisita TODOS os animes da lista
  // (para achar episódios novos). Se for interrompida, ao rodar de novo continua de onde parou.
  let runState = null;
  try { runState = JSON.parse(fs.readFileSync(RUNSTATE, 'utf8')); } catch {}
  if (!runState || !runState.emAndamento || FORCAR) {
    runState = { runId: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, emAndamento: true, iniciadoEm: new Date().toISOString(), concluidoEm: null };
    if (FORCAR && fs.existsSync(DET_NOVO)) fs.copyFileSync(DET_NOVO, `${TMP}/aocc-detalhes-novo-bkp-${Date.now()}.ndjson`);
  } else {
    log(`RETOMANDO execução anterior (${runState.runId}, iniciada ${runState.iniciadoEm})`);
  }
  const runId = runState.runId;
  try { fs.writeFileSync(RUNSTATE, JSON.stringify(runState, null, 2), 'utf8'); } catch {}

  const jaNovos = new Map();
  for (const d of lerNdjson(DET_NOVO)) if (d.url) jaNovos.set(d.url, d);

  const feitosNestaExecucao = new Set([...jaNovos.values()].filter((d) => d.runId === runId).map((d) => d.url));
  const pendentes = lista.filter((u) => !feitosNestaExecucao.has(u));
  log(`DETALHES: lista ${lista.length} | já revisados nesta execução ${feitosNestaExecucao.size} | pendentes ${pendentes.length}`);
  let feitos = 0;
  const problemas = [];
  const inicio = Date.now();
  const registrarProblema = (url, motivo) => {
    const i = problemas.findIndex((x) => x.url === url);
    if (i >= 0) problemas[i] = { url, motivo };
    else problemas.push({ url, motivo });
  };
  const salvarPendencias = () => {
    try {
      fs.writeFileSync(PENDENCIAS, JSON.stringify({ atualizadoEm: new Date().toISOString(), pendencias: problemas.map((p) => ({ url: p.url, motivo: p.motivo })) }, null, 2), 'utf8');
    } catch {}
  };

  const processar = async (url) => {
    const r = await pegarDetalheCompleto(url);
    if (r.falha || !r.html) {
      const motivo = r.motivo || (r.status === 404 || r.status === 410 ? `HTTP ${r.status}` : `falha (status ${r.status})`);
      registrarProblema(url, motivo);
      anotarFalha(url, r.status, 'detalhe: ' + motivo);
      salvarPendencias();
      return false;
    }
    const reg = parseDetalhe(r.html, url);
    reg.episodios = r.episodios;
    if (!reg.titulo || (/^Animes?\b.*\bOnline$/i.test(reg.titulo) && reg.titulo.length < 30)) {
      registrarProblema(url, 'página sem título reconhecível');
      anotarFalha(url, r.status, 'página sem título reconhecível');
      salvarPendencias();
      return false;
    }
    // Une os episódios atuais da página com o que já existia (última versão ou detalhes antigos).
    const porUrl = new Map();
    for (const e of reg.episodios) {
      if (!e || !e.url) continue;
      porUrl.set(e.url, { n: e.n, url: e.url, temporada: e.temporada || 1 });
    }
    const anterior = jaNovos.get(url) || antigos.get(url);
    for (const e of anterior?.episodios || []) {
      if (!e || !e.url || porUrl.has(e.url)) continue;
      // só herda o que realmente parece ser do mesmo anime (evita links de "Relacionados" do coletor antigo)
      if (!episodioPertenceAoAnime(url, e.url)) continue;
      porUrl.set(e.url, { n: Number.isFinite(Number(e.n)) ? Number(e.n) : 0, url: e.url, temporada: Number(e.temporada) || 1 });
    }
    const eps = [...porUrl.values()].sort((a, b) => a.temporada - b.temporada || a.n - b.n);
    const registro = {
      url,
      titulo: reg.titulo,
      poster: reg.poster,
      sinopse: reg.sinopse,
      etiqueta: reg.etiqueta || undefined,
      paginasEpisodios: r.paginasLidas || 1,
      runId,
      coletadoEm: new Date().toISOString(),
      episodios: eps.map((e) => ({ n: e.n, url: e.url, temporada: e.temporada || 1 })),
    };
    fs.appendFileSync(DET_NOVO, JSON.stringify(registro) + '\n', 'utf8');
    jaNovos.set(url, registro);
    return true;
  };

  for (const url of pendentes) {
    const ok = await processar(url);
    feitos++;
    if (ok) {
      const d = jaNovos.get(url);
      const era = antigos.has(url);
      const antigo = antigos.get(url);
      const diffEps = antigo ? d.episodios.length - antigo.episodios.length : d.episodios.length;
      if (!era || diffEps !== 0 || (d.paginasEpisodios || 1) > 1) {
        log(`  ${era ? 'ATUALIZADO' : 'NOVO'} ${d.titulo.slice(0, 55)} | eps ${antigo ? antigo.episodios.length + ' -> ' : ''}${d.episodios.length}${(d.paginasEpisodios || 1) > 1 ? ` | páginas de eps ${d.paginasEpisodios}` : ''}`);
      }
    }
    if (feitos % 25 === 0 || feitos === pendentes.length) {
      const seg = Math.round((Date.now() - inicio) / 1000);
      const rest = pendentes.length - feitos;
      const etaMin = feitos > 0 ? Math.round((seg / feitos) * rest / 60) : 0;
      log(`  progresso detalhes ${feitos}/${pendentes.length} | arquivo novo ${jaNovos.size}/${lista.length} | problemas ${problemas.length} | ${seg}s | ETA ~${etaMin}min | bloqueios ${bloqueios}`);
      salvarStatus({
        detalhes: {
          totalLista: lista.length,
          feitosNestaExecucao: feitos,
          pendentes: pendentes.length,
          noArquivoNovo: jaNovos.size,
          problemas: problemas.length,
          bloqueios,
          etaMin,
          emAndamento: true,
        },
      });
      salvarPendencias();
    }
    await pausaEducada();
  }

  // retenta TODOS os problemas (inclusive 404, pode ter sido temporário) em até 2 passadas com pausa maior
  for (let passada = 1; passada <= 2; passada++) {
    if (!problemas.length) break;
    const retry = [...problemas];
    log(`retentativa ${passada}/2 de ${retry.length} URLs com problema (pausa de 10s)...`);
    await espera(10000);
    for (const p of retry) {
      const ok = await processar(p.url);
      if (ok) {
        const i = problemas.findIndex((x) => x.url === p.url);
        if (i >= 0) problemas.splice(i, 1);
        salvarPendencias();
      }
      await pausaEducada();
    }
  }

  const naoRevisados = lista.filter((u) => { const d = jaNovos.get(u); return !d || d.runId !== runId; });
  const resultados = {
    totalLista: lista.length,
    noArquivoNovo: jaNovos.size,
    revisadosNestaExecucao: lista.filter((u) => jaNovos.get(u)?.runId === runId).length,
    faltando: naoRevisados.length,
    problemas,
    bloqueios,
    emAndamento: false,
  };
  salvarPendencias();
  log(`DETALHES FIM: revisados nesta execução ${resultados.revisadosNestaExecucao}/${lista.length} | faltando ${resultados.faltando} | problemas ${problemas.length} | bloqueios ${bloqueios}`);
  salvarStatus({ detalhes: resultados });

  // compacta o arquivo de detalhes (1 registro mais recente por anime, sem runId)
  try {
    const finais = [];
    const vistos = new Set();
    for (const u of lista) {
      const d = jaNovos.get(u);
      if (d) { const { runId: _r, ...resto } = d; finais.push(resto); vistos.add(u); }
    }
    for (const [u, d] of jaNovos) {
      if (!vistos.has(u)) { const { runId: _r, ...resto } = d; finais.push(resto); }
    }
    fs.writeFileSync(DET_NOVO, finais.map((d) => JSON.stringify(d)).join('\n') + '\n', 'utf8');
  } catch (e) {
    log('aviso: não compactou detalhes:', e.message);
  }
  runState.emAndamento = false;
  runState.concluidoEm = new Date().toISOString();
  try { fs.writeFileSync(RUNSTATE, JSON.stringify(runState, null, 2), 'utf8'); } catch {}
  return resultados;
}

// ------------------------------------------------------------------ 3) MONTAR VOD + RELATÓRIO
function montarVod() {
  const lista = fs.existsSync(LISTA) ? fs.readFileSync(LISTA, 'utf8').split(/\r?\n/).map((l) => l.trim()).filter(Boolean) : [];
  const antigos = new Map();
  for (const d of lerNdjson(DET_ANTIGO)) if (d.url) antigos.set(d.url, d);
  const novos = new Map();
  for (const d of lerNdjson(DET_NOVO)) if (d.url) novos.set(d.url, d);
  const mapaGenero = fs.existsSync(GENEROS) ? JSON.parse(fs.readFileSync(GENEROS, 'utf8')) : {};

  const vistos = new Set();
  const urls = [];
  for (const u of lista) if (!vistos.has(u)) { vistos.add(u); urls.push(u); }
  for (const u of antigos.keys()) if (!vistos.has(u)) { vistos.add(u); urls.push(u); }
  for (const u of novos.keys()) if (!vistos.has(u)) { vistos.add(u); urls.push(u); }

  const vod = [];
  const detalhesFinais = [];
  const idsUsados = new Set();
  const avisos = [];
  let usaramNovo = 0, usaramAntigo = 0, semDetalhe = 0, semEpisodios = 0;
  let duplicadosMesmaTemporadaRemovidos = 0;
  let animesComDuplicadosRemovidos = 0;
  const novosAnimes = [];
  const animesComMaisEps = [];
  const animesComMenosEps = []; // só ficaria se algum episódio antigo sumisse de vez (não deve ocorrer: unimos)
  const animesAntigosGanharam = [];
  const animesSumidos = []; // animes antigos ausentes do vod final (não deve ocorrer)
  let epsNovosTotal = 0;
  let epsNovosEmAntigos = 0;

  for (const url of urls) {
    const novo = novos.get(url);
    const antigo = antigos.get(url);
    if (!novo && !antigo) { semDetalhe++; avisos.push({ url, aviso: 'sem detalhes' }); continue; }
    if (novo) usaramNovo++; else usaramAntigo++;

    const titulo = (novo?.titulo || antigo?.titulo || '').trim();
    if (!titulo) { semDetalhe++; avisos.push({ url, aviso: 'sem título' }); continue; }

    const slug = url.replace(/\/anime\//, '').replace(/\/$/, '').slice(0, 60);
    let id = 'aocc-' + slug;
    if (idsUsados.has(id)) {
      let k = 2;
      while (idsUsados.has(`${id}-${k}`)) k++;
      id = `${id}-${k}`;
    }
    idsUsados.add(id);

    let etiqueta = 'Anime';
    const g = mapaGenero[url];
    if (g === 'dublado') etiqueta = 'Dublado';
    else if (g === 'legendado') etiqueta = 'Legendado';
    else if (novo?.etiqueta === 'Dublado' || novo?.etiqueta === 'Legendado') etiqueta = novo.etiqueta;

    // Usa o registro novo (que na coleta já foi unido ao antigo com filtro de episódios do próprio anime);
    // só cai para os detalhes antigos se o anime não tiver sido detalhado com sucesso nesta atualização.
    const epsBrutos = [];
    const vistosUrl = new Set();
    const fonteEps = novo ? (novo.episodios || []) : (antigo?.episodios || []);
    for (const e of fonteEps) {
      if (!e || !e.url || vistosUrl.has(e.url)) continue;
      vistosUrl.add(e.url);
      epsBrutos.push(e);
    }

    // Normaliza temporada/número (corrige blocos trocados no site e duplicados) e numera sem repetir e
    const epsNormalizados = normalizarEpisodios(url, epsBrutos);
    const removidosDup = epsBrutos.length - epsNormalizados.length;
    if (removidosDup > 0) {
      duplicadosMesmaTemporadaRemovidos += removidosDup;
      animesComDuplicadosRemovidos++;
    }
    const epsFinal = numerarEpisodiosUnicos(epsNormalizados);

    if (!epsFinal.length) {
      semEpisodios++;
      avisos.push({ url, titulo, aviso: 'sem episódios' });
      if (antigo) animesSumidos.push({ url, titulo });
      continue;
    }

    const poster = novo?.poster || antigo?.poster || '';
    vod.push({
      id,
      tipo: 'anime',
      titulo,
      ano: 0,
      generos: [etiqueta],
      sinopse: novo?.sinopse || antigo?.sinopse || '',
      poster,
      backdrop: poster,
      urls: [],
      episodios: epsFinal,
    });
    detalhesFinais.push({
      id,
      url,
      titulo,
      poster,
      sinopse: novo?.sinopse || antigo?.sinopse || '',
      ...(novo?.etiqueta ? { etiqueta: novo.etiqueta } : {}),
      episodios: epsFinal.map((e) => ({ n: e.e, url: e.urls[0].slice(7), temporada: 1 })),
    });

    if (!antigo) {
      novosAnimes.push({ url, id, titulo, episodios: epsFinal.length, etiqueta });
      epsNovosTotal += epsFinal.length;
    } else {
      const antesUrls = new Set((antigo.episodios || []).map((e) => e.url));
      const agoraUrls = new Set(epsFinal.map((e) => e.urls[0].slice(7)));
      const adicionadosUrls = [...agoraUrls].filter((u) => !antesUrls.has(u));
      const removidosUrls = [...antesUrls].filter((u) => !agoraUrls.has(u));
      const add = adicionadosUrls.length;
      epsNovosEmAntigos += add;
      epsNovosTotal += add;
      if (add > 0) {
        const item = {
          url,
          titulo,
          antes: antesUrls.size,
          agora: epsFinal.length,
          adicionados: add,
          exemplos: adicionadosUrls.slice(0, 5),
        };
        animesComMaisEps.push(item);
        animesAntigosGanharam.push(item);
      }
      if (removidosUrls.length > 0) {
        animesComMenosEps.push({ url, titulo, antes: antesUrls.size, agora: epsFinal.length, removidos: removidosUrls.length, exemplos: removidosUrls.slice(0, 5) });
      }
    }
  }

  // backup do vod antigo antes de sobrescrever
  if (fs.existsSync(SAIDA) && !fs.existsSync(BACKUP_VOD)) fs.copyFileSync(SAIDA, BACKUP_VOD);
  const antigoVod = fs.existsSync(BACKUP_VOD) ? lerNdjson(BACKUP_VOD) : [];
  const conteudoVod = Buffer.from(vod.map((v) => JSON.stringify(v)).join('\n') + '\n', 'utf8');
  fs.writeFileSync(SAIDA, conteudoVod);

  const totalEps = vod.reduce((s, v) => s + v.episodios.length, 0);
  const antigosEps = antigoVod.reduce((s, v) => s + (v.episodios || []).length, 0);
  const idsDuplicados = Object.entries(vod.reduce((acc, v) => { (acc[v.id] ??= []).push(v.titulo); return acc; }, {})).filter(([, ts]) => ts.length > 1);
  const top20 = [...animesAntigosGanharam].sort((a, b) => b.adicionados - a.adicionados || b.agora - a.agora).slice(0, 20);
  const aindaDuplicados = vod.filter((v) => new Set(v.episodios.map((e) => e.e)).size !== v.episodios.length).length;

  // manifest com versão UTC + contagens + sha256 do aocc-vod.ndjson
  const versao = new Date().toISOString();
  const sha256 = crypto.createHash('sha256').update(conteudoVod).digest('hex');
  const manifest = { version: versao, count: vod.length, episodes: totalEps, sha256 };
  fs.writeFileSync(MANIFEST, JSON.stringify(manifest, null, 2) + '\n', 'utf8');

  // regrava os detalhes novos já normalizados (1 registro por anime, episódios finais sem duplicar)
  if (fs.existsSync(DET_NOVO)) {
    const bkp = `${TMP}/aocc-detalhes-novo-bruto.ndjson`;
    if (!fs.existsSync(bkp)) fs.copyFileSync(DET_NOVO, bkp);
  }
  fs.writeFileSync(DET_NOVO, detalhesFinais.map((d) => JSON.stringify(d)).join('\n') + '\n', 'utf8');

  const relatorio = {
    geradoEm: versao,
    manifest,
    lista: {
      total: lista.length,
      antigos: antigoVod.length,
      novosNaLista: lista.filter((u) => !antigos.has(u)).length,
    },
    detalhes: {
      antigos: antigos.size,
      novos: novos.size,
      usaramNovo,
      usaramAntigo,
      semDetalhe,
      semEpisodios,
    },
    vod: {
      total: vod.length,
      totalEpisodios: totalEps,
      antigoTotal: antigoVod.length,
      antigoEpisodios: antigosEps,
      diferencaEpisodios: totalEps - antigosEps,
      animesNovos: novosAnimes.length,
      episodiosDeAnimesNovos: epsNovosTotal - epsNovosEmAntigos,
      animesAntigosQueGanharamEpisodios: animesAntigosGanharam.length,
      episodiosAdicionadosAosAntigos: epsNovosEmAntigos,
      animesAntigosComMenosEps: animesComMenosEps.length,
      animesAntigosComDuplicadosRemovidos: animesComDuplicadosRemovidos,
      episodiosDuplicadosMesmaTemporadaRemovidos: duplicadosMesmaTemporadaRemovidos,
      animesAindaComDuplicadosPorTemporada: aindaDuplicados,
      animesComE_Repetido: aindaDuplicados,
      idsDuplicados,
    },
    top20Ganhos: top20,
    todosGanhos: animesAntigosGanharam.sort((a, b) => b.adicionados - a.adicionados),
    novosAnimes: novosAnimes.sort((a, b) => b.episodios - a.episodios),
    animesComMenosEps,
    animesSumidos,
    avisos,
  };
  fs.writeFileSync(RELATORIO, JSON.stringify(relatorio, null, 2), 'utf8');

  log(`\nVOD GERADO: ${vod.length} animes | ${totalEps} episódios (antes ${antigoVod.length} animes / ${antigosEps} eps)`);
  log(`  antigos que ganharam episódios: ${animesAntigosGanharam.length} | episódios adicionados aos antigos: ${epsNovosEmAntigos}`);
  log(`  animes novos: ${novosAnimes.length} | episódios de animes novos: ${epsNovosTotal - epsNovosEmAntigos}`);
  log(`  detalhes: novos usados ${usaramNovo}, antigos usados ${usaramAntigo}, sem detalhe ${semDetalhe}, sem episódios ${semEpisodios}`);
  log(`  episódios descartados por duplicidade: ${duplicadosMesmaTemporadaRemovidos} | animes ainda com e duplicado: ${aindaDuplicados}`);
  log(`  IDs duplicados: ${idsDuplicados.length}`);
  log(`  arquivo: ${SAIDA} (${(fs.statSync(SAIDA).size / 1048576).toFixed(2)} MB) | relatório: ${RELATORIO}`);
  log(`  manifest: ${MANIFEST} | version ${versao} | sha256 ${sha256}`);
  return relatorio;
}

// ------------------------------------------------------------------ main
if (modo === 'teste') {
  if (!argUrl) { console.error('informe a URL'); process.exit(1); }
  const r = await pegar(argUrl, { tentativas: 2 });
  if (!r.html) { console.error('falhou', r.status); process.exit(1); }
  const d = parseDetalhe(r.html, argUrl);
  console.log(JSON.stringify({ titulo: d.titulo, poster: d.poster, sinopse: d.sinopse, etiqueta: d.etiqueta, temporadas: [...new Set(d.episodios.map((e) => e.temporada))], total: d.episodios.length, primeiros: d.episodios.slice(0, 5), ultimos: d.episodios.slice(-3) }, null, 2));
  process.exit(0);
}

if (modo === 'lista') {
  await atualizarLista();
} else if (modo === 'detalhes') {
  await atualizarDetalhes();
} else if (modo === 'montar') {
  montarVod();
} else {
  await atualizarLista();
  await atualizarDetalhes();
  montarVod();
}

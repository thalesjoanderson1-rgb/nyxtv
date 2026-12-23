/**
 * Confere o resultado da atualização do catálogo animesonlinecc:
 *  - data/aocc-vod.ndjson: uma linha JSON por anime, id estável aocc-..., tipo anime
 *  - nenhum anime sem episódios
 *  - cada episódio com exatamente 1 URL aocc://...
 *  - episódios ordenados por e e SEM e repetido (e inteiro)
 *  - data/aocc-detalhes-novo.ndjson: 1 registro por anime, episódios iguais aos do vod
 *  - data/aocc-manifest.json: version/count/episodes/sha256 conferem com o aocc-vod.ndjson
 *  - comparação com o backup antigo (se existir em tmp)
 *
 *   node tools/aocc-verificar.mjs
 */
import fs from 'node:fs';
import crypto from 'node:crypto';

const DIR = process.env.AOCC_DIR || 'D:/NyxTV-Projeto/data';
const TMP = process.env.AOCC_TMP || 'C:/Users/Thales/AppData/Local/Temp/opencode';
const ler = (p) => (fs.existsSync(p) ? fs.readFileSync(p, 'utf8').split(/\r?\n/) : []);

const linhas = ler(`${DIR}/aocc-vod.ndjson`).filter((l) => l.trim());
let animes = 0, eps = 0;
const erros = [];
const ids = new Map();
const vistos = [];

for (let i = 0; i < linhas.length; i++) {
  let o;
  try { o = JSON.parse(linhas[i]); } catch (e) { erros.push(`linha ${i + 1}: JSON inválido (${e.message})`); continue; }
  animes++;
  vistos.push(o);
  if (!o.id || !String(o.id).startsWith('aocc-')) erros.push(`linha ${i + 1}: id inválido`);
  if (!o.titulo) erros.push(`linha ${i + 1} (${o.id}): sem título`);
  if (o.tipo !== 'anime') erros.push(`linha ${i + 1} (${o.id}): tipo != anime`);
  if (!Array.isArray(o.generos) || !o.generos.length) erros.push(`linha ${i + 1} (${o.id}): sem generos`);
  if (!Array.isArray(o.urls)) erros.push(`linha ${i + 1} (${o.id}): urls ausente`);
  if (!Array.isArray(o.episodios) || o.episodios.length === 0) { erros.push(`linha ${i + 1} (${o.id}): sem episódios`); continue; }
  if (ids.has(o.id)) erros.push(`id duplicado: ${o.id}`);
  ids.set(o.id, (ids.get(o.id) || 0) + 1);
  let prev = null;
  let prevKey = null;
  const chaves = new Set();
  for (const e of o.episodios) {
    eps++;
    if (typeof e.t !== 'number' || typeof e.e !== 'number' || !Number.isFinite(e.e)) erros.push(`${o.id}: episódio com t/e inválido`);
    if (!Number.isInteger(e.e)) erros.push(`${o.id}: e não inteiro (${e.e})`);
    if (e.e < 0) erros.push(`${o.id}: e negativo`);
    const chave = String(e.e);
    if (chaves.has(chave)) erros.push(`${o.id}: e duplicado ${chave}`);
    chaves.add(chave);
    if (prev !== null && e.e <= prev) erros.push(`${o.id}: episódios fora de ordem/iguais (${prev} -> ${e.e})`);
    prev = e.e;
    if (typeof e.titulo !== 'string' || !e.titulo) erros.push(`${o.id}: episódio sem título`);
    if (!Array.isArray(e.urls) || e.urls.length !== 1 || typeof e.urls[0] !== 'string' || !e.urls[0].startsWith('aocc://https://animesonlinecc.to/episodio/')) {
      erros.push(`${o.id}: episódio e=${e.e} deve ter exatamente 1 url aocc://... (tem ${Array.isArray(e.urls) ? e.urls.length : 'nada'})`);
    }
    if (e.titulo !== `Episódio ${e.e}`) erros.push(`${o.id}: título do episódio ${e.e} inesperado: ${e.titulo}`);
    prevKey = chave;
  }
}

// manifest
let manifest = null;
try { manifest = JSON.parse(fs.readFileSync(`${DIR}/aocc-manifest.json`, 'utf8')); } catch (e) { erros.push('aocc-manifest.json ausente/inválido: ' + e.message); }
const bytesVod = fs.readFileSync(`${DIR}/aocc-vod.ndjson`);
const sha = crypto.createHash('sha256').update(bytesVod).digest('hex');
if (manifest) {
  if (manifest.count !== animes) erros.push(`manifest.count ${manifest.count} != ${animes}`);
  if (manifest.episodes !== eps) erros.push(`manifest.episodes ${manifest.episodes} != ${eps}`);
  if (manifest.sha256 !== sha) erros.push(`manifest.sha256 ${manifest.sha256} != ${sha}`);
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/.test(manifest.version || '')) erros.push(`manifest.version inválido: ${manifest.version}`);
  if (!/^[0-9a-f]{64}$/.test(manifest.sha256 || '')) erros.push('manifest.sha256 não está em minúsculo/64 hex');
}

// detalhes novos
const detLinhas = ler(`${DIR}/aocc-detalhes-novo.ndjson`).filter((l) => l.trim());
let detAnimes = 0, detEps = 0;
const detUrls = new Set();
const detPorId = new Map();
for (let i = 0; i < detLinhas.length; i++) {
  let d;
  try { d = JSON.parse(detLinhas[i]); } catch (e) { erros.push(`detalhes linha ${i + 1}: JSON inválido`); continue; }
  detAnimes++;
  if (detUrls.has(d.url)) erros.push(`detalhes: url repetida ${d.url}`);
  detUrls.add(d.url);
  const ch = new Set();
  let prev = null;
  for (const e of d.episodios || []) {
    detEps++;
    if (ch.has(e.n)) erros.push(`detalhes ${d.url}: n duplicado ${e.n}`);
    ch.add(e.n);
    if (prev !== null && e.n <= prev) erros.push(`detalhes ${d.url}: fora de ordem`);
    prev = e.n;
    if (!String(e.url || '').startsWith('https://animesonlinecc.to/episodio/')) erros.push(`detalhes ${d.url}: url inválida`);
  }
  const slug = d.url.replace(/\/anime\//, '').replace(/\/$/, '').slice(0, 60);
  const chaveDet = d.id || 'aocc-' + slug;
  detPorId.set(chaveDet, d);
}
for (const v of vistos) {
  const d = detPorId.get(v.id);
  if (!d) { erros.push(`detalhes: sem registro para ${v.id}`); continue; }
  if (d.episodios.length !== v.episodios.length) { erros.push(`detalhes/vod: contagem diferente em ${v.id}`); continue; }
  for (let j = 0; j < d.episodios.length; j++) {
    if (d.episodios[j].n !== v.episodios[j].e || 'aocc://' + d.episodios[j].url !== v.episodios[j].urls[0]) { erros.push(`detalhes/vod: episódio diferente em ${v.id} pos ${j}`); break; }
  }
}

// comparação com backup antigo
const backup = `${TMP}/aocc-vod-antigo.ndjson`;
const antigos = ler(backup).filter((l) => l.trim()).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
const oldEps = antigos.reduce((s, v) => s + (v.episodios || []).length, 0);
// mapa por id com fila (há 1 id antigo duplicado: Re:Zero)
const porId = new Map();
for (let i = 0; i < vistos.length; i++) {
  if (!porId.has(vistos[i].id)) porId.set(vistos[i].id, []);
  porId.get(vistos[i].id).push(vistos[i]);
}
let antigosGanharam = 0, epsAdd = 0, antigosSumiram = 0;
const ganhos = [];
const porTitulo = new Map(vistos.map((v) => [v.titulo, v]));
const jaCasados = new Set();
for (const a of antigos) {
  let n = null;
  const porNome = porTitulo.get(a.titulo);
  if (porNome && !jaCasados.has(porNome.id)) n = porNome;
  if (!n) {
    const fila = porId.get(a.id);
    if (fila && fila.length === 1 && !jaCasados.has(fila[0].id)) n = fila[0];
    else if (fila && fila.length > 1) {
      const antes = new Set((a.episodios || []).map((e) => (e.urls && e.urls[0]) || ''));
      const achado = fila.find((v) => !jaCasados.has(v.id) && v.episodios.some((e) => antes.has(e.urls[0])));
      if (achado) n = achado;
    }
  }
  if (n) jaCasados.add(n.id);
  if (!n) { antigosSumiram++; continue; }
  const antes = new Set((a.episodios || []).map((e) => (e.urls && e.urls[0]) || ''));
  const add = (n.episodios || []).filter((e) => !antes.has(e.urls[0])).length;
  if (add > 0) { antigosGanharam++; epsAdd += add; ganhos.push({ titulo: a.titulo, antes: (a.episodios || []).length, agora: n.episodios.length, adicionados: add }); }
}
ganhos.sort((x, y) => y.adicionados - x.adicionados);

console.log('VOD: animes', animes, '| ids únicos', ids.size, '| episódios', eps, '| sha256', sha);
console.log('DETALHES: registros', detAnimes, '| episódios', detEps);
console.log('MANIFEST:', manifest);
console.log('ERROS:', erros.length);
for (const e of erros.slice(0, 30)) console.log('  -', e);
if (antigos.length) {
  console.log(`COMPARAÇÃO backup: ${antigos.length} animes / ${oldEps} eps -> ${animes} animes / ${eps} eps`);
  console.log(`  antigos que ganharam episódios: ${antigosGanharam} | episódios adicionados aos antigos: ${epsAdd} | sem correspondência: ${antigosSumiram}`);
  console.log('  top 10 ganhos:', ganhos.slice(0, 10));
}
process.exit(erros.length ? 1 : 0);

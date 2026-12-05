// Prezzi di ETF e azioni: legge l'elenco dei codici pubblicato dall'app e scrive prezzi.json.
// L'app pubblica i codici (ticker o ISIN, senza quantita') in una segnalazione intitolata "titoli".
// Si accetta solo se l'autore e' il proprietario del repository.
// Prova senza scrivere nulla: TITOLI="VWCE.DE,IE00B4L5Y983" node automazione/prezzi.js
'use strict';
const fs = require('fs');
const path = require('path');

const F_OUT = path.join(__dirname, '..', 'prezzi.json');
const UA = 'Mozilla/5.0 (Linux; Android 15; SM-S938B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0 Mobile Safari/537.36';
const ISIN = /^[A-Z]{2}[A-Z0-9]{9}[0-9]$/;
const CODICE = /^[A-Z0-9][A-Z0-9.\-=^]{0,19}$/;
// Borse preferite quando si cerca un ISIN: Xetra, Milano, Amsterdam, Parigi, Francoforte, Stoccarda
const BORSE = ['.DE', '.MI', '.AS', '.PA', '.F', '.SG'];

function pulisciCodici(arr) {
  const out = [];
  (Array.isArray(arr) ? arr : []).forEach(x => {
    const c = String(x || '').trim().toUpperCase();
    if (CODICE.test(c) && out.indexOf(c) < 0) out.push(c);
  });
  return out.slice(0, 40);
}
function codiciDaTesto(body) {
  const m = /\[[\s\S]*?\]/.exec(String(body || ''));
  if (!m) return [];
  try { return pulisciCodici(JSON.parse(m[0])); } catch (e) { return []; }
}
function scegliSimbolo(quotes) {
  const L = (quotes || []).filter(q => q && q.symbol && /ETF|EQUITY|MUTUALFUND/i.test(q.quoteType || 'EQUITY'));
  for (const b of BORSE) { const q = L.find(x => x.symbol.toUpperCase().endsWith(b)); if (q) return q.symbol; }
  return L.length ? L[0].symbol : null;
}
// prezzo nella valuta originale -> euro. cambio = quante unita' della valuta per 1 euro
function inEuro(prezzo, valuta, cambio) {
  if (!(prezzo > 0)) return null;
  if (valuta === 'EUR') return prezzo;
  if (valuta === 'GBp' || valuta === 'GBX') { prezzo = prezzo / 100; valuta = 'GBP'; }
  return cambio > 0 ? prezzo / cambio : null;
}
const r4 = v => Math.round(v * 10000) / 10000;

async function leggiJson(url) {
  let ultimo;
  for (let giro = 0; giro < 3; giro++) {
    try {
      const r = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(20000) });
      if (r.ok) return await r.json();
      ultimo = new Error('codice ' + r.status);
    } catch (e) { ultimo = e; }
    await new Promise(ok => setTimeout(ok, 3000 * (giro + 1)));
  }
  throw ultimo;
}
async function quotazione(simbolo) {
  const q = encodeURIComponent(simbolo);
  let j;
  try { j = await leggiJson('https://query1.finance.yahoo.com/v8/finance/chart/' + q + '?range=5d&interval=1d'); }
  catch (e) { j = await leggiJson('https://query2.finance.yahoo.com/v8/finance/chart/' + q + '?range=5d&interval=1d'); }
  const m = j && j.chart && j.chart.result && j.chart.result[0] && j.chart.result[0].meta;
  if (!m || !(m.regularMarketPrice > 0)) throw new Error('prezzo assente');
  return m;
}
async function risolvi(codice) {
  if (!ISIN.test(codice)) return codice;
  const j = await leggiJson('https://query2.finance.yahoo.com/v1/finance/search?q=' + codice + '&quotesCount=10&newsCount=0');
  const s = scegliSimbolo(j && j.quotes);
  if (!s) throw new Error('ISIN non trovato');
  return s;
}

async function codiciDaGitHub() {
  const repo = process.env.GITHUB_REPOSITORY, tok = process.env.GITHUB_TOKEN;
  if (!repo || !tok) return null;
  const r = await fetch('https://api.github.com/repos/' + repo + '/issues?state=all&sort=created&direction=desc&per_page=30', {
    headers: { Authorization: 'Bearer ' + tok, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' }, signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error('Segnalazioni non lette (codice ' + r.status + ')');
  const owner = repo.split('/')[0].toLowerCase();
  for (const i of await r.json()) {
    if (i.pull_request || !/^titoli/i.test(i.title || '') || String((i.user || {}).login).toLowerCase() !== owner) continue;
    return codiciDaTesto(i.body);
  }
  return [];
}

async function main() {
  const prova = process.env.TITOLI != null && process.env.TITOLI !== '';
  const codici = prova ? pulisciCodici(process.env.TITOLI.split(',')) : await codiciDaGitHub();
  if (codici == null) { console.log('Manca GITHUB_TOKEN: niente da fare.'); return; }
  console.log('Codici: ' + (codici.join(', ') || 'nessuno'));
  let prima = {};
  try { prima = JSON.parse(fs.readFileSync(F_OUT, 'utf8')).prezzi || {}; } catch (e) { /* primo giro */ }
  const prezzi = {}, errori = [], cambi = {};
  for (const c of codici) {
    try {
      const simbolo = await risolvi(c);
      const m = await quotazione(simbolo);
      const val = m.currency || 'EUR';
      const base = (val === 'GBp' || val === 'GBX') ? 'GBP' : val;
      if (base !== 'EUR' && !(base in cambi)) {
        try { cambi[base] = (await quotazione('EUR' + base + '=X')).regularMarketPrice; } catch (e) { cambi[base] = null; }
      }
      const eur = inEuro(m.regularMarketPrice, val, cambi[base]);
      if (!(eur > 0)) throw new Error('cambio ' + val + ' non disponibile');
      const ieri = inEuro(m.chartPreviousClose, val, cambi[base]);
      prezzi[c] = { simbolo: simbolo, nome: m.longName || m.shortName || simbolo, eur: r4(eur), ieri: ieri ? r4(ieri) : null,
        valuta: val, orig: m.regularMarketPrice, borsa: m.fullExchangeName || m.exchangeName || '',
        quando: m.regularMarketTime ? new Date(m.regularMarketTime * 1000).toISOString() : new Date().toISOString() };
      console.log(c + ' -> ' + simbolo + ': ' + prezzi[c].eur + ' EUR');
    } catch (e) {
      console.log(c + ': ' + e.message);
      errori.push(c);
      // se una lettura fallisce si tiene l'ultimo prezzo buono, segnato come vecchio
      if (prima[c]) prezzi[c] = Object.assign({}, prima[c], { vecchio: true });
    }
    await new Promise(ok => setTimeout(ok, 1200));
  }
  const out = { aggiornato: new Date().toISOString(), fonte: 'Yahoo Finance', prezzi: prezzi, errori: errori };
  if (prova) { console.log(JSON.stringify(out, null, 1)); return; }
  const firma = o => JSON.stringify(Object.keys(o).sort().map(k => [k, o[k].eur, o[k].vecchio || false]));
  if (firma(prezzi) === firma(prima) && Object.keys(prima).length) { console.log('Prezzi invariati: file non toccato.'); return; }
  fs.writeFileSync(F_OUT, JSON.stringify(out, null, 1) + '\n');
  if (codici.length && errori.length === codici.length) { console.log('Nessun prezzo letto.'); process.exitCode = 1; }
}

if (require.main === module) main().catch(e => { console.log(e.message); process.exitCode = 1; });
module.exports = { pulisciCodici, codiciDaTesto, scegliSimbolo, inEuro };

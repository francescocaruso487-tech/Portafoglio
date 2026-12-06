// Test dell'app nel browser, come su un telefono (Samsung S25 Ultra, 412x915).
// Uso: node tests/app.test.js   (serve playwright con chromium; CHROME=/percorso/chrome per usare un browser gia' installato)
// I dati sono creati qui dentro solo per il test: l'app pubblicata resta senza dati d'esempio.
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(__dirname, 'screenshots');
const TIPI = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png' };

function server() {
  return new Promise(ok => {
    const s = http.createServer((q, r) => {
      const f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0]).replace(/^\/+/, '') || 'index.html');
      if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); }
      r.writeHead(200, { 'Content-Type': TIPI[path.extname(f)] || 'application/octet-stream' });
      fs.createReadStream(f).pipe(r);
    }).listen(0, '127.0.0.1', () => ok(s));
  });
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const srv = await server();
  const base = 'http://127.0.0.1:' + srv.address().port + '/';
  const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
  const ctx = await browser.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'it-IT', timezoneId: 'Europe/Rome', acceptDownloads: true });
  const errori = [];
  await ctx.route(/^https:\/\//, r => {
    const u = r.request().url();
    if (u.includes('raw.githubusercontent.com') && u.includes('offerte.json')) return r.fulfill({ path: path.join(ROOT, 'offerte.json') });
    if (u.includes('coingecko')) return r.fulfill({ json: { bitcoin: { eur: 80000 } } });
    return r.fulfill({ status: 404, body: '' });
  });
  const pg = await ctx.newPage();
  pg.on('pageerror', e => errori.push(e.message));
  const passo = async (nome, fn) => { await fn(); console.log('ok  ' + nome); };
  const scatta = n => pg.screenshot({ path: path.join(OUT, n + '.png'), fullPage: true });
  const stato = () => pg.evaluate(() => JSON.parse(localStorage.getItem('portafoglio_v1') || 'null'));
  const tab = async n => { await pg.click('#nav button:nth-child(' + n + ')'); await pg.waitForTimeout(250); };

  await passo('si apre vuota, con la versione in alto', async () => {
    await pg.goto(base + 'index.html');
    await pg.waitForSelector('#main .card');
    assert.match(await pg.textContent('#ver'), /^v\d+(\.\d+)+ · /);
    assert.match(await pg.textContent('#main'), /Ancora nessuna posizione/);
    await scatta('01-vuota');
  });

  await passo('aggiungo posizioni dal modulo', async () => {
    const nuova = async (nome, tipo, cap, tasso, piatt, extra) => {
      await pg.click('#main >> text=Aggiungi la prima').catch(() => pg.click('#fab'));
      await pg.waitForSelector('#f_nome');
      await pg.fill('#f_nome', nome); await pg.selectOption('#f_piatt', piatt); await pg.selectOption('#f_tipo', tipo);
      await pg.fill('#f_cap', String(cap)); await pg.fill('#f_tasso', String(tasso));
      if (extra) await extra();
      await pg.click('#modal >> text=Salva'); await pg.waitForTimeout(200);
    };
    await nuova('Cash', 'conto', 3000, 2.5, 'Trade Republic');
    await nuova('Buono 4 anni', 'buono', 5000, 3, 'Poste Italiane', () => pg.fill('#f_scad', '2030-01-01'));
    await nuova('Bitcoin', 'cripto', 500, 0, 'Crypto.com', async () => { await pg.fill('#f_qty', '0.01'); await pg.fill('#f_cg', 'bitcoin'); });
    await pg.waitForTimeout(800);
    const s = await stato();
    assert.strictEqual(s.pos.length, 3);
    assert.strictEqual(s.pos.find(p => p.nome === 'Bitcoin').cap, 800, 'prezzo cripto automatico');
    await tab(1); await scatta('02-quadro');
  });

  await passo('X-ray e rendimento per periodo', async () => {
    assert.match(await pg.textContent('.hero'), /Controllo \d+\/\d+/);
    assert.match(await pg.textContent('#main'), /Rendimento per periodo/);
    await pg.click('.hero >> text=Controllo'); await pg.waitForSelector('#xEm');
    assert.match(await pg.textContent('#modal'), /Concentrazione su una piattaforma/);
    await scatta('03-xray');
    await pg.click('#modal >> text=Salva soglie');
  });

  await passo('modalita riservata nasconde gli importi', async () => {
    await pg.click('#risBtn'); await pg.waitForTimeout(200);
    const t = await pg.textContent('#main');
    assert.ok(!/\d\.\d{3}/.test(await pg.textContent('.hero .tot')), 'totale nascosto');
    assert.ok(t.includes('••••'));
    await scatta('04-riservata');
    await pg.click('#risBtn'); await pg.waitForTimeout(200);
    assert.match(await pg.textContent('.hero .tot'), /\d/);
  });

  await passo('spese e tasso di risparmio', async () => {
    await tab(3);
    await pg.click('text=Stipendio arrivato'); await pg.fill('#st_imp', '1800'); await pg.click('#modal >> text=Registra'); await pg.waitForTimeout(200);
    await pg.click('.acts2 >> text=+ Spesa'); await pg.fill('#s_imp', '30'); await pg.click('#modal >> text=Salva'); await pg.waitForTimeout(200);
    assert.match(await pg.textContent('.hero'), /risparmi il/);
    const s = await stato();
    assert.ok(s.flx.length >= 2, 'stipendio e spesa sono flussi, non rendimento');
    await scatta('05-spese');
  });

  await passo('riscontro dopo le azioni e scheda Da fare oggi', async () => {
    assert.ok(await pg.locator('[role=status]', { hasText: 'Spesa salvata. Oggi hai speso' }).count(), 'messaggio dopo la spesa');
    await pg.evaluate(() => { const s = JSON.parse(localStorage.getItem('portafoglio_v1')); s.pos.find(p => p.nome === 'Buono 4 anni').agg = '2026-01-01'; localStorage.setItem('portafoglio_v1', JSON.stringify(s)); });
    await pg.reload(); await pg.waitForSelector('#main .hero');
    const t = await pg.textContent('#main');
    assert.match(t, /Da fare oggi/); assert.match(t, /Aggiorna Buono 4 anni/);
    assert.ok(t.indexOf('Da fare oggi') < t.indexOf('Il tuo patrimonio'), 'la scheda sta in cima');
    await scatta('05b-da-fare-oggi');
    await pg.click('.oggi .og:has-text("Aggiorna Buono 4 anni") button');
    await pg.fill('#q_cap', '5050'); await pg.click('#modal >> text=Salva'); await pg.waitForTimeout(200);
    assert.ok(await pg.locator('[role=status]', { hasText: 'Saldo aggiornato: +50,00' }).count(), 'messaggio dopo il saldo');
    assert.ok(!/Aggiorna Buono 4 anni/.test(await pg.textContent('#main')), 'sparisce quando fatto');
    assert.strictEqual(await pg.evaluate(() => getComputedStyle(document.querySelector('.pill[onclick]'), '::after').content), '"›"');
  });

  await passo('calcolatore FIRE', async () => {
    await tab(5);
    await pg.click('text=Quando posso smettere di lavorare? >> xpath=.. >> text=Apri');
    await pg.fill('#fi_spesa', '18000'); await pg.fill('#fi_risp', '800');
    assert.match(await pg.textContent('#fiRes'), /Obiettivo/);
    assert.match(await pg.textContent('#fiRes'), /Tra \d+ ann/);
    await scatta('06-fire');
    await pg.click('#modal >> text=Annulla');
  });

  await passo('export per Ghostfolio', async () => {
    await tab(6);
    const [dl] = await Promise.all([pg.waitForEvent('download'), pg.click('text=Esporta per Ghostfolio')]);
    const j = JSON.parse(fs.readFileSync(await dl.path(), 'utf8'));
    assert.ok(j.accounts.length >= 3 && Array.isArray(j.activities));
    const btc = j.activities.find(a => a.symbol === 'bitcoin');
    assert.strictEqual(btc.dataSource, 'COINGECKO'); assert.strictEqual(btc.quantity, 0.01);
    assert.ok(j.activities.every(a => a.type === 'BUY' && a.currency === 'EUR' && /^\d{4}-\d\d-\d\dT/.test(a.date)));
    assert.ok(j.assetProfiles.some(a => a.dataSource === 'MANUAL'));
  });

  await passo('tema vetro scuro e oro', async () => {
    await pg.click('text=Vetro scuro e oro'); await tab(1); await pg.waitForTimeout(300);
    await scatta('07-quadro-oro');
    await pg.click('#main >> text=Vetro scuro e oro').catch(() => {});
  });

  await passo('funziona offline', async () => {
    await pg.evaluate(() => navigator.serviceWorker.ready);
    await pg.reload(); await pg.waitForTimeout(800);
    await ctx.setOffline(true);
    await pg.reload(); await pg.waitForSelector('#main .hero');
    assert.match(await pg.textContent('.hero'), /Il tuo patrimonio/);
    await ctx.setOffline(false);
  });

  assert.deepStrictEqual(errori, [], 'errori JavaScript nella pagina');
  console.log('Tutti i test dell\'app superati');
  await browser.close(); srv.close();
})().catch(e => { console.error('ERRORE: ' + e.message); process.exit(1); });

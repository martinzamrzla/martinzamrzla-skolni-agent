// HTTP server Školního agenta: stránky aplikace, API a proud událostí,
// kterým se změny dostanou ke všem přihlášeným hned.

import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { dirname, extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { gzip } from 'node:zlib';

import { Uloziste } from './uloziste.mjs';
import { ChybaPrihlaseni, Ucty } from './ucty.mjs';
import { Chyba, Skola, proObrazovku } from './skola.mjs';
import { ChybaAi } from './ai.mjs';
import { smiSchvalit } from '../web/core/fronta.js';
import { jeVedeni, vidiNavrh } from '../web/core/rozsah.js';

const WEB = join(dirname(fileURLToPath(import.meta.url)), '..', 'web');
const TYPY = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.woff2': 'font/woff2' };
const gzipAsync = promisify(gzip);
const COOKIE = 'sa_relace';
const HLAVICKY = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'x-frame-options': 'DENY',
  'content-security-policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
};

// rezim: 'ukazka' (smyšlená data, přihlášení výběrem osoby bez hesla) nebo 'skola' (účty s hesly).
// ai: funkce (uloziste) => { volej(pozadavek) } z ai.mjs, nebo null.
// bezNahravani: veřejná ukázka, do které nikdo nesmí nahrát vlastní data.
export async function spust({ port = 0, cestaDb = ':memory:', rezim = 'ukazka', ai: vytvorAi = null, bezNahravani = false, bezpecneCookie = false, log = () => {} } = {}) {
  const uloziste = new Uloziste(cestaDb);
  const ucty = new Ucty(uloziste);
  const skola = new Skola(uloziste, { ukazka: rezim === 'ukazka' });
  const ai = vytvorAi ? await vytvorAi(uloziste) : null;
  const klienti = new Set();
  // Jedna osoba smí AI zavolat nejvýš třicetkrát za hodinu; hlavní pojistkou je denní strop.
  const volaniAi = new Map();
  function smiVolatAi(kod) {
    const hranice = Date.now() - 3_600_000;
    const casy = (volaniAi.get(kod) ?? []).filter((c) => c > hranice);
    if (casy.length >= 30) return false;
    casy.push(Date.now());
    volaniAi.set(kod, casy);
    return true;
  }

  const posli = (odpoved, stav, telo, hlavicky = {}) => {
    odpoved.writeHead(stav, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...HLAVICKY, ...hlavicky });
    odpoved.end(JSON.stringify(telo));
  };

  // Větší odpovědi jdou zabalené; data celé školy se tím zmenší asi desetkrát.
  async function posliVelke(pozadavek, odpoved, text, typ = 'application/json; charset=utf-8', cache = 'no-store') {
    const hlavicky = { 'content-type': typ, 'cache-control': cache, vary: 'Accept-Encoding', ...HLAVICKY };
    if (text.length > 1400 && /\bgzip\b/.test(pozadavek.headers['accept-encoding'] ?? '')) {
      const zabaleno = await gzipAsync(text);
      odpoved.writeHead(200, { ...hlavicky, 'content-encoding': 'gzip', 'content-length': zabaleno.length });
      return odpoved.end(zabaleno);
    }
    odpoved.writeHead(200, hlavicky);
    return odpoved.end(text);
  }
  // Výřez dat se pro danou osobu a verzi dat připraví jen jednou; vedení sdílí jeden.
  let pametDat = { verze: -1, texty: new Map() };
  function textDat(kdo) {
    if (pametDat.verze !== skola.verzeDat) pametDat = { verze: skola.verzeDat, texty: new Map() };
    const klic = jeVedeni(kdo) ? 'vedeni' : kdo.kod;
    if (!pametDat.texty.has(klic)) pametDat.texty.set(klic, JSON.stringify(skola.dataPro(kdo)));
    return pametDat.texty.get(klic);
  }

  const cookie = (pozadavek) => {
    const c = (pozadavek.headers.cookie ?? '').split(';').map((x) => x.trim()).find((x) => x.startsWith(`${COOKIE}=`));
    return c ? c.slice(COOKIE.length + 1) : null;
  };
  const nastavCookie = (klic) => `${COOKIE}=${klic}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${klic ? 43200 : 0}${bezpecneCookie ? '; Secure' : ''}`;

  async function telo(pozadavek, max = 1_000_000) {
    const kusy = [];
    let delka = 0;
    for await (const kus of pozadavek) {
      delka += kus.length;
      if (delka > max) throw new Chyba(413, 'Požadavek je příliš velký.');
      kusy.push(kus);
    }
    if (!kusy.length) return {};
    try {
      return JSON.parse(Buffer.concat(kusy).toString('utf8'));
    } catch {
      throw new Chyba(400, 'Požadavek není platný JSON.');
    }
  }

  function prihlaseny(pozadavek, { iSeZmenouHesla = false } = {}) {
    const klic = cookie(pozadavek);
    const relace = ucty.overRelaci(klic);
    if (!relace) throw new Chyba(401, 'Přihlaste se prosím.');
    const kdo = skola.profil(relace.osoba);
    if (!kdo) throw new Chyba(401, 'Váš účet už v datech školy není.');
    if (relace.musiZmenit && !iSeZmenouHesla) throw new Chyba(403, 'Nejdřív si změňte heslo.');
    return { klic, relace, kdo };
  }

  // ---- proud událostí ----

  const pis = (klient, udalost) => klient.odpoved.write(`event: ${udalost.typ}\ndata: ${JSON.stringify(udalost)}\n\n`);
  // vyber(kdo) vrátí událost pro daného příjemce, nebo null, pokud se ho změna netýká.
  function rozesli(vyber) {
    for (const klient of klienti) {
      const udalost = vyber(klient.kdo);
      if (udalost) pis(klient, udalost);
    }
  }
  function rozesliPritomne() {
    const osoby = new Map([...klienti].map((k) => [k.kdo.kod, k.kdo.jmeno]));
    rozesli((kdo) => ({ typ: 'pritomni', pocet: osoby.size, jmena: jeVedeni(kdo) ? [...osoby.values()].sort((a, b) => a.localeCompare(b, 'cs')) : undefined }));
  }
  const oFronte = (navrh, oznameni = () => null) =>
    rozesli((kdo) => (vidiNavrh(navrh, kdo) ? { typ: 'fronta', verze: skola.verzeFronty, navrh: navrh.id, oznameni: oznameni(kdo) } : null));
  const oDatech = () => rozesli(() => ({ typ: 'data', verze: skola.verzeDat }));
  function obnovProfily() {
    for (const klient of [...klienti]) {
      const kdo = skola.profil(klient.kdo.kod);
      if (kdo) klient.kdo = kdo;
      else klient.odpoved.end();
    }
  }
  const tep = setInterval(() => {
    for (const klient of klienti) klient.odpoved.write(': tep\n\n');
  }, 15_000);
  tep.unref();

  // ---- API ----

  async function api(pozadavek, odpoved, url) {
    const metoda = pozadavek.method;
    const cesta = url.pathname;
    // Zápisy musí nést vlastní hlavičku. Cizí stránka ji bez svolení serveru neodešle.
    if (metoda !== 'GET' && pozadavek.headers['x-skolni-agent'] !== '1') throw new Chyba(403, 'Chybí hlavička aplikace.');

    if (metoda === 'GET' && cesta === '/api/verejne') {
      const osoby = rezim === 'ukazka'
        ? skola.data.ucitele.map((u) => ({ kod: u.kod, jmeno: u.jmeno, funkce: u.funkce, tridy: skola.data.tridy.filter((t) => t.tridni === u.kod).map((t) => t.trida) }))
        : undefined;
      return posli(odpoved, 200, { rezim, skola: skola.nastaveni.skola.nazev, osoby });
    }

    if (metoda === 'POST' && cesta === '/api/prihlaseni') {
      const t = await telo(pozadavek);
      let osoba;
      let login = null;
      let musiZmenit = false;
      if (rezim === 'ukazka') {
        osoba = t.osoba;
        if (!skola.profil(osoba)) throw new Chyba(400, 'Vyberte osobu ze seznamu.');
      } else {
        ({ login, osoba, musiZmenit } = await ucty.prihlas(t.login, t.heslo));
        if (!skola.profil(osoba)) throw new Chyba(401, 'Váš účet už v datech školy není.');
      }
      return posli(odpoved, 200, { ok: true, musiZmenit }, { 'set-cookie': nastavCookie(ucty.zalozRelaci(osoba, login)) });
    }

    if (metoda === 'POST' && cesta === '/api/odhlaseni') {
      const klic = cookie(pozadavek);
      ucty.zrusRelaci(klic);
      for (const klient of [...klienti]) if (klient.klic === klic) klient.odpoved.end();
      return posli(odpoved, 200, { ok: true }, { 'set-cookie': nastavCookie('') });
    }

    if (metoda === 'POST' && cesta === '/api/heslo') {
      const { relace } = prihlaseny(pozadavek, { iSeZmenouHesla: true });
      if (!relace.login) throw new Chyba(400, 'V ukázkovém režimu se hesla nepoužívají.');
      const t = await telo(pozadavek);
      await ucty.zmenHeslo(relace.login, t.stare, t.nove);
      return posli(odpoved, 200, { ok: true }, { 'set-cookie': nastavCookie(ucty.zalozRelaci(relace.osoba, relace.login)) });
    }

    if (metoda === 'GET' && cesta === '/api/ja') {
      const { relace, kdo } = prihlaseny(pozadavek, { iSeZmenouHesla: true });
      const n = skola.nastaveni;
      return posli(odpoved, 200, {
        ja: kdo, login: relace.login, musiZmenit: relace.musiZmenit, rezim, ai: Boolean(ai), prazdna: skola.prazdna, nahravani: !bezNahravani,
        nastaveni: { skola: n.skola, kalendar: n.kalendar, skolniRad: n.skolniRad, upozornitDniPredem: n.upozornitDniPredem },
      });
    }

    const { klic, kdo } = prihlaseny(pozadavek);
    const cas = new Date().toISOString();

    if (metoda === 'GET' && cesta === '/api/data') return posliVelke(pozadavek, odpoved, textDat(kdo));
    if (metoda === 'GET' && cesta === '/api/fronta') return posliVelke(pozadavek, odpoved, JSON.stringify(skola.frontaPro(kdo)));

    if (metoda === 'GET' && cesta === '/api/udalosti') {
      odpoved.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache, no-transform', connection: 'keep-alive', 'x-accel-buffering': 'no', ...HLAVICKY });
      odpoved.write('retry: 3000\n\n');
      const klient = { odpoved, kdo, klic };
      klienti.add(klient);
      pozadavek.on('close', () => {
        klienti.delete(klient);
        rozesliPritomne();
      });
      // Novému klientovi řekneme aktuální verze; po výpadku tak pozná, co mu uteklo.
      pis(klient, { typ: 'stav', verzeDat: skola.verzeDat, verzeFronty: skola.verzeFronty });
      rozesliPritomne();
      return undefined;
    }

    if (metoda === 'POST' && cesta === '/api/navrhy') {
      const navrh = skola.zaloz(await telo(pozadavek), kdo, cas);
      oFronte(navrh, (komu) => (komu.kod !== kdo.kod && smiSchvalit(navrh, komu) ? `Nový návrh ke schválení: ${navrh.nazev}${navrh.trida ? ` (${navrh.trida})` : ''}. Připravil(a): ${kdo.jmeno}.` : null));
      return posli(odpoved, 201, { navrh: proObrazovku(navrh) });
    }

    const shoda = cesta.match(/^\/api\/navrhy\/(N\d+)(?:\/(schval|zahod|odeslano|vylepsi))?$/);
    if (shoda && (metoda === 'PATCH' || metoda === 'POST')) {
      const [, id, akce] = shoda;
      const t = await telo(pozadavek);
      const verze = Number.isInteger(t.verze) ? t.verze : -1;
      if (metoda === 'PATCH' && !akce) {
        const navrh = skola.uprav(id, t, verze, kdo, cas);
        oFronte(navrh);
        return posli(odpoved, 200, { navrh: proObrazovku(navrh) });
      }
      if (metoda === 'POST' && akce === 'schval') {
        const navrh = skola.schval(id, verze, kdo, cas);
        oFronte(navrh, (komu) => (komu.kod === navrh.autor && komu.kod !== kdo.kod ? `Návrh ${navrh.id} (${navrh.nazev}) je schválený. Schválil(a): ${kdo.jmeno}.` : null));
        return posli(odpoved, 200, { navrh: proObrazovku(navrh) });
      }
      if (metoda === 'POST' && akce === 'zahod') {
        const navrh = skola.zahod(id, verze, kdo, cas);
        oFronte(navrh, (komu) => (komu.kod === navrh.autor && komu.kod !== kdo.kod ? `Návrh ${navrh.id} (${navrh.nazev}) byl zahozen. Zahodil(a): ${kdo.jmeno}.` : null));
        return posli(odpoved, 200, { navrh: proObrazovku(navrh) });
      }
      if (metoda === 'POST' && akce === 'odeslano') {
        const { navrh, zmenaDat } = skola.odeslano(id, verze, kdo, cas);
        oFronte(navrh);
        if (zmenaDat) oDatech();
        return posli(odpoved, 200, { navrh: proObrazovku(navrh) });
      }
      if (metoda === 'POST' && akce === 'vylepsi') {
        if (!ai) throw new Chyba(400, 'Služba AI není na serveru nastavená. Text zůstává ze šablony.');
        const { navrh: puvodni, text } = skola.textProModel(id, verze, kdo);
        if (!smiVolatAi(kdo.kod)) throw new Chyba(429, 'Za poslední hodinu jste AI použili třicetkrát. Zkuste to později.');
        let odModelu;
        try {
          odModelu = await ai.volej({ uloha: puvodni.druh, text, fakta: puvodni.fakta });
        } catch (chyba) {
          throw new Chyba(chyba instanceof ChybaAi ? chyba.stav : 502, chyba instanceof ChybaAi ? chyba.message : 'AI se nepodařilo zavolat.');
        }
        // Mezi odesláním a odpovědí mohl návrh někdo změnit; verze to odhalí.
        const { navrh, kontrola } = skola.prijmiFormulaci(id, verze, text, odModelu, kdo, new Date().toISOString());
        if (kontrola.ok) oFronte(navrh);
        return posli(odpoved, 200, { navrh: proObrazovku(navrh), kontrola });
      }
    }

    if (metoda === 'PUT' && cesta === '/api/nastaveni') {
      skola.ulozNastaveni(await telo(pozadavek), kdo);
      rozesli(() => ({ typ: 'nastaveni', verze: skola.verzeDat }));
      return posli(odpoved, 200, { ok: true });
    }

    if (metoda === 'POST' && cesta === '/api/data') {
      if (bezNahravani) throw new Chyba(403, 'Do veřejné ukázky se vlastní data nenahrávají. Pro skutečnou školu se zřizuje samostatná instalace.');
      const t = await telo(pozadavek, 30_000_000);
      const souhrn = skola.nahrajData(t.soubory ?? {}, kdo);
      obnovProfily();
      rozesli(() => ({ typ: 'nastaveni', verze: skola.verzeDat }));
      oDatech();
      return posli(odpoved, 200, souhrn);
    }

    if (metoda === 'POST' && cesta === '/api/ukazka/obnov') {
      skola.obnovUkazku(kdo);
      obnovProfily();
      rozesli(() => ({ typ: 'nastaveni', verze: skola.verzeDat }));
      oDatech();
      rozesli(() => ({ typ: 'fronta', verze: skola.verzeFronty }));
      return posli(odpoved, 200, { ok: true });
    }

    throw new Chyba(404, 'Taková adresa v API není.');
  }

  async function soubor(pozadavek, odpoved, url) {
    const cesta = normalize(join(WEB, url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname)));
    if (cesta !== WEB && !cesta.startsWith(WEB + sep)) throw new Chyba(403, 'Zakázáno.');
    let obsah;
    try {
      obsah = await readFile(cesta);
    } catch {
      throw new Chyba(404, 'Nenalezeno.');
    }
    const typ = TYPY[extname(cesta)] ?? 'application/octet-stream';
    if (typ.startsWith('text/')) return posliVelke(pozadavek, odpoved, obsah.toString('utf8'), typ, 'no-cache');
    odpoved.writeHead(200, { 'content-type': typ, 'cache-control': 'public, max-age=86400', ...HLAVICKY });
    return odpoved.end(obsah);
  }

  const server = createServer(async (pozadavek, odpoved) => {
    const url = new URL(pozadavek.url, 'http://localhost');
    try {
      if (url.pathname === '/health') return posli(odpoved, 200, { ok: true });
      if (url.pathname.startsWith('/api/')) return await api(pozadavek, odpoved, url);
      if (pozadavek.method !== 'GET') throw new Chyba(405, 'Nepodporovaná metoda.');
      return await soubor(pozadavek, odpoved, url);
    } catch (chyba) {
      const stav = chyba instanceof Chyba ? chyba.stav : chyba instanceof ChybaPrihlaseni ? 401 : 500;
      if (stav === 500) log(`chyba ${pozadavek.method} ${url.pathname}: ${chyba.stack ?? chyba}`);
      if (odpoved.headersSent) return odpoved.end();
      return posli(odpoved, stav, { chyba: stav === 500 ? 'Na serveru se něco pokazilo.' : chyba.message });
    }
  });
  // Proud událostí je dlouhé spojení; výchozí časové limity by ho zavíraly.
  server.requestTimeout = 0;
  server.keepAliveTimeout = 65_000;

  await new Promise((hotovo) => server.listen(port, hotovo));
  return {
    adresa: `http://localhost:${server.address().port}`,
    skola,
    ucty,
    ai,
    pripojeno: () => klienti.size,
    async zavri() {
      clearInterval(tep);
      for (const klient of klienti) klient.odpoved.end();
      server.closeAllConnections?.();
      await new Promise((hotovo) => server.close(hotovo));
      uloziste.zavri();
    },
  };
}

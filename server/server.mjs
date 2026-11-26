// HTTP server Školního agenta: stránky aplikace, API a proud událostí,
// kterým se změny dostanou ke všem přihlášeným hned.
//
// Server obsluhuje jeden nebo více "prostorů". Prostor je jedna škola se svou
// databází, účty a přihlášenými lidmi. Ostrý režim má jeden prostor. Veřejná
// ukázka zakládá každému návštěvníkovi vlastní prostor v paměti, aby si cizí
// lidé navzájem nepřepisovali stav; kdo zná kód prostoru, pracuje ve stejné škole.

import { randomInt } from 'node:crypto';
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
// Stránku smí do rámce vložit jen tato aplikace sama (předvedení ve dvou panelech).
const HLAVICKY = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'x-frame-options': 'SAMEORIGIN',
  'content-security-policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'self'; base-uri 'none'; form-action 'self'",
};
const ZNAKY_KODU = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const novyKod = () => Array.from({ length: 8 }, () => ZNAKY_KODU[randomInt(ZNAKY_KODU.length)]).join('');

// rezim: 'ukazka' (smyšlená data, přihlášení výběrem osoby bez hesla) nebo 'skola' (účty s hesly).
// ai: funkce (uloziste) => { volej(pozadavek) } z ai.mjs, nebo null.
// bezNahravani: veřejná ukázka, do které nikdo nesmí nahrát vlastní data.
// piskoviste: veřejná ukázka, kde má každý návštěvník vlastní kopii školy.
export async function spust({
  port = 0, cestaDb = ':memory:', rezim = 'ukazka', ai: vytvorAi = null, bezNahravani = false, bezpecneCookie = false,
  piskoviste = false, maxPiskovist = 40, necinnostMs = 60 * 60 * 1000, log = () => {},
} = {}) {
  if (piskoviste && rezim !== 'ukazka') throw new Error('Vlastní kopie školy pro návštěvníky jsou jen v ukázkovém režimu.');

  function novyProstor(cesta, kod) {
    const uloziste = new Uloziste(cesta);
    return { kod, uloziste, ucty: new Ucty(uloziste), skola: new Skola(uloziste, { ukazka: rezim === 'ukazka' }), klienti: new Set(), pametDat: { verze: -1, texty: new Map() }, aktivita: Date.now() };
  }
  // Hlavní prostor: škola v ostrém režimu, sdílená ukázka při místním spuštění.
  // Ve veřejné ukázce drží jen počítadlo útraty AI.
  const hlavni = novyProstor(cestaDb, '');
  const prostory = new Map();
  const ai = vytvorAi ? await vytvorAi(hlavni.uloziste) : null;

  // Jedna osoba smí AI zavolat nejvýš třicetkrát za hodinu; hlavní pojistkou je denní strop.
  const volaniAi = new Map();
  function smiVolatAi(klic) {
    const hranice = Date.now() - 3_600_000;
    const casy = (volaniAi.get(klic) ?? []).filter((c) => c > hranice);
    if (casy.length >= 30) return false;
    casy.push(Date.now());
    volaniAi.set(klic, casy);
    return true;
  }

  function zrusProstor(p) {
    for (const klient of p.klienti) klient.odpoved.end();
    prostory.delete(p.kod);
    p.uloziste.zavri();
  }
  function uklidProstory() {
    const hranice = Date.now() - necinnostMs;
    for (const p of [...prostory.values()]) if (p.aktivita < hranice) zrusProstor(p);
  }
  const zalozeni = [];
  function zalozProstor() {
    uklidProstory();
    const ted = Date.now();
    while (zalozeni.length && zalozeni[0] < ted - 60_000) zalozeni.shift();
    if (zalozeni.length >= 30) throw new Chyba(429, 'Ukázku teď zakládá příliš mnoho lidí najednou. Zkuste to za minutu.');
    if (prostory.size >= maxPiskovist) {
      // Místo uvolní nejdéle nepoužívaná kopie, pokud je aspoň deset minut v klidu.
      const nejstarsi = [...prostory.values()].sort((a, b) => a.aktivita - b.aktivita)[0];
      if (nejstarsi.aktivita > ted - 600_000) throw new Chyba(503, 'Ukázku si teď zkouší hodně lidí. Zkuste to prosím za pár minut.');
      zrusProstor(nejstarsi);
    }
    zalozeni.push(ted);
    let kod = novyKod();
    while (prostory.has(kod)) kod = novyKod();
    const p = novyProstor(':memory:', kod);
    prostory.set(kod, p);
    return p;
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
  function textDat(p, kdo) {
    if (p.pametDat.verze !== p.skola.verzeDat) p.pametDat = { verze: p.skola.verzeDat, texty: new Map() };
    const klic = jeVedeni(kdo) ? 'vedeni' : kdo.kod;
    if (!p.pametDat.texty.has(klic)) p.pametDat.texty.set(klic, JSON.stringify(p.skola.dataPro(kdo)));
    return p.pametDat.texty.get(klic);
  }

  const cookie = (pozadavek) => {
    const c = (pozadavek.headers.cookie ?? '').split(';').map((x) => x.trim()).find((x) => x.startsWith(`${COOKIE}=`));
    return c ? c.slice(COOKIE.length + 1) : null;
  };
  const nastavCookie = (klic) => `${COOKIE}=${klic}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${klic ? 43200 : 0}${bezpecneCookie ? '; Secure' : ''}`;
  // V ukázce drží přihlášení karta prohlížeče (klíč v hlavičce), aby v jednom
  // prohlížeči mohly být vedle sebe dvě osoby. V ostrém režimu jen cookie.
  function klicRelace(pozadavek, url) {
    if (rezim === 'ukazka') {
      const zHlavicky = pozadavek.headers['x-relace'] || (url.pathname === '/api/udalosti' ? url.searchParams.get('relace') : null);
      if (zHlavicky) return zHlavicky;
    }
    return cookie(pozadavek);
  }
  // Který prostor požadavek myslí: kód školy v hlavičce, v adrese nebo v těle.
  function prostorZ(pozadavek, url, kodZTela = '') {
    const kod = String(pozadavek.headers['x-skola'] || url.searchParams.get('skola') || kodZTela || '');
    if (kod) {
      const p = prostory.get(kod);
      if (!p) throw new Chyba(404, 'Tato ukázková škola už neexistuje. Kopie se po hodině bez použití maže; založte si novou.', 'skola');
      p.aktivita = Date.now();
      return p;
    }
    if (piskoviste) throw new Chyba(400, 'Chybí kód ukázkové školy.', 'skola');
    return hlavni;
  }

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

  function prihlaseny(pozadavek, url, { iSeZmenouHesla = false } = {}) {
    let p;
    try {
      p = prostorZ(pozadavek, url);
    } catch (chyba) {
      // Veřejná ukázka bez kódu školy: návštěvník prostě ještě není přihlášen.
      if (chyba.stav === 400) throw new Chyba(401, 'Přihlaste se prosím.');
      throw chyba;
    }
    const klic = klicRelace(pozadavek, url);
    const relace = p.ucty.overRelaci(klic);
    if (!relace) throw new Chyba(401, 'Přihlaste se prosím.');
    const kdo = p.skola.profil(relace.osoba);
    if (!kdo) throw new Chyba(401, 'Váš účet už v datech školy není.');
    if (relace.musiZmenit && !iSeZmenouHesla) throw new Chyba(403, 'Nejdřív si změňte heslo.');
    return { p, klic, relace, kdo };
  }

  // ---- proud událostí ----

  const pis = (klient, udalost) => klient.odpoved.write(`event: ${udalost.typ}\ndata: ${JSON.stringify(udalost)}\n\n`);
  // vyber(kdo) vrátí událost pro daného příjemce, nebo null, pokud se ho změna netýká.
  function rozesli(p, vyber) {
    for (const klient of p.klienti) {
      const udalost = vyber(klient.kdo);
      if (udalost) pis(klient, udalost);
    }
  }
  function rozesliPritomne(p) {
    const osoby = new Map([...p.klienti].map((k) => [k.kdo.kod, k.kdo.jmeno]));
    rozesli(p, (kdo) => ({ typ: 'pritomni', pocet: osoby.size, jmena: jeVedeni(kdo) ? [...osoby.values()].sort((a, b) => a.localeCompare(b, 'cs')) : undefined }));
  }
  const oFronte = (p, navrh, oznameni = () => null) =>
    rozesli(p, (kdo) => (vidiNavrh(navrh, kdo) ? { typ: 'fronta', verze: p.skola.verzeFronty, navrh: navrh.id, oznameni: oznameni(kdo) } : null));
  const oDatech = (p) => rozesli(p, () => ({ typ: 'data', verze: p.skola.verzeDat }));
  function obnovProfily(p) {
    for (const klient of [...p.klienti]) {
      const kdo = p.skola.profil(klient.kdo.kod);
      if (kdo) klient.kdo = kdo;
      else klient.odpoved.end();
    }
  }
  // Tep drží spojení otevřené přes proxy; jednou za minutu se uklidí nepoužívané kopie.
  let tiku = 0;
  const tep = setInterval(() => {
    for (const p of [hlavni, ...prostory.values()]) for (const klient of p.klienti) klient.odpoved.write(': tep\n\n');
    tiku += 1;
    if (tiku % 4 === 0) uklidProstory();
  }, 15_000);
  tep.unref();

  // ---- API ----

  async function api(pozadavek, odpoved, url) {
    const metoda = pozadavek.method;
    const cesta = url.pathname;
    // Zápisy musí nést vlastní hlavičku. Cizí stránka ji bez svolení serveru neodešle.
    if (metoda !== 'GET' && pozadavek.headers['x-skolni-agent'] !== '1') throw new Chyba(403, 'Chybí hlavička aplikace.');

    if (metoda === 'GET' && cesta === '/api/verejne') {
      // Veřejná ukázka bez kódu: návštěvník si nejdřív založí vlastní kopii školy.
      if (piskoviste && !url.searchParams.get('skola')) return posli(odpoved, 200, { rezim, piskoviste: true, zalozit: true });
      const p = prostorZ(pozadavek, url);
      const osoby = rezim === 'ukazka'
        ? p.skola.data.ucitele.map((u) => ({ kod: u.kod, jmeno: u.jmeno, funkce: u.funkce, tridy: p.skola.data.tridy.filter((t) => t.tridni === u.kod).map((t) => t.trida) }))
        : undefined;
      return posli(odpoved, 200, { rezim, piskoviste, skola: p.skola.nastaveni.skola.nazev, osoby });
    }

    if (metoda === 'POST' && cesta === '/api/piskoviste') {
      if (!piskoviste) throw new Chyba(404, 'Taková adresa v API není.');
      return posli(odpoved, 201, { kod: zalozProstor().kod });
    }

    if (metoda === 'POST' && cesta === '/api/prihlaseni') {
      const t = await telo(pozadavek);
      const p = prostorZ(pozadavek, url, typeof t.skola === 'string' ? t.skola : '');
      let osoba;
      let login = null;
      let musiZmenit = false;
      if (rezim === 'ukazka') {
        osoba = t.osoba;
        if (!p.skola.profil(osoba)) throw new Chyba(400, 'Vyberte osobu ze seznamu.');
      } else {
        ({ login, osoba, musiZmenit } = await p.ucty.prihlas(t.login, t.heslo));
        if (!p.skola.profil(osoba)) throw new Chyba(401, 'Váš účet už v datech školy není.');
      }
      const klic = p.ucty.zalozRelaci(osoba, login);
      // Klíč v odpovědi místo cookie jen v ukázce (přihlášení na kartu prohlížeče).
      if (rezim === 'ukazka' && t.bezCookie === true) return posli(odpoved, 200, { ok: true, klic });
      return posli(odpoved, 200, { ok: true, musiZmenit }, { 'set-cookie': nastavCookie(klic) });
    }

    if (metoda === 'POST' && cesta === '/api/odhlaseni') {
      const klic = klicRelace(pozadavek, url);
      let p = hlavni;
      try {
        p = prostorZ(pozadavek, url);
      } catch {
        /* kopie školy už neexistuje; není co rušit */
      }
      p.ucty.zrusRelaci(klic);
      for (const klient of [...p.klienti]) if (klient.klic === klic) klient.odpoved.end();
      return posli(odpoved, 200, { ok: true }, { 'set-cookie': nastavCookie('') });
    }

    if (metoda === 'POST' && cesta === '/api/heslo') {
      const { p, relace } = prihlaseny(pozadavek, url, { iSeZmenouHesla: true });
      if (!relace.login) throw new Chyba(400, 'V ukázkovém režimu se hesla nepoužívají.');
      const t = await telo(pozadavek);
      await p.ucty.zmenHeslo(relace.login, t.stare, t.nove);
      return posli(odpoved, 200, { ok: true }, { 'set-cookie': nastavCookie(p.ucty.zalozRelaci(relace.osoba, relace.login)) });
    }

    if (metoda === 'GET' && cesta === '/api/ja') {
      const { p, relace, kdo } = prihlaseny(pozadavek, url, { iSeZmenouHesla: true });
      const n = p.skola.nastaveni;
      return posli(odpoved, 200, {
        ja: kdo, login: relace.login, musiZmenit: relace.musiZmenit, rezim, ai: Boolean(ai), prazdna: p.skola.prazdna, nahravani: !bezNahravani, piskoviste,
        nastaveni: { skola: n.skola, kalendar: n.kalendar, skolniRad: n.skolniRad, upozornitDniPredem: n.upozornitDniPredem },
      });
    }

    const { p, klic, kdo } = prihlaseny(pozadavek, url);
    const { skola } = p;
    const cas = new Date().toISOString();

    if (metoda === 'GET' && cesta === '/api/data') return posliVelke(pozadavek, odpoved, textDat(p, kdo));
    if (metoda === 'GET' && cesta === '/api/fronta') return posliVelke(pozadavek, odpoved, JSON.stringify(skola.frontaPro(kdo)));

    if (metoda === 'GET' && cesta === '/api/udalosti') {
      odpoved.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache, no-transform', connection: 'keep-alive', 'x-accel-buffering': 'no', ...HLAVICKY });
      odpoved.write('retry: 3000\n\n');
      const klient = { odpoved, kdo, klic };
      p.klienti.add(klient);
      pozadavek.on('close', () => {
        p.klienti.delete(klient);
        if (p === hlavni || prostory.has(p.kod)) rozesliPritomne(p);
      });
      // Novému klientovi řekneme aktuální verze; po výpadku tak pozná, co mu uteklo.
      pis(klient, { typ: 'stav', verzeDat: skola.verzeDat, verzeFronty: skola.verzeFronty });
      rozesliPritomne(p);
      return undefined;
    }

    if (metoda === 'POST' && cesta === '/api/navrhy') {
      const navrh = skola.zaloz(await telo(pozadavek), kdo, cas);
      oFronte(p, navrh, (komu) => (komu.kod !== kdo.kod && smiSchvalit(navrh, komu) ? `Nový návrh ke schválení: ${navrh.nazev}${navrh.trida ? ` (${navrh.trida})` : ''}. Připravil(a): ${kdo.jmeno}.` : null));
      return posli(odpoved, 201, { navrh: proObrazovku(navrh) });
    }

    const shoda = cesta.match(/^\/api\/navrhy\/(N\d+)(?:\/(schval|zahod|odeslano|vylepsi))?$/);
    if (shoda && (metoda === 'PATCH' || metoda === 'POST')) {
      const [, id, akce] = shoda;
      const t = await telo(pozadavek);
      const verze = Number.isInteger(t.verze) ? t.verze : -1;
      if (metoda === 'PATCH' && !akce) {
        const navrh = skola.uprav(id, t, verze, kdo, cas);
        oFronte(p, navrh);
        return posli(odpoved, 200, { navrh: proObrazovku(navrh) });
      }
      if (metoda === 'POST' && akce === 'schval') {
        const navrh = skola.schval(id, verze, kdo, cas);
        oFronte(p, navrh, (komu) => (komu.kod === navrh.autor && komu.kod !== kdo.kod ? `Návrh ${navrh.id} (${navrh.nazev}) je schválený. Schválil(a): ${kdo.jmeno}.` : null));
        return posli(odpoved, 200, { navrh: proObrazovku(navrh) });
      }
      if (metoda === 'POST' && akce === 'zahod') {
        const navrh = skola.zahod(id, verze, kdo, cas);
        oFronte(p, navrh, (komu) => (komu.kod === navrh.autor && komu.kod !== kdo.kod ? `Návrh ${navrh.id} (${navrh.nazev}) byl zahozen. Zahodil(a): ${kdo.jmeno}.` : null));
        return posli(odpoved, 200, { navrh: proObrazovku(navrh) });
      }
      if (metoda === 'POST' && akce === 'odeslano') {
        const { navrh, zmenaDat } = skola.odeslano(id, verze, kdo, cas);
        oFronte(p, navrh);
        if (zmenaDat) oDatech(p);
        return posli(odpoved, 200, { navrh: proObrazovku(navrh) });
      }
      if (metoda === 'POST' && akce === 'vylepsi') {
        if (!ai) throw new Chyba(400, 'Služba AI není na serveru nastavená. Text zůstává ze šablony.');
        const { navrh: puvodni, text } = skola.textProModel(id, verze, kdo);
        if (!smiVolatAi(`${p.kod}:${kdo.kod}`)) throw new Chyba(429, 'Za poslední hodinu jste AI použili třicetkrát. Zkuste to později.');
        let odModelu;
        try {
          odModelu = await ai.volej({ uloha: puvodni.druh, text, fakta: puvodni.fakta });
        } catch (chyba) {
          throw new Chyba(chyba instanceof ChybaAi ? chyba.stav : 502, chyba instanceof ChybaAi ? chyba.message : 'AI se nepodařilo zavolat.');
        }
        // Mezi odesláním a odpovědí mohl návrh někdo změnit; verze to odhalí.
        const { navrh, kontrola } = skola.prijmiFormulaci(id, verze, text, odModelu, kdo, new Date().toISOString());
        if (kontrola.ok) oFronte(p, navrh);
        return posli(odpoved, 200, { navrh: proObrazovku(navrh), kontrola });
      }
    }

    if (metoda === 'PUT' && cesta === '/api/nastaveni') {
      skola.ulozNastaveni(await telo(pozadavek), kdo);
      rozesli(p, () => ({ typ: 'nastaveni', verze: skola.verzeDat }));
      return posli(odpoved, 200, { ok: true });
    }

    if (metoda === 'POST' && cesta === '/api/data') {
      if (bezNahravani) throw new Chyba(403, 'Do veřejné ukázky se vlastní data nenahrávají. Pro skutečnou školu se zřizuje samostatná instalace.');
      const t = await telo(pozadavek, 30_000_000);
      const souhrn = skola.nahrajData(t.soubory ?? {}, kdo);
      obnovProfily(p);
      rozesli(p, () => ({ typ: 'nastaveni', verze: skola.verzeDat }));
      oDatech(p);
      return posli(odpoved, 200, souhrn);
    }

    if (metoda === 'POST' && cesta === '/api/ukazka/obnov') {
      skola.obnovUkazku(kdo);
      obnovProfily(p);
      rozesli(p, () => ({ typ: 'nastaveni', verze: skola.verzeDat }));
      oDatech(p);
      rozesli(p, () => ({ typ: 'fronta', verze: skola.verzeFronty }));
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
      return posli(odpoved, stav, { chyba: stav === 500 ? 'Na serveru se něco pokazilo.' : chyba.message, duvod: chyba.duvod });
    }
  });
  // Proud událostí je dlouhé spojení; výchozí časové limity by ho zavíraly.
  server.requestTimeout = 0;
  server.keepAliveTimeout = 65_000;

  await new Promise((hotovo) => server.listen(port, hotovo));
  return {
    adresa: `http://localhost:${server.address().port}`,
    skola: hlavni.skola,
    ucty: hlavni.ucty,
    ai,
    prostory,
    pripojeno: () => [hlavni, ...prostory.values()].reduce((s, p) => s + p.klienti.size, 0),
    async zavri() {
      clearInterval(tep);
      for (const p of [...prostory.values()]) zrusProstor(p);
      for (const klient of hlavni.klienti) klient.odpoved.end();
      server.closeAllConnections?.();
      await new Promise((hotovo) => server.close(hotovo));
      hlavni.uloziste.zavri();
    },
  };
}

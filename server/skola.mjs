// Stav jedné školy na serveru: data, nastavení, fronta návrhů a záznam.
// Vše drží v paměti a každou změnu hned zapisuje do úložiště. Protože Node.js
// zpracovává požadavky po jednom, dvě změny se nikdy nepromíchají.

import { nactiData } from '../web/core/csv.js';
import { VYCHOZI_NASTAVENI, dnesniDatum } from '../web/core/nastaveni.js';
import { sestavUkoly, spocitejVse } from '../web/core/ukoly.js';
import { oznacOdeslano, schvalNavrh, smiSchvalit, upravNavrh, zahodNavrh, zalozNavrh } from '../web/core/fronta.js';
import { jeVedeni, procNesmiZalozit, profilOsoby, vidiNavrh, vyrezDat } from '../web/core/rozsah.js';
import { DRUHY_POZADAVKU, vytvorNavrh } from '../web/core/tvorba.js';
import { dosadZnacky, jmenaOsob, zakryjJmena } from '../web/core/pseudonym.js';
import { zkontrolujNavrh } from '../web/core/kontrola.js';
import { UKAZKA } from '../web/data/ukazka.js';

export class Chyba extends Error {
  // duvod: krátké označení pro aplikaci, když má na chybu zareagovat jinak než hláškou.
  constructor(stav, zprava, duvod) {
    super(zprava);
    this.stav = stav;
    this.duvod = duvod;
  }
}

const kopie = (o) => JSON.parse(JSON.stringify(o));
const OTEVRENE = new Set(['navrh', 'schvaleno']);
// Návrhy, u kterých smí být pro jednoho žáka otevřený jen jeden.
const JEDEN_NA_ZAKA = new Set(['absence_upozorneni', 'opatreni', 'vyzva_68', 'prospech', 'ivp', 'plpp']);

// Co z návrhu potřebuje obrazovka. Podklady pro model, hodnoty značek
// a kontakty adresátů zůstávají na serveru.
const POLE_NAVRHU = ['id', 'druh', 'nazev', 'zak', 'trida', 'text', 'stav', 'verze', 'schvaluje', 'autor', 'autorJmeno', 'zalozeno', 'kanal', 'zdroj', 'zdrojTextu', 'bezAi', 'kopie', 'schvalil', 'schvaleno', 'odeslano', 'ukoly'];
const bezKontaktu = (lide) => (lide ?? []).map((x) => ({ role: x.role, jmeno: x.jmeno }));
export function proObrazovku(n) {
  const vysledek = Object.fromEntries(POLE_NAVRHU.filter((k) => k in n).map((k) => [k, n[k]]));
  vysledek.adresat = n.adresat ? { zletily: n.adresat.zletily, komu: bezKontaktu(n.adresat.komu), kopieNaVyber: bezKontaktu(n.adresat.kopieNaVyber), poznamky: n.adresat.poznamky ?? [] } : null;
  return vysledek;
}

export class Skola {
  constructor(uloziste, { ukazka = true } = {}) {
    this.u = uloziste;
    this.ukazka = ukazka;
    this.verzeDat = 1;
    this.verzeFronty = 1;
    this.pamet = null;
    if (!Object.keys(this.u.soubory()).length && ukazka) this.u.nahradSoubory(UKAZKA);
    this.nastaveni = { ...kopie(VYCHOZI_NASTAVENI), ...(this.u.hodnota('nastaveni') ?? {}) };
    if (!ukazka && !this.u.hodnota('nastaveni')) this.nastaveni.kalendar.dnes = '';
    this.fronta = { navrhy: this.u.navrhy(), zaznam: this.u.zaznam(), citac: this.u.hodnota('citac') ?? 0 };
    this.nactiData();
  }

  nactiData() {
    const soubory = this.u.soubory();
    this.prazdna = !Object.keys(soubory).length;
    this.data = this.prazdna ? { zaci: [], ucitele: [], tridy: [], uvazky: [], absence: [], znamky: [], opatreni: [], podpora: [] } : nactiData(soubory);
    // Opatření zapsaná v aplikaci doplňují ta, která přišla s daty školy.
    this.data.opatreni.push(...this.u.opatreni());
    this.verzeDat += 1;
    this.pamet = null;
  }

  vypocet() {
    if (!this.pamet) {
      const dnes = dnesniDatum(this.nastaveni);
      const v = spocitejVse(this.data, this.nastaveni, dnes);
      this.pamet = { ...v, dnes, ukoly: sestavUkoly(this.data, this.nastaveni, dnes, v) };
    }
    return this.pamet;
  }

  profil(kod) {
    return profilOsoby(this.data, kod);
  }

  dataPro(kdo) {
    return { verze: this.verzeDat, data: vyrezDat(this.data, kdo) };
  }

  frontaPro(kdo) {
    const navrhy = this.fronta.navrhy.filter((n) => vidiNavrh(n, kdo));
    const videne = new Set(navrhy.map((n) => n.id));
    return { verze: this.verzeFronty, navrhy: navrhy.map(proObrazovku), zaznam: this.fronta.zaznam.filter((z) => videne.has(z.navrh)).slice(0, 500) };
  }

  // Provede změnu fronty a uloží, co se změnilo. Selže-li zápis, vrátí paměť do stavu z úložiště.
  #zmenFrontu(prace) {
    const pred = this.fronta.zaznam.length;
    try {
      return this.u.transakce(() => {
        const navrh = prace();
        const nove = this.fronta.zaznam.slice(0, this.fronta.zaznam.length - pred).reverse();
        for (const z of nove) this.u.pridejZaznam(z);
        this.u.ulozNavrh(navrh);
        this.u.nastavHodnotu('citac', this.fronta.citac);
        this.verzeFronty += 1;
        return navrh;
      });
    } catch (chyba) {
      this.fronta = { navrhy: this.u.navrhy(), zaznam: this.u.zaznam(), citac: this.u.hodnota('citac') ?? 0 };
      throw chyba instanceof Chyba ? chyba : new Chyba(chyba.stav ?? 400, chyba.message);
    }
  }

  #navrh(id, kdo, verze) {
    const n = this.fronta.navrhy.find((x) => x.id === id);
    if (!n || !vidiNavrh(n, kdo)) throw new Chyba(404, 'Návrh neexistuje nebo k němu nemáte přístup.');
    if (verze !== undefined && verze !== n.verze) {
      throw new Chyba(409, 'Návrh mezitím změnil někdo jiný. Zobrazuji aktuální podobu.');
    }
    return n;
  }

  zaloz(pozadavek, kdo, cas) {
    if (this.prazdna) throw new Chyba(400, 'Škola zatím nemá nahraná data.');
    if (!DRUHY_POZADAVKU.includes(pozadavek?.druh)) throw new Chyba(400, 'Neznámý druh návrhu.');
    const duvod = procNesmiZalozit(pozadavek, kdo, this.data);
    if (duvod) throw new Chyba(403, duvod);
    let navrh;
    try {
      navrh = vytvorNavrh(pozadavek, { data: this.data, nastaveni: this.nastaveni, vypocet: this.vypocet(), kdo });
    } catch (chyba) {
      throw new Chyba(400, chyba.message);
    }
    if (navrh.zak && JEDEN_NA_ZAKA.has(navrh.druh)) {
      const existuje = this.fronta.navrhy.find((n) => n.zak === navrh.zak && n.druh === navrh.druh && OTEVRENE.has(n.stav));
      if (existuje) throw new Chyba(409, `Pro tohoto žáka už takový návrh je: ${existuje.id}, připravil(a) ${existuje.autorJmeno}.`);
    }
    return this.#zmenFrontu(() => zalozNavrh(this.fronta, { ...navrh, verze: 1 }, kdo, cas));
  }

  uprav(id, zmeny, verze, kdo, cas) {
    const n = this.#navrh(id, kdo, verze);
    const povolene = {};
    if (typeof zmeny.text === 'string') povolene.text = zmeny.text.slice(0, 20000);
    if (typeof zmeny.kopie === 'boolean') povolene.kopie = zmeny.kopie;
    if (!Object.keys(povolene).length) throw new Chyba(400, 'Není co uložit.');
    return this.#zmenFrontu(() => upravNavrh(this.fronta, id, { ...povolene, verze: n.verze + 1 }, kdo, cas));
  }

  schval(id, verze, kdo, cas) {
    const n = this.#navrh(id, kdo, verze);
    if (!smiSchvalit(n, kdo)) throw new Chyba(403, n.schvaluje === 'reditel' ? 'Tento návrh schvaluje ředitel školy.' : 'Tento návrh schvaluje třídní učitel nebo vedení.');
    return this.#zmenFrontu(() => {
      const s = schvalNavrh(this.fronta, id, kdo, cas);
      s.verze += 1;
      return s;
    });
  }

  zahod(id, verze, kdo, cas) {
    const n = this.#navrh(id, kdo, verze);
    if (n.autor !== kdo.kod && !smiSchvalit(n, kdo)) throw new Chyba(403, 'Zahodit návrh smí jeho autor nebo ten, kdo ho schvaluje.');
    return this.#zmenFrontu(() => {
      const s = zahodNavrh(this.fronta, id, kdo, cas);
      s.verze += 1;
      return s;
    });
  }

  // Odesláním oznámení opatření nebo výzvy se opatření zapíše k žákovi,
  // takže úkol zmizí všem a příště se navrhne až další stupeň.
  odeslano(id, verze, kdo, cas) {
    const n = this.#navrh(id, kdo, verze);
    if (n.autor !== kdo.kod && !smiSchvalit(n, kdo)) throw new Chyba(403, 'Označit jako odeslané smí autor nebo ten, kdo návrh schválil.');
    const druhOpatreni = n.druh === 'vyzva_68' ? 'vyzva_68' : n.druh === 'opatreni' ? n.opatreni : null;
    const navrh = this.#zmenFrontu(() => {
      const s = oznacOdeslano(this.fronta, id, kdo, cas);
      s.verze += 1;
      if (druhOpatreni && s.zak) this.u.pridejOpatreni({ zak: s.zak, datum: this.vypocet().dnes, druh: druhOpatreni, navrh: s.id });
      return s;
    });
    if (druhOpatreni && navrh.zak) this.nactiData();
    return { navrh, zmenaDat: Boolean(druhOpatreni && navrh.zak) };
  }

  // Text se značkami místo jmen, jak smí odejít do jazykového modelu.
  textProModel(id, verze, kdo) {
    const n = this.#navrh(id, kdo, verze);
    if (n.stav !== 'navrh') throw new Chyba(400, 'Formulaci lze vylepšit jen u návrhu, který ještě nebyl schválen.');
    if (n.bezAi) throw new Chyba(400, 'U tohoto dokumentu se formulace od AI nenabízí.');
    let text = n.text;
    for (const [klic, hodnota] of Object.entries(n.hodnoty)) if (hodnota) text = text.split(hodnota).join(`[${klic}]`);
    const jmena = [...jmenaOsob(this.data.zaci), ...this.data.ucitele.map((u) => u.jmeno.replace(/^([A-Za-z]+\.\s*)+/, ''))];
    const nalez = [...new Set(zakryjJmena(text, jmena).nalezeno)];
    if (nalez.length) throw new Chyba(400, `Text obsahuje jména (${nalez.join(', ')}). Do AI ho neposílám; upravte formulaci ručně, nebo jména odstraňte.`);
    return { navrh: n, text };
  }

  prijmiFormulaci(id, verze, textSeZnackami, textOdModelu, kdo, cas) {
    const n = this.#navrh(id, kdo, verze);
    const zak = n.zak ? this.data.zaci.find((z) => z.kod === n.zak) : null;
    const kontrola = zkontrolujNavrh(textOdModelu, textSeZnackami, zak ? jmenaOsob([zak]) : []);
    if (!kontrola.ok) return { navrh: n, kontrola };
    const navrh = this.#zmenFrontu(() => upravNavrh(this.fronta, id, { text: dosadZnacky(textOdModelu, n.hodnoty), zdrojTextu: 'ai', verze: n.verze + 1 }, kdo, cas));
    return { navrh, kontrola };
  }

  ulozNastaveni(zmeny, kdo) {
    if (!jeVedeni(kdo)) throw new Chyba(403, 'Školní řád a kalendář upravuje vedení školy.');
    const rad = this.nastaveni.skolniRad;
    const z = zmeny?.skolniRad ?? {};
    const cislo = (h, min, max) => (Number.isFinite(h) && h >= min && h <= max ? h : null);
    const nove = kopie(this.nastaveni);
    for (const [klic, min, max] of [['limitAbsenceProcent', 1, 100], ['minZnamek', 1, 50], ['hroziNedostatecnaOd', 1, 5]]) {
      if (klic in z) {
        const h = cislo(z[klic], min, max);
        if (h == null) throw new Chyba(400, 'Hodnota je mimo povolený rozsah.');
        nove.skolniRad[klic] = h;
      }
    }
    if (Array.isArray(z.stupneOpatreni)) {
      if (z.stupneOpatreni.length !== rad.stupneOpatreni.length) throw new Chyba(400, 'Pásma opatření nejsou úplná.');
      const hodnoty = z.stupneOpatreni.map((s) => cislo(s?.odHodin, 1, 10000));
      if (hodnoty.includes(null) || hodnoty.some((h, i) => i > 0 && h <= hodnoty[i - 1])) throw new Chyba(400, 'Pásma opatření musí růst: každé další začíná u vyššího počtu hodin.');
      nove.skolniRad.stupneOpatreni = rad.stupneOpatreni.map((s, i) => ({ druh: s.druh, odHodin: hodnoty[i] }));
    }
    const datum = (h) => typeof h === 'string' && (h === '' || /^\d{4}-\d{2}-\d{2}$/.test(h));
    if ('uzaverkaKlasifikace' in z) {
      if (!datum(z.uzaverkaKlasifikace) || !z.uzaverkaKlasifikace) throw new Chyba(400, 'Uzávěrka klasifikace musí být datum.');
      nove.skolniRad.uzaverkaKlasifikace = z.uzaverkaKlasifikace;
    }
    if (zmeny?.kalendar && 'dnes' in zmeny.kalendar) {
      if (!datum(zmeny.kalendar.dnes)) throw new Chyba(400, 'Datum není platné.');
      nove.kalendar.dnes = zmeny.kalendar.dnes;
    }
    this.u.nastavHodnotu('nastaveni', nove);
    this.nastaveni = nove;
    this.pamet = null;
    this.verzeDat += 1;
  }

  nahrajData(soubory, kdo) {
    if (!jeVedeni(kdo)) throw new Chyba(403, 'Data školy nahrává vedení školy.');
    let data;
    try {
      data = nactiData(soubory);
    } catch (chyba) {
      throw new Chyba(400, chyba.message);
    }
    // Kdo data nahrává, musí v nich zůstat, jinak by se sám odstřihl.
    if (!data.ucitele.some((u) => u.kod === kdo.kod)) throw new Chyba(400, `V souboru ucitele.csv chybí váš kód (${kdo.kod}). Data jsem nenahrál.`);
    this.u.transakce(() => {
      this.u.nahradSoubory(soubory);
      this.nastaveni.kalendar.dnes = '';
      this.u.nastavHodnotu('nastaveni', this.nastaveni);
    });
    this.nactiData();
    return { zaku: data.zaci.length, absenci: data.absence.length, znamek: data.znamky.length };
  }

  obnovUkazku(kdo) {
    if (!this.ukazka) throw new Chyba(403, 'Ukázková data lze obnovit jen v ukázkovém režimu.');
    if (!jeVedeni(kdo)) throw new Chyba(403, 'Ukázku obnovuje vedení školy.');
    this.u.transakce(() => {
      this.u.nahradSoubory(UKAZKA);
      this.u.smazPraci();
      this.u.nastavHodnotu('citac', 0);
      this.u.nastavHodnotu('nastaveni', kopie(VYCHOZI_NASTAVENI));
    });
    this.nastaveni = kopie(VYCHOZI_NASTAVENI);
    this.fronta = { navrhy: [], zaznam: [], citac: 0 };
    this.verzeFronty += 1;
    this.nactiData();
  }
}

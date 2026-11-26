// Jednoduchý klient API pro testy a zátěžovou zkoušku: drží přihlášení
// a umí poslouchat proud událostí stejně jako prohlížeč.

// udaje: { osoba } nebo { login, heslo }; s { skola, bezCookie: true } se přihlásí
// do ukázkové kopie školy klíčem v hlavičce, stejně jako karta prohlížeče.
export async function prihlas(adresa, udaje) {
  const k = new Klient(adresa);
  const r = await k.volej('POST', '/api/prihlaseni', udaje);
  if (r.stav !== 200) throw new Error(`přihlášení selhalo: ${r.stav} ${r.telo.chyba}`);
  if (r.telo.klic) k.klic = r.telo.klic;
  if (udaje.skola) k.skola = udaje.skola;
  return k;
}

export class Klient {
  constructor(adresa) {
    this.adresa = adresa;
    this.cookie = '';
    this.klic = '';
    this.skola = '';
    this.udalosti = [];
    this.cekajici = [];
    this.proud = null;
  }

  async volej(metoda, cesta, telo, { bezHlavicky = false } = {}) {
    const hlavicky = { ...(this.cookie ? { cookie: this.cookie } : {}), ...(this.klic ? { 'x-relace': this.klic } : {}), ...(this.skola ? { 'x-skola': this.skola } : {}) };
    if (metoda !== 'GET') {
      hlavicky['content-type'] = 'application/json';
      if (!bezHlavicky) hlavicky['x-skolni-agent'] = '1';
    }
    const odpoved = await fetch(this.adresa + cesta, { method: metoda, headers: hlavicky, body: metoda === 'GET' ? undefined : JSON.stringify(telo ?? {}) });
    const nova = odpoved.headers.get('set-cookie');
    if (nova) this.cookie = nova.split(';')[0];
    const text = await odpoved.text();
    let data = {};
    try {
      data = JSON.parse(text);
    } catch {
      /* odpověď není JSON */
    }
    // prenoseno = velikost po síti (zabalená), bajtu = velikost po rozbalení.
    return { stav: odpoved.status, telo: data, bajtu: text.length, prenoseno: Number(odpoved.headers.get('content-length') ?? text.length) };
  }
  get = (cesta) => this.volej('GET', cesta);
  post = (cesta, telo) => this.volej('POST', cesta, telo);
  patch = (cesta, telo) => this.volej('PATCH', cesta, telo);
  put = (cesta, telo) => this.volej('PUT', cesta, telo);

  // Otevře proud událostí. Každá událost dostane čas přijetí.
  async poslouchej() {
    this.zrus = new AbortController();
    // Prohlížeč neumí k proudu událostí přidat hlavičky, proto jde klíč v adrese.
    const dotaz = this.klic ? `?skola=${encodeURIComponent(this.skola)}&relace=${encodeURIComponent(this.klic)}` : '';
    const odpoved = await fetch(`${this.adresa}/api/udalosti${dotaz}`, { headers: this.cookie ? { cookie: this.cookie } : {}, signal: this.zrus.signal });
    if (odpoved.status !== 200) throw new Error(`proud událostí: ${odpoved.status}`);
    const ctecka = odpoved.body.getReader();
    const dekoder = new TextDecoder();
    let zbytek = '';
    this.proud = (async () => {
      try {
        for (;;) {
          const { done, value } = await ctecka.read();
          if (done) break;
          zbytek += dekoder.decode(value, { stream: true });
          let konec;
          while ((konec = zbytek.indexOf('\n\n')) >= 0) {
            const blok = zbytek.slice(0, konec);
            zbytek = zbytek.slice(konec + 2);
            const data = blok.split('\n').find((r) => r.startsWith('data: '));
            if (!data) continue;
            const udalost = { ...JSON.parse(data.slice(6)), prijato: performance.now() };
            this.udalosti.push(udalost);
            this.cekajici = this.cekajici.filter((c) => !c(udalost));
          }
        }
      } catch {
        /* spojení ukončeno */
      }
    })();
    await this.cekej((u) => u.typ === 'stav');
    return this;
  }

  // Počká na událost, která vyhoví podmínce (i takovou, která už přišla).
  cekej(podminka, limitMs = 3000) {
    const uz = this.udalosti.find(podminka);
    if (uz) return Promise.resolve(uz);
    return new Promise((hotovo, selhani) => {
      const casovac = setTimeout(() => selhani(new Error('událost nepřišla včas')), limitMs);
      this.cekajici.push((u) => {
        if (!podminka(u)) return false;
        clearTimeout(casovac);
        hotovo(u);
        return true;
      });
    });
  }

  async zavri() {
    this.zrus?.abort();
    await this.proud;
  }
}

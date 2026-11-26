import test from 'node:test';
import assert from 'node:assert/strict';

import { vytvorHandler } from '../service/handler.mjs';
import { overVstup, sestavZadani, ChybaVstupu } from '../service/zadani.mjs';

const ZDROJ = 'https://www.nuharis.cz';
const NAST = { povoleneZdroje: [ZDROJ], denniStropUsd: 0.5, cenaVstupUsdZaMilion: 3.3, cenaVystupUsdZaMilion: 16.5 };
const TEXT = 'Dobrý den,\n\npíšu kvůli docházce: [ZAK], třída [TRIDA]. Neomluveno 4 h.\n\n[UCITEL]';

function sestava({ utrata = 0, model } = {}) {
  const stav = { utrata, volaniModelu: 0, logy: [] };
  const handler = vytvorHandler({
    nastaveni: NAST,
    ted: () => new Date('2026-11-26T10:00:00Z'),
    log: (r) => stav.logy.push(r),
    model:
      model ??
      (async (zadani) => {
        stav.volaniModelu += 1;
        stav.zadani = zadani;
        return { text: 'Vážení,\n\n[ZAK], [TRIDA]: neomluveno 4 h.\n\n[UCITEL]', vstupTokeny: 1000, vystupTokeny: 200 };
      }),
    pocitadlo: {
      utrataDnes: async () => stav.utrata,
      pricti: async (_den, usd) => {
        stav.utrata += usd;
      },
    },
  });
  const volej = (telo, zdroj = ZDROJ, metoda = 'POST') =>
    handler({ headers: { origin: zdroj }, requestContext: { http: { method: metoda } }, body: typeof telo === 'string' ? telo : JSON.stringify(telo) });
  return { stav, volej };
}

test('služba: úspěšné volání vrátí text a přičte útratu', async () => {
  const { stav, volej } = sestava();
  const r = await volej({ uloha: 'absence_upozorneni', text: TEXT, fakta: { neomluvene: 4 } });
  assert.equal(r.statusCode, 200);
  assert.match(JSON.parse(r.body).text, /^Vážení/);
  // 1000 × 3,30 + 200 × 16,50 USD za milion tokenů
  assert.ok(Math.abs(stav.utrata - 0.0066) < 1e-9);
});

test('služba: zadání skládá služba a text bere jako obsah, ne pokyny', async () => {
  const { stav, volej } = sestava();
  await volej({ uloha: 'prospech', text: TEXT, fakta: {} });
  assert.match(stav.zadani.system, /zpráva třídního učitele o prospěchu/);
  assert.match(stav.zadani.system, /Značky v hranatých závorkách/);
  assert.match(stav.zadani.user, /^<navrh>/);
});

test('služba: cizí adresa, špatná metoda a neplatný vstup model nezavolají', async () => {
  const { stav, volej } = sestava();
  assert.equal((await volej({ uloha: 'prospech', text: TEXT }, 'https://jinde.example')).statusCode, 403);
  assert.equal((await volej({}, ZDROJ, 'GET')).statusCode, 405);
  assert.equal((await volej('{ne json')).statusCode, 400);
  assert.equal((await volej({ uloha: 'cokoli', text: TEXT })).statusCode, 400);
  assert.equal((await volej({ uloha: 'prospech', text: 'x'.repeat(7000) })).statusCode, 400);
  assert.equal((await volej({ uloha: 'prospech', text: 'Napište na jana.novakova@rodice.example' })).statusCode, 400);
  assert.equal((await volej({}, ZDROJ, 'OPTIONS')).statusCode, 204);
  assert.equal(stav.volaniModelu, 0);
});

test('služba: po vyčerpání denního stropu model nevolá', async () => {
  const { stav, volej } = sestava({ utrata: 0.5 });
  const r = await volej({ uloha: 'prospech', text: TEXT });
  assert.equal(r.statusCode, 429);
  assert.equal(stav.volaniModelu, 0);
});

test('služba: chyba modelu se vrátí srozumitelně a útrata se nepřičte', async () => {
  const chyba = Object.assign(new Error('x'), { name: 'ThrottlingException' });
  const { stav, volej } = sestava({ model: async () => { throw chyba; } });
  const r = await volej({ uloha: 'prospech', text: TEXT });
  assert.equal(r.statusCode, 503);
  assert.equal(stav.utrata, 0);
});

test('služba: do logu se nedostane text zprávy ani podklady', async () => {
  const { stav, volej } = sestava();
  await volej({ uloha: 'absence_upozorneni', text: TEXT, fakta: { tajne: 'hodnota-z-podkladu' } });
  const vse = stav.logy.join('\n');
  assert.ok(vse.includes('absence_upozorneni'));
  assert.ok(!vse.includes('docházce') && !vse.includes('hodnota-z-podkladu') && !vse.includes('Vážení'));
});

test('zadání: ověření vstupu', () => {
  assert.throws(() => overVstup(null), ChybaVstupu);
  assert.throws(() => overVstup({ uloha: 'vyzva_68', text: TEXT }), ChybaVstupu);
  assert.throws(() => overVstup({ uloha: 'prospech', text: '   ' }), ChybaVstupu);
  assert.deepEqual(overVstup({ uloha: 'prospech', text: TEXT }).fakta, {});
  assert.ok(sestavZadani({ uloha: 'ivp', text: TEXT, fakta: {} }).system.includes('individuálního vzdělávacího plánu'));
});

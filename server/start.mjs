// Spuštění serveru. Nastavení přes proměnné prostředí:
//   PORT             port (výchozí 8080)
//   REZIM            ukazka (výchozí; smyšlená data, přihlášení bez hesla) | skola (účty s hesly)
//   DATA             soubor databáze (výchozí data/skola.sqlite; pro ukázku data/ukazka.sqlite)
//   AI_ADRESA        adresa služby pro formulace od AI (nepovinné)
//   AI_ZDROJ         hodnota hlavičky Origin, kterou služba AI očekává (nepovinné)
//   BEZPECNE_COOKIE  1 = cookie jen přes HTTPS (nastavte vždy, když server běží za HTTPS)

import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { spust } from './server.mjs';

const rezim = process.env.REZIM === 'skola' ? 'skola' : 'ukazka';
const cestaDb = process.env.DATA ?? (rezim === 'skola' ? 'data/skola.sqlite' : 'data/ukazka.sqlite');
if (cestaDb !== ':memory:') mkdirSync(dirname(cestaDb), { recursive: true });

const beh = await spust({
  port: Number(process.env.PORT ?? 8080),
  cestaDb,
  rezim,
  ai: process.env.AI_ADRESA ? { adresa: process.env.AI_ADRESA, zdroj: process.env.AI_ZDROJ ?? '' } : null,
  bezpecneCookie: process.env.BEZPECNE_COOKIE === '1',
  log: (radek) => console.error(radek),
});

console.log(`Školní agent běží na ${beh.adresa} (režim ${rezim}, data ${cestaDb})`);
if (rezim === 'skola' && !beh.ucty.seznam().length) {
  console.log('Zatím neexistuje žádný účet. Založte je příkazem: node tools/ucty.mjs zaloz-vse');
}

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, async () => {
    await beh.zavri();
    process.exit(0);
  });
}

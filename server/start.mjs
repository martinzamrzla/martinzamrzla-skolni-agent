// Spuštění serveru. Nastavení přes proměnné prostředí:
//   PORT             port (výchozí 8080)
//   REZIM            ukazka (výchozí; smyšlená data, přihlášení bez hesla) | skola (účty s hesly)
//   DATA             soubor databáze (výchozí data/skola.sqlite; pro ukázku data/ukazka.sqlite)
//   AI_MODEL         ID modelu nebo inferenčního profilu v Amazon Bedrock; server ho volá přímo
//   AI_STROP_USD     denní strop útraty za AI v USD (výchozí 1)
//   AI_ADRESA        místo AI_MODEL: adresa samostatné služby z adresáře service/
//   AI_ZDROJ         hodnota hlavičky Origin, kterou tato služba očekává
//   VEREJNA_UKAZKA   1 = veřejná ukázka, do které nejde nahrát vlastní data
//   PISKOVISTE       1 = veřejná ukázka, kde má každý návštěvník vlastní kopii školy v paměti
//   BEZPECNE_COOKIE  1 = cookie jen přes HTTPS (nastavte vždy, když server běží za HTTPS)

import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { aiBedrock, aiSluzba, modelBedrock } from './ai.mjs';
import { spust } from './server.mjs';

const rezim = process.env.REZIM === 'skola' ? 'skola' : 'ukazka';
const cestaDb = process.env.DATA ?? (rezim === 'skola' ? 'data/skola.sqlite' : 'data/ukazka.sqlite');
if (cestaDb !== ':memory:') mkdirSync(dirname(cestaDb), { recursive: true });

const log = (radek) => console.error(radek);
let ai = null;
if (process.env.AI_MODEL) {
  const strop = Number(process.env.AI_STROP_USD ?? 1);
  ai = async (uloziste) => aiBedrock({ model: await modelBedrock(process.env.AI_MODEL, process.env.AWS_REGION), uloziste, denniStropUsd: strop, log });
} else if (process.env.AI_ADRESA) {
  ai = () => aiSluzba(process.env.AI_ADRESA, process.env.AI_ZDROJ ?? '');
}

const beh = await spust({
  port: Number(process.env.PORT ?? 8080),
  cestaDb,
  rezim,
  ai,
  bezNahravani: process.env.VEREJNA_UKAZKA === '1',
  piskoviste: process.env.PISKOVISTE === '1',
  bezpecneCookie: process.env.BEZPECNE_COOKIE === '1',
  log,
});

console.log(`Školní agent běží na ${beh.adresa} (režim ${rezim}, data ${cestaDb}, AI: ${beh.ai ? beh.ai.popis : 'vypnutá'})`);
if (rezim === 'skola' && !beh.ucty.seznam().length) {
  console.log('Zatím neexistuje žádný účet. Založte je příkazem: node tools/ucty.mjs zaloz-vse');
}

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, async () => {
    await beh.zavri();
    process.exit(0);
  });
}

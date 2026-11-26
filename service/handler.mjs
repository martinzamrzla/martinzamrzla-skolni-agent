// Služba pro AWS Lambda (adresa funkce). Přijme text se značkami, zavolá model
// přes Bedrock a vrátí upravenou formulaci. Hlídá denní strop útraty.
// Obsah zpráv neukládá ani nezapisuje do logů.

import { ChybaVstupu, overVstup, sestavZadani } from './zadani.mjs';

// Hlavičky CORS přidává adresa funkce podle nastavení v template.yaml.
// Funkce je sama neposílá, aby se v odpovědi neobjevily dvakrát.
const odpoved = (stav, telo) => ({
  statusCode: stav,
  headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  body: JSON.stringify(telo),
});

// model(zadani) -> { text, vstupTokeny, vystupTokeny }
// pocitadlo.utrataDnes(den) -> USD;  pocitadlo.pricti(den, usd)
export function vytvorHandler({ model, pocitadlo, nastaveni, log = console.log, ted = () => new Date() }) {
  return async function handler(udalost) {
    const metoda = udalost.requestContext?.http?.method ?? 'POST';
    const zdroj = udalost.headers?.origin ?? '';
    // Kontrolu původu jde obejít mimo prohlížeč; skutečnou ochranou je strop útraty.
    if (!nastaveni.povoleneZdroje.includes(zdroj)) return odpoved(403, { chyba: 'Volání z této adresy není povoleno.' });
    if (metoda === 'OPTIONS') return odpoved(204, {});
    if (metoda !== 'POST') return odpoved(405, { chyba: 'Použijte POST.' });

    let vstup;
    try {
      const surove = udalost.isBase64Encoded ? Buffer.from(udalost.body ?? '', 'base64').toString('utf8') : udalost.body;
      vstup = overVstup(JSON.parse(surove ?? 'null'));
    } catch (chyba) {
      return odpoved(400, { chyba: chyba instanceof ChybaVstupu ? chyba.message : 'Požadavek není platný JSON.' });
    }

    const den = ted().toISOString().slice(0, 10);
    const utrata = await pocitadlo.utrataDnes(den);
    if (utrata >= nastaveni.denniStropUsd) {
      log(JSON.stringify({ udalost: 'strop', den, utrata }));
      return odpoved(429, { chyba: 'Denní limit AI je vyčerpaný. Návrh zůstává ze šablony.' });
    }

    try {
      const vysledek = await model(sestavZadani(vstup));
      const cena =
        (vysledek.vstupTokeny * nastaveni.cenaVstupUsdZaMilion + vysledek.vystupTokeny * nastaveni.cenaVystupUsdZaMilion) / 1e6;
      await pocitadlo.pricti(den, cena);
      // Do logu jen druh úlohy a spotřeba, nikdy text.
      log(JSON.stringify({ udalost: 'hotovo', uloha: vstup.uloha, vstupTokeny: vysledek.vstupTokeny, vystupTokeny: vysledek.vystupTokeny, cena }));
      return odpoved(200, { text: vysledek.text });
    } catch (chyba) {
      log(JSON.stringify({ udalost: 'chyba_modelu', nazev: chyba.name }));
      const vytizeno = chyba.name === 'ThrottlingException';
      return odpoved(vytizeno ? 503 : 502, { chyba: vytizeno ? 'AI je teď vytížená, zkuste to za chvíli.' : 'AI neodpověděla.' });
    }
  };
}

// ---- skutečné napojení na AWS; načte se až v Lambdě ----

let skutecny;
export async function handler(udalost) {
  if (!skutecny) {
    const { BedrockRuntimeClient, ConverseCommand } = await import('@aws-sdk/client-bedrock-runtime');
    const { DynamoDBClient, GetItemCommand, UpdateItemCommand } = await import('@aws-sdk/client-dynamodb');
    const bedrock = new BedrockRuntimeClient({});
    const db = new DynamoDBClient({});
    const tabulka = process.env.TABULKA;
    skutecny = vytvorHandler({
      nastaveni: {
        povoleneZdroje: (process.env.POVOLENE_ZDROJE ?? '').split(',').map((s) => s.trim()).filter(Boolean),
        denniStropUsd: Number(process.env.DENNI_STROP_USD ?? '0.5'),
        cenaVstupUsdZaMilion: Number(process.env.CENA_VSTUP ?? '3.3'),
        cenaVystupUsdZaMilion: Number(process.env.CENA_VYSTUP ?? '16.5'),
      },
      async model({ system, user }) {
        const r = await bedrock.send(
          new ConverseCommand({
            modelId: process.env.MODEL_ID,
            system: [{ text: system }],
            messages: [{ role: 'user', content: [{ text: user }] }],
            inferenceConfig: { maxTokens: 1500, temperature: 0.3 },
          }),
        );
        return {
          text: (r.output?.message?.content ?? []).map((c) => c.text ?? '').join('').trim(),
          vstupTokeny: r.usage?.inputTokens ?? 0,
          vystupTokeny: r.usage?.outputTokens ?? 0,
        };
      },
      pocitadlo: {
        async utrataDnes(den) {
          const r = await db.send(new GetItemCommand({ TableName: tabulka, Key: { den: { S: den } } }));
          return Number(r.Item?.utrata?.N ?? '0');
        },
        async pricti(den, usd) {
          await db.send(
            new UpdateItemCommand({
              TableName: tabulka,
              Key: { den: { S: den } },
              UpdateExpression: 'ADD utrata :u, volani :j SET vyprsi = if_not_exists(vyprsi, :v)',
              ExpressionAttributeValues: {
                ':u': { N: usd.toFixed(6) },
                ':j': { N: '1' },
                ':v': { N: String(Math.floor(Date.now() / 1000) + 90 * 86400) },
              },
            }),
          );
        },
      },
    });
  }
  return skutecny(udalost);
}

// Formulace od AI. Server posílá do modelu jen text se značkami a podklady bez jmen
// (viz skola.mjs). Dvě cesty k modelu:
//   aiBedrock  – server volá Amazon Bedrock přímo a sám hlídá denní strop útraty
//   aiSluzba   – server volá samostatnou službu z adresáře service/ (Lambda)

import { ChybaVstupu, overVstup, sestavZadani } from '../service/zadani.mjs';

export class ChybaAi extends Error {
  constructor(stav, zprava) {
    super(zprava);
    this.stav = stav;
  }
}

export function aiSluzba(adresa, zdroj = '') {
  return {
    popis: 'samostatná služba',
    async volej(pozadavek) {
      let odpoved;
      let data;
      try {
        odpoved = await fetch(adresa, {
          method: 'POST',
          headers: { 'content-type': 'application/json', ...(zdroj ? { origin: zdroj } : {}) },
          body: JSON.stringify(pozadavek),
          signal: AbortSignal.timeout(30_000),
        });
        data = await odpoved.json().catch(() => ({}));
      } catch (chyba) {
        throw new ChybaAi(502, `AI se nepodařilo zavolat: ${chyba.message}`);
      }
      if (!odpoved.ok) throw new ChybaAi(odpoved.status === 429 ? 429 : 502, data.chyba || `AI odpověděla chybou ${odpoved.status}.`);
      return data.text;
    },
  };
}

// model(zadani) -> { text, vstupTokeny, vystupTokeny }
// Útrata se počítá z tokenů a ukládá po dnech do databáze školy, takže strop
// platí i po restartu serveru. Ceny jsou v USD za milion tokenů.
export function aiBedrock({ model, uloziste, denniStropUsd, cenaVstup = 3.3, cenaVystup = 16.5, odhadVolaniUsd = 0.05, ted = () => new Date(), log = () => {} }) {
  let rozpracovano = 0;
  const klic = () => `ai-utrata:${ted().toISOString().slice(0, 10)}`;
  const stav = () => uloziste.hodnota(klic()) ?? { utrata: 0, volani: 0 };
  return {
    popis: 'Amazon Bedrock',
    utrataDnes: () => stav(),
    async volej(pozadavek) {
      let vstup;
      try {
        vstup = overVstup(pozadavek);
      } catch (chyba) {
        throw new ChybaAi(400, chyba instanceof ChybaVstupu ? chyba.message : 'Požadavek pro AI není platný.');
      }
      // Souběžná volání si strop rezervují předem, aby ho společně nepřekročila.
      if (stav().utrata + (rozpracovano + 1) * odhadVolaniUsd > denniStropUsd) {
        log(JSON.stringify({ udalost: 'ai_strop', ...stav() }));
        throw new ChybaAi(429, 'Denní limit AI je vyčerpaný. Návrh zůstává ze šablony; zítra to půjde znovu.');
      }
      rozpracovano += 1;
      try {
        const vysledek = await model(sestavZadani(vstup));
        const cena = (vysledek.vstupTokeny * cenaVstup + vysledek.vystupTokeny * cenaVystup) / 1e6;
        const s = stav();
        uloziste.nastavHodnotu(klic(), { utrata: s.utrata + cena, volani: s.volani + 1 });
        // Do logu jen druh úlohy a spotřeba, nikdy text.
        log(JSON.stringify({ udalost: 'ai_hotovo', uloha: vstup.uloha, vstupTokeny: vysledek.vstupTokeny, vystupTokeny: vysledek.vystupTokeny, cena }));
        return vysledek.text;
      } catch (chyba) {
        if (chyba instanceof ChybaAi) throw chyba;
        log(JSON.stringify({ udalost: 'ai_chyba', nazev: chyba.name }));
        throw new ChybaAi(chyba.name === 'ThrottlingException' ? 503 : 502, chyba.name === 'ThrottlingException' ? 'AI je teď vytížená, zkuste to za chvíli.' : 'AI neodpověděla.');
      } finally {
        rozpracovano -= 1;
      }
    },
  };
}

// Skutečné volání Bedrocku. Balíček AWS SDK se načte, jen když je AI zapnutá.
export async function modelBedrock(modelId, region) {
  const { BedrockRuntimeClient, ConverseCommand } = await import('@aws-sdk/client-bedrock-runtime');
  const klient = new BedrockRuntimeClient(region ? { region } : {});
  return async ({ system, user }) => {
    const r = await klient.send(
      new ConverseCommand({
        modelId,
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
  };
}

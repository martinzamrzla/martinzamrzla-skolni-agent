# Ochrana dat

Agent pracuje s údaji žáků, z velké části nezletilých, a s citlivými informacemi (podpůrná opatření, důvody IVP). Tento dokument říká, kde data jsou, co odchází ven a co musí být hotové před prací se skutečnými daty.

## Kde data jsou ve verzi 0.1

- **Data školy** (žáci, absence, známky): jen v paměti okna prohlížeče. Po zavření zmizí. Na server se neposílají.
- **Návrhy a záznam**: v úložišti prohlížeče na počítači uživatele. Návrhy obsahují jména. Smazat je jde v Nastavení.
- **Ukázková data**: součást aplikace, jména jsou vymyšlená.

## Co odchází do jazykového modelu

Jen když uživatel klikne na Vylepšit formulaci a je nastavená adresa služby:

- text návrhu se značkami místo jména žáka, třídy, podpisu a školy,
- podklady bez jmen (počty hodin, procenta, průměry, názvy předmětů),
- druh úlohy.

Pojistky:

1. Před odesláním aplikace projde text proti seznamu jmen žáků, zákonných zástupců a učitelů. Najde-li jméno, text neodešle.
2. Služba odmítne text s e-mailovou adresou.
3. Služba obsah neukládá a do logů píše jen druh úlohy a spotřebu.
4. Odpověď modelu prochází kontrolou; neprojde-li, zůstává původní text.

Meze: hledání jmen zachytí jména ze seznamu školy v běžných pádech. Nezachytí přezdívky, jména lidí mimo seznam ani popis, podle kterého jde žáka poznat („jediný vozíčkář ve třídě“). Dokumenty s více jmény (podklad ke klasifikaci, tematický plán) a výzva podle § 68 se do modelu neposílají vůbec.

## Co musí být hotové před skutečnými daty

- Přihlášení a oprávnění na serveru; dnes se role přepínají tlačítkem.
- Smlouva o zpracování osobních údajů mezi školou (správce) a dodavatelem (zpracovatel) a záznam o tom, kde data jsou.
- Uložení návrhů a záznamu na serveru v regionu EU místo úložiště prohlížeče, s lhůtami pro mazání.
- Posouzení s pověřencem školy, zda je potřeba posouzení vlivu na ochranu osobních údajů.
- Posouzení s právníkem, jak se na agenta vztahuje evropské nařízení o umělé inteligenci. Agent je navržený tak, aby o žácích nerozhodoval a nehodnotil je: známku ani opatření nenavrhuje model, ale pravidla školy, a rozhoduje člověk.
- Ověření podmínek AWS Bedrock pro zpracování dat v EU a vypnutého logování obsahu volání.

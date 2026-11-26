# Ochrana dat

Agent pracuje s údaji žáků, z velké části nezletilých, a s citlivými informacemi (podpůrná opatření, důvody IVP). Tento dokument říká, kde data jsou, co odchází ven a co musí být hotové před prací se skutečnými daty.

## Kde data jsou ve verzi 0.2

- **Data školy, návrhy a záznam**: v jednom souboru databáze na serveru. Návrhy obsahují jména a adresáty.
- **V prohlížeči**: jen výřez dat přihlášeného, a jen v paměti otevřené stránky. Do úložiště prohlížeče se neukládá nic.
- **Kdo co vidí**: vedení celou školu; třídní učitel svou třídu; vyučující v cizí třídě jen docházku a známky ze svého předmětu. Kontakty na zákonné zástupce a data narození do prohlížeče neodcházejí; adresáty určuje server a jsou vidět jen u návrhu.
- **Návrh vidí** jeho autor, třídní učitel dotčené třídy a vedení.
- **Záznam** říká, kdo co udělal a kdy. Texty zpráv v něm nejsou.
- **Ukázková data**: součást aplikace, jména jsou vymyšlená.

## Co odchází do jazykového modelu

Jen když uživatel klikne na Vylepšit formulaci a na serveru je nastavená adresa služby. Volání dělá server, ne prohlížeč:

- text návrhu se značkami místo jména žáka, třídy, podpisu a školy,
- podklady bez jmen (počty hodin, procenta, průměry, názvy předmětů),
- druh úlohy.

Pojistky:

1. Před odesláním server projde text proti seznamu jmen žáků, zákonných zástupců a učitelů celé školy. Najde-li jméno, text neodešle.
2. Služba odmítne text s e-mailovou adresou.
3. Služba obsah neukládá a do logů píše jen druh úlohy a spotřebu.
4. Odpověď modelu prochází kontrolou; neprojde-li, zůstává původní text.

Meze: hledání jmen zachytí jména ze seznamu školy v běžných pádech. Nezachytí přezdívky, jména lidí mimo seznam ani popis, podle kterého jde žáka poznat („jediný vozíčkář ve třídě“). Dokumenty s více jmény (podklad ke klasifikaci, tematický plán) a výzva podle § 68 se do modelu neposílají vůbec.

## Co musí být hotové před skutečnými daty

- Nasazení za HTTPS v ostrém režimu s hesly (`docs/nasazeni.md`); ukázkový režim se skutečnými daty nikdy.
- Zálohy databáze a lhůty pro mazání návrhů a záznamu.
- Smlouva o zpracování osobních údajů mezi školou (správce) a dodavatelem (zpracovatel) a záznam o tom, kde data jsou.
- Posouzení s pověřencem školy, zda je potřeba posouzení vlivu na ochranu osobních údajů.
- Posouzení s právníkem, jak se na agenta vztahuje evropské nařízení o umělé inteligenci. Agent je navržený tak, aby o žácích nerozhodoval a nehodnotil je: známku ani opatření nenavrhuje model, ale pravidla školy, a rozhoduje člověk.
- Ověření podmínek AWS Bedrock pro zpracování dat v EU a vypnutého logování obsahu volání.
- Nezávislá bezpečnostní prověrka serveru.

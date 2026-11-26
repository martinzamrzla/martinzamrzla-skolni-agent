"""Průchod aplikací v prohlížeči. Spuštění:
    node tools/server.mjs 8123 --zkusebni-ai &
    python3 tools/prochazka.py http://localhost:8123 /tmp/snimky
Projde role a moduly, ověří klíčové texty a uloží snímky obrazovky."""
import sys
from playwright.sync_api import sync_playwright

adresa = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:8123"
snimky = sys.argv[2] if len(sys.argv) > 2 else "/tmp/snimky"
kontroly = []
chyby = []


def over(podminka, popis):
    kontroly.append((bool(podminka), popis))
    if not podminka:
        print("SELHALO:", popis)


with sync_playwright() as p:
    prohlizec = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
    kontext = prohlizec.new_context(viewport={"width": 1360, "height": 900})
    kontext.grant_permissions(["clipboard-read", "clipboard-write"])
    s = kontext.new_page()
    s.on("console", lambda m: chyby.append(m.text) if m.type == "error" else None)
    s.on("pageerror", lambda e: chyby.append(str(e)))
    s.goto(adresa)
    s.wait_for_selector("h1")

    # 1. Učitelka, třídní 2.B
    over(s.locator("h1").inner_text() == "Co dnes čeká na vás", "přehled se načte")
    over(s.locator(".ukol").count() == 10, f"třídní 2.B má 10 úkolů (je {s.locator('.ukol').count()})")
    s.screenshot(path=f"{snimky}/01-prehled-ucitel.png", full_page=True)

    # 2. Návrh důtky ředitele: třídní připraví, schválit nesmí
    s.locator(".ukol", has_text="neomluvené hodiny 11").get_by_role("button").click()
    text = s.locator("#text-navrhu").input_value()
    over("důtka ředitele školy" in text and "[ZAK]" not in text and "[UCITEL]" not in text, "oznámení důtky má dosazené údaje")
    over("Mgr. Alena Kovářová" in text, "důtku ředitele podepisuje ředitelka")
    over(s.get_by_role("button", name="Schválit").is_disabled(), "třídní nesmí schválit důtku ředitele")
    over(s.get_by_role("button", name="Vylepšit formulaci").is_disabled(), "bez služby je AI vypnutá")
    s.screenshot(path=f"{snimky}/02-navrh-dutka.png", full_page=True)

    # 3. Absence: rozbalit žáka
    s.get_by_role("button", name="Absence a opatření").click()
    over(s.locator("tbody tr.klik").count() == 24, "2.B má 24 žáků")
    s.locator("tr.klik", has_text="neomluvené hodiny: 11").click()
    over(s.locator(".detail .mira").count() == 7, "detail ukazuje 7 předmětů")
    s.screenshot(path=f"{snimky}/03-absence.png", full_page=True)

    # 4. Zpráva o docházce: upravit text a hned schválit (kliknutí se nesmí ztratit)
    s.locator("tr.klik", has_text="bez omluvenky po lhůtě").click()
    s.get_by_role("button", name="Připravit zprávu o docházce").click()
    pole = s.locator("#text-navrhu")
    over("Stav k 26. 11. 2026" in pole.input_value(), "zpráva o docházce má stav k datu")
    pole.fill(pole.input_value() + "\nP. S. Děkuji za spolupráci.")
    s.get_by_role("button", name="Schválit").click()
    over(s.locator(".stitek.dobre", has_text="Schváleno").count() == 1, "upravený návrh jde schválit jedním kliknutím")
    over("Děkuji za spolupráci" in s.locator("#text-navrhu").input_value(), "úprava textu zůstala")
    s.get_by_role("button", name="Zkopírovat text").click()
    over("Děkuji za spolupráci" in s.evaluate("navigator.clipboard.readText()"), "text je ve schránce")
    s.get_by_role("button", name="Označit jako odeslané").click()
    over(s.locator(".stitek.dobre", has_text="Odesláno").count() == 1, "návrh je označen jako odeslaný")

    # 5. Hodnocení a podklad
    s.get_by_role("button", name="Hodnocení").click()
    s.get_by_role("button", name="Český jazyk 2.B").click()
    over(s.locator("tbody tr").count() == 24, "hodnocení ukazuje 24 žáků")
    over(s.locator(".stitek.pozor", has_text="na hraně 2 / 3").count() >= 1, "žák na hraně 2/3 je označen")
    s.screenshot(path=f"{snimky}/04-hodnoceni.png", full_page=True)
    s.get_by_role("button", name="Připravit podklad ke klasifikační poradě").click()
    over("na hraně 2/3" in s.locator("#text-navrhu").input_value(), "podklad obsahuje žáka na hraně")

    # 6. Plány: IVP/PLPP a tematický plán
    s.get_by_role("button", name="Plány a podpora žáků").click()
    over(s.locator("tbody tr").count() == 2, "třídní 2.B vidí 2 plány podpory")
    s.get_by_role("button", name="Rozvrhnout do týdnů").click()
    over("Témata potřebují 58 h" in s.locator(".poznamka").first.inner_text(), "tematický plán spočítá hodiny")
    s.screenshot(path=f"{snimky}/05-plany.png", full_page=True)
    s.get_by_role("button", name="Uložit jako návrh").click()
    over("Tematický plán" in s.locator("h1").inner_text(), "tematický plán je ve frontě")

    # 7. Zprávy: pozvánka; chybějící žák ohlásí chybu
    s.get_by_role("button", name="Zprávy a zápisy").click()
    s.get_by_role("button", name="Vytvořit návrh").click()
    over(s.locator(".hlaska.zle").count() == 1, "pozvánka bez žáka ohlásí chybu")
    s.locator("#f-zak").select_option(index=3)
    s.locator("#f-duvod").fill("opakované pozdní příchody")
    s.locator("#f-termin").fill("3. 12. 2026 v 15:30")
    s.get_by_role("button", name="Vytvořit návrh").click()
    over("opakované pozdní příchody" in s.locator("#text-navrhu").input_value(), "pozvánka obsahuje důvod")

    # 8. AI se zkušební službou: úspěch i odmítnutí kontrolou
    s.get_by_role("button", name="Nastavení").click()
    s.locator("#n-ai").fill(f"{adresa}/ai")
    s.locator("#n-ai").blur()
    s.get_by_role("button", name="Co čeká na vás").click()
    s.locator(".ukol", has_text="hrozí nedostatečná").get_by_role("button").click()
    s.get_by_role("button", name="Vylepšit formulaci").click()
    s.wait_for_selector(".hlaska")
    over(s.locator("#text-navrhu").input_value().startswith("Vážení,"), "formulace od AI se přijme")
    over("formulace od AI" in s.locator(".karta").inner_text(), "u návrhu je vidět, že text psala AI")
    over("Mgr. Jana Horáková" in s.locator("#text-navrhu").input_value(), "po AI jsou zpět dosazená jména")
    s.get_by_role("button", name="Nastavení").click()
    s.locator("#n-ai").fill(f"{adresa}/ai?vada=cislo")
    s.locator("#n-ai").blur()
    s.get_by_role("button", name="Ke schválení").click()
    s.locator("tr.klik", has_text="Informace o prospěchu").click()
    pred = s.locator("#text-navrhu").input_value()
    s.get_by_role("button", name="Vylepšit formulaci").click()
    s.wait_for_selector(".poznamka.zle")
    over("48" in s.locator(".poznamka.zle").inner_text(), "kontrola odmítne číslo, které v podkladech není")
    over(s.locator("#text-navrhu").input_value() == pred, "po odmítnutí zůstal původní text")
    s.screenshot(path=f"{snimky}/06-ai-odmitnuto.png", full_page=True)
    # Text se jménem do AI neodejde
    s.locator("#text-navrhu").fill(pred + "\nMluvil jsem i s paní Horákovou.")
    s.locator("#text-navrhu").blur()
    s.get_by_role("button", name="Vylepšit formulaci").click()
    over("obsahuje jména" in s.locator(".hlaska.zle").inner_text(), "text se jménem se do AI neposílá")

    # 9. Ředitelka: výzva podle § 68 a schválení důtky
    s.get_by_role("button", name="Ředitel").click()
    s.get_by_role("button", name="Co čeká na vás").click()
    over(s.locator(".ukol").count() == 4, f"ředitelka má 4 úkoly (je {s.locator('.ukol').count()})")
    s.screenshot(path=f"{snimky}/07-prehled-reditel.png", full_page=True)
    s.locator(".ukol", has_text="dnů bez omluvy v řadě").get_by_role("button").click()
    vyzva = s.locator("#text-navrhu").input_value()
    over("10 dnů od doručení" in vyzva and "§ 68 odst. 2" in vyzva, "výzva má zákonnou lhůtu")
    over("zletilý" in s.locator(".karta").inner_text(), "u výzvy je upozornění na zletilost")
    over(s.get_by_role("button", name="Vylepšit formulaci").is_disabled(), "právní text se do AI nenabízí")
    s.screenshot(path=f"{snimky}/08-vyzva.png", full_page=True)
    s.get_by_role("button", name="Schválit").click()
    over(s.locator(".stitek.dobre", has_text="Schváleno").count() == 1, "ředitelka výzvu schválí")
    s.get_by_role("button", name="Ke schválení").click()
    s.locator("tr.klik", has_text="důtka ředitele školy").click()
    s.get_by_role("button", name="Schválit").click()
    over(s.locator(".stitek.dobre", has_text="Schváleno").count() == 1, "ředitelka schválí důtku připravenou třídní")

    # 10. Zástupce: celá škola, zápis z porady s úkoly
    s.get_by_role("button", name="Zástupce").click()
    s.get_by_role("button", name="Hodnocení").click()
    over(s.locator("tbody tr").count() == 28, "zástupce vidí 28 úvazků")
    s.locator("tr.klik", has_text="Fyzika").nth(2).click()
    s.screenshot(path=f"{snimky}/09-hodnoceni-vedeni.png", full_page=True)
    s.get_by_role("button", name="Zprávy a zápisy").click()
    s.get_by_role("button", name="Zápis z porady").click()
    s.locator("#f-body").fill("Stav klasifikace před uzávěrkou\nAbsence ve 4.A")
    s.locator("[data-ukol='0'][data-cast='co']").fill("Doplnit známky z fyziky ve 3.A")
    s.locator("[data-ukol='0'][data-cast='kdo']").fill("O. Fiala")
    s.locator("[data-ukol='0'][data-cast='termin']").fill("2026-11-20")
    s.get_by_role("button", name="Vytvořit návrh").click()
    over("Doplnit známky z fyziky ve 3.A (O. Fiala, do 20. 11. 2026)" in s.locator("#text-navrhu").input_value(), "zápis z porady má úkol")
    s.get_by_role("button", name="Schválit").click()
    s.get_by_role("button", name="Zprávy a zápisy").click()
    over(s.locator("td.zle", has_text="20. 11. 2026").count() == 1, "úkol z porady po termínu je zvýrazněn")
    s.get_by_role("button", name="Absence a opatření").click()
    s.get_by_role("button", name="4.A").click()
    s.screenshot(path=f"{snimky}/10-absence-4A.png", full_page=True)

    # 11. Záznam a změna školního řádu
    s.get_by_role("button", name="Záznam").click()
    zaznam = s.locator("tbody").inner_text()
    over("schválil" in zaznam and "přijal formulaci od AI" in zaznam, "záznam eviduje schválení i AI")
    over("Děkuji za spolupráci" not in zaznam, "záznam neobsahuje text zpráv")
    s.screenshot(path=f"{snimky}/11-zaznam.png", full_page=True)
    s.get_by_role("button", name="Nastavení").click()
    s.locator("#n-limitAbsenceProcent").fill("20")
    s.locator("#n-limitAbsenceProcent").blur()
    s.screenshot(path=f"{snimky}/12-nastaveni.png", full_page=True)
    s.get_by_role("button", name="Co čeká na vás").click()
    over(s.locator(".ukol").count() > 15, f"přísnější limit přidá úkoly (je {s.locator('.ukol').count()})")

    # 12. Stav přežije nové načtení, pak úklid
    s.reload()
    s.wait_for_selector("h1")
    s.get_by_role("button", name="Ke schválení").click()
    over(s.locator("tbody tr").count() >= 7, "návrhy přežijí nové načtení stránky")
    s.get_by_role("button", name="Nastavení").click()
    s.get_by_role("button", name="Smazat návrhy a záznam").click()

    # 13. Telefon
    m = kontext.new_page()
    m.set_viewport_size({"width": 390, "height": 800})
    m.goto(adresa)
    m.wait_for_selector("h1")
    presah = m.evaluate("document.documentElement.scrollWidth - window.innerWidth")
    over(presah <= 0, f"na telefonu stránka nepřetéká do šířky (přesah {presah}px)")
    m.screenshot(path=f"{snimky}/13-telefon.png")
    prohlizec.close()

over(not chyby, f"konzole bez chyb ({chyby[:3]})")
ok = sum(1 for k in kontroly if k[0])
print(f"{ok} z {len(kontroly)} kontrol v pořádku")
sys.exit(0 if ok == len(kontroly) else 1)

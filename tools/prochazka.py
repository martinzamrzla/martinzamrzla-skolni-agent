"""Průchod aplikací ve třech prohlížečích najednou: učitelka, ředitelka a zástupce.
Ověřuje hlavně to, že změna jednoho je u druhého vidět bez obnovení stránky.

    node tools/zkusebni-ai.mjs 8124 &
    PORT=8123 DATA=:memory: PISKOVISTE=1 AI_ADRESA=http://localhost:8124/ai npm start &
    python3 tools/prochazka.py http://localhost:8123 /tmp/snimky
"""
import re
import sys
from playwright.sync_api import sync_playwright, expect

adresa = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:8123"
snimky = sys.argv[2] if len(sys.argv) > 2 else "/tmp/snimky"
kontroly = []
chyby = []


def over(podminka, popis):
    kontroly.append((bool(podminka), popis))
    if not podminka:
        print("SELHALO:", popis)


def ceka(lokator, popis, **co):
    """Počká, až se prvek sám objeví (bez obnovení stránky)."""
    try:
        if "text" in co:
            expect(lokator).to_contain_text(co["text"], timeout=4000)
        elif "pocet" in co:
            expect(lokator).to_have_count(co["pocet"], timeout=4000)
        else:
            expect(lokator).to_be_visible(timeout=4000)
        over(True, popis)
    except AssertionError:
        over(False, popis)


def hodnota(lokator, kus, popis):
    """Počká, až pole obsahuje daný text (akce jdou přes server, výsledek přijde za okamžik)."""
    try:
        expect(lokator).to_have_value(re.compile(re.escape(kus)), timeout=4000)
        over(True, popis)
    except AssertionError:
        over(False, popis)


def vedle_sebe(cesta, leva, prava):
    from PIL import Image
    import io
    a = Image.open(io.BytesIO(leva.screenshot()))
    b = Image.open(io.BytesIO(prava.screenshot()))
    platno = Image.new("RGB", (a.width + b.width + 12, max(a.height, b.height)), (94, 242, 255))
    platno.paste(a, (0, 0))
    platno.paste(b, (a.width + 12, 0))
    platno.save(cesta)


with sync_playwright() as p:
    prohlizec = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])

    def okno(sirka=1180, vyska=860, cesta=""):
        kontext = prohlizec.new_context(viewport={"width": sirka, "height": vyska}, locale="cs-CZ")
        kontext.grant_permissions(["clipboard-read", "clipboard-write"])
        s = kontext.new_page()
        # Odpověď 401 před přihlášením a 409 při souběžné úpravě jsou očekávané; jiné chyby v konzoli ne.
        s.on("console", lambda m: chyby.append(m.text) if m.type == "error" and "401" not in m.text and "409" not in m.text else None)
        s.on("pageerror", lambda e: chyby.append(str(e)))
        s.goto(adresa + cesta)
        s.wait_for_selector("h1")
        return s

    # 0. Předvedení: učitelka a ředitelka vedle sebe na jedné obrazovce
    d = okno(1440, 900)
    over(d.locator("h1").inner_text() == "Školní agent: ukázka", "veřejná ukázka začíná úvodní obrazovkou")
    d.screenshot(path=f"{snimky}/00-uvod.png")
    d.get_by_role("button", name="Spustit předvedení").click()
    d.wait_for_url("**/predvedeni.html?skola=*")
    levy = d.frame_locator("#levy")
    pravy = d.frame_locator("#pravy")
    ceka(d.locator("#popis-levy"), "levý panel patří třídní učitelce", text="Mgr. Jana Horáková, třídní učitelka 2.B")
    ceka(d.locator("#popis-pravy"), "pravý panel patří ředitelce", text="Mgr. Alena Kovářová, ředitelka školy")
    ceka(levy.locator(".ukol"), "učitelka je v panelu přihlášena sama", pocet=10)
    ceka(pravy.locator(".ukol"), "ředitelka je v panelu přihlášena sama", pocet=4)
    ceka(levy.locator(".spojeni"), "oba panely jsou ve stejné škole", text="Právě přihlášeno: 2")
    over(levy.get_by_role("button", name="Přepnout osobu").count() == 0, "v panelu se osoba nepřepíná")
    levy.locator(".ukol", has_text="neomluvené hodiny 11").get_by_role("button").click()
    hodnota(levy.locator("#text-navrhu"), "důtka ředitele školy", "vlevo vznikl návrh důtky")
    ceka(pravy.locator(".hlaska"), "vpravo naskočilo oznámení o novém návrhu", text="Nový návrh ke schválení")
    ceka(pravy.locator(".moduly .pocet").nth(1), "vpravo naskočil počet Ke schválení", text="1")
    d.screenshot(path=f"{snimky}/00-predvedeni.png")
    pravy.locator(".ukol", has_text="neomluvené hodiny 11").get_by_role("button", name="Otevřít návrh").click()
    pravy.get_by_role("button", name="Schválit").click()
    ceka(levy.locator(".stitek.dobre", has_text="Schváleno"), "vlevo se návrh sám přepnul na Schváleno")
    d.screenshot(path=f"{snimky}/00-predvedeni-schvaleno.png")
    # Jiný návštěvník má vlastní kopii školy a z té první nic nevidí.
    d2 = okno()
    d2.get_by_role("button", name="Projít si agenta v jedné roli").click()
    d2.wait_for_url("**/?skola=*")
    over(d2.url.split("skola=")[1] != d.url.split("skola=")[1], "druhý návštěvník dostal jinou školu")
    d2.get_by_role("button", name="Mgr. Alena Kovářová").click()
    d2.wait_for_selector(".ukol")
    over(d2.locator(".ukol").count() == 4 and d2.locator(".moduly .pocet").count() == 1, "v jeho škole žádný cizí návrh není")
    d.get_by_role("button", name="Začít znovu").click()
    d.wait_for_url(lambda adr: "skola=" in adr and adr.split("skola=")[1] != "")
    ceka(d.frame_locator("#levy").locator(".ukol"), "Začít znovu založí čistou školu", pocet=10)

    # 1. Tři lidé ve stejné škole: odkaz s kódem školy
    u = okno()  # učitelka
    u.get_by_role("button", name="Projít si agenta v jedné roli").click()
    u.wait_for_url("**/?skola=*")
    u.wait_for_selector(".osoba-volba")
    kod = u.url.split("skola=")[1]
    over(kod in u.locator(".odkaz-skoly code").inner_text(), "přihlašovací obrazovka ukazuje odkaz pro kolegu")
    r = okno(cesta=f"/?skola={kod}")  # ředitelka
    z = okno(cesta=f"/?skola={kod}")  # zástupce
    over(u.locator("h1").inner_text() == "Kdo se přihlašuje?", "po založení školy se vybírá osoba")
    over(u.locator(".osoba-volba").count() == 8, "ukázka má 8 osob")
    u.screenshot(path=f"{snimky}/01-prihlaseni.png")
    u.get_by_role("button", name="Mgr. Jana Horáková").click()
    r.get_by_role("button", name="Mgr. Alena Kovářová").click()
    z.get_by_role("button", name="Mgr. Tomáš Beran").click()
    for s in (u, r, z):
        s.wait_for_selector(".ukol")
    ceka(u.locator(".spojeni"), "učitelka vidí, že jsou přihlášeni tři", text="Právě přihlášeno: 3")
    over(u.locator(".ukol").count() == 10, f"třídní 2.B má 10 úkolů (je {u.locator('.ukol').count()})")
    over(r.locator(".ukol").count() == 4, f"ředitelka má 4 úkoly (je {r.locator('.ukol').count()})")
    over("Mgr. Jana Horáková" in r.locator(".spojeni").get_attribute("title"), "vedení vidí, kdo je přihlášen")

    # 2. Učitelka připraví důtku ředitele; ředitelka ji uvidí bez obnovení stránky
    u.locator(".ukol", has_text="neomluvené hodiny 11").get_by_role("button").click()
    hodnota(u.locator("#text-navrhu"), "důtka ředitele školy", "učitelka má návrh důtky")
    over(u.get_by_role("button", name="Schválit").is_disabled(), "učitelka důtku ředitele schválit nesmí")
    ceka(r.locator(".moduly .pocet").nth(1), "ředitelce naskočil počet Ke schválení", text="1")
    ceka(r.locator(".hlaska"), "ředitelka dostala oznámení o novém návrhu", text="Nový návrh ke schválení")
    ceka(r.locator(".ukol", has_text="neomluvené hodiny 11").get_by_role("button", name="Otevřít návrh N00001"), "u úkolu ředitelky je odkaz na návrh učitelky")
    vedle_sebe(f"{snimky}/02-ucitelka-a-reditelka.png", u, r)

    # 3. Ředitelka text upraví a schválí; učitelka to uvidí hned
    r.get_by_role("button", name="Ke schválení").click()
    r.locator("tr.klik", has_text="důtka ředitele školy").click()
    pole = r.locator("#text-navrhu")
    pole.fill(pole.input_value().replace("Opatření ukládám podle pravidel školního řádu.", "Opatření ukládám podle školního řádu, čl. 12."))
    r.get_by_role("button", name="Schválit").click()
    ceka(r.locator(".stitek.dobre", has_text="Schváleno"), "ředitelka schválila jedním kliknutím i po úpravě textu")
    ceka(u.locator(".stitek.dobre", has_text="Schváleno"), "učitelce se otevřený návrh sám přepnul na Schváleno")
    ceka(u.locator(".hlaska"), "učitelka dostala oznámení o schválení", text="je schválený")
    hodnota(u.locator("#text-navrhu"), "čl. 12", "učitelka vidí text upravený ředitelkou")
    vedle_sebe(f"{snimky}/03-schvaleno.png", u, r)

    # 4. Učitelka označí jako odeslané: opatření se zapíše a úkol zmizí všem
    u.get_by_role("button", name="Označit jako odeslané").click()
    r.get_by_role("button", name="Co čeká na vás").click()
    ceka(r.locator(".ukol"), "ředitelce úkol zmizel bez obnovení stránky", pocet=3)
    u.get_by_role("button", name="Co čeká na vás").click()
    ceka(u.locator(".ukol"), "učitelce úkol zmizel také", pocet=9)
    u.get_by_role("button", name="Absence a opatření").click()
    u.locator("tbody tr.klik").first.click()
    ceka(u.locator(".detail"), "opatření je zapsané u žáka", text="důtka ředitele školy (26. 11. 2026)")
    u.screenshot(path=f"{snimky}/04-absence.png", full_page=True)

    # 5. Rozepsaný text přežije změnu od kolegy
    u.locator("tr.klik", has_text="bez omluvenky po lhůtě").click()
    u.get_by_role("button", name="Připravit zprávu o docházce").click()
    pole = u.locator("#text-navrhu")
    hodnota(pole, "Stav k 26. 11. 2026", "zpráva o docházce má stav k datu")
    pole.click()
    pole.press("Control+End")
    pole.type("\nRozepsaná věta učitelky")
    r.get_by_role("button", name="Nastavení").click()
    r.locator("#n-minZnamek").fill("4")
    r.locator("#n-minZnamek").blur()
    ceka(u.locator(".ukol, #text-navrhu").first, "učitelka zůstala u návrhu")
    u.wait_for_timeout(400)
    over(u.locator("#text-navrhu").input_value().endswith("Rozepsaná věta učitelky"), "rozepsaný text přežil změnu nastavení od ředitelky")
    over(u.evaluate("document.activeElement.id") == "text-navrhu", "kurzor zůstal v poli")
    pole.type(" pokračuje.")
    over(u.locator("#text-navrhu").input_value().endswith("Rozepsaná věta učitelky pokračuje."), "psaní pokračuje na stejném místě")
    r.locator("#n-minZnamek").fill("3")
    r.locator("#n-minZnamek").blur()

    # 6. Dva lidé upravují týž návrh: druhá úprava cizí práci nepřepíše
    z.get_by_role("button", name="Ke schválení").click()
    ceka(z.locator("tr.klik", has_text="Upozornění na absenci"), "zástupce vidí zprávu učitelky v seznamu")
    z.locator("tr.klik", has_text="Upozornění na absenci").click()
    zpole = z.locator("#text-navrhu")
    over("Rozepsaná věta" not in zpole.input_value(), "zástupce vidí uložený text, ne rozepsaný")
    zpole.fill(zpole.input_value() + "\nDoplnil zástupce.")
    zpole.blur()
    u.wait_for_timeout(500)
    u.locator("h1").click()  # učitelka opustí pole, její úprava vychází ze starší verze
    ceka(u.locator(".hlaska.zle"), "učitelka dostala zprávu o souběžné úpravě", text="mezitím změnil někdo jiný")
    ceka(u.locator("#text-navrhu"), "učitelka vidí text od zástupce", text="Doplnil zástupce.")
    vedle_sebe(f"{snimky}/05-soubezna-uprava.png", u, z)

    # 7. AI přes server (zkušební služba)
    over(u.get_by_role("button", name="Vylepšit formulaci").is_enabled(), "AI je na serveru zapnutá")
    u.get_by_role("button", name="Vylepšit formulaci").click()
    ceka(u.locator(".karta"), "formulace od AI prošla kontrolou", text="formulace od AI")
    hodnota(u.locator("#text-navrhu"), "Vážení,", "text je přeformulovaný")
    ceka(z.locator("#text-navrhu"), "zástupce vidí přeformulovaný text hned", text="Vážení,")

    # 8. Hodnocení, plány, zprávy
    u.get_by_role("button", name="Hodnocení").click()
    u.get_by_role("button", name="Český jazyk 2.B").click()
    over(u.locator("tbody tr").count() == 24, "hodnocení ukazuje 24 žáků")
    u.get_by_role("button", name="Připravit podklad ke klasifikační poradě").click()
    hodnota(u.locator("#text-navrhu"), "na hraně 2/3", "podklad obsahuje žáka na hraně")
    u.get_by_role("button", name="Plány a podpora žáků").click()
    over(u.locator("tbody tr").count() == 2, "třídní 2.B vidí 2 plány podpory")
    u.get_by_role("button", name="Rozvrhnout do týdnů").click()
    over("Témata potřebují 58 h" in u.locator(".poznamka").first.inner_text(), "tematický plán spočítá hodiny")
    u.get_by_role("button", name="Uložit jako návrh").click()
    ceka(u.locator("h1"), "tematický plán je ve frontě", text="Tematický plán")
    u.get_by_role("button", name="Zprávy a zápisy").click()
    u.get_by_role("button", name="Vytvořit návrh").click()
    ceka(u.locator(".hlaska.zle"), "pozvánka bez žáka ohlásí chybu", text="Vyberte žáka")
    u.locator("#f-zak").select_option(index=3)
    u.locator("#f-duvod").fill("opakované pozdní příchody")
    u.get_by_role("button", name="Vytvořit návrh").click()
    hodnota(u.locator("#text-navrhu"), "opakované pozdní příchody", "pozvánka obsahuje důvod")

    # 9. Zástupce: celá škola, zápis z porady s úkolem
    z.get_by_role("button", name="Hodnocení").click()
    over(z.locator("tbody tr").count() == 28, "zástupce vidí 28 úvazků")
    z.get_by_role("button", name="Zprávy a zápisy").click()
    z.get_by_role("button", name="Zápis z porady").click()
    z.locator("#f-body").fill("Stav klasifikace před uzávěrkou")
    z.locator("#f-uk-co-0").fill("Doplnit známky z fyziky ve 3.A")
    z.locator("#f-uk-kdo-0").fill("O. Fiala")
    z.locator("#f-uk-termin-0").fill("2026-11-20")
    z.get_by_role("button", name="Vytvořit návrh").click()
    hodnota(z.locator("#text-navrhu"), "Doplnit známky z fyziky ve 3.A (O. Fiala, do 20. 11. 2026)", "zápis z porady má úkol")
    z.get_by_role("button", name="Schválit").click()
    ceka(z.locator(".stitek.dobre", has_text="Schváleno"), "zástupce zápis schválil")
    r.get_by_role("button", name="Zprávy a zápisy").click()
    ceka(r.locator("td.zle", has_text="20. 11. 2026"), "úkol z porady vidí i ředitelka")

    # 10. Učitelka nemůže měnit školní řád ani nahrávat data
    u.get_by_role("button", name="Nastavení").click()
    over(u.locator("#n-limitAbsenceProcent").is_disabled(), "učitelka má školní řád jen ke čtení")
    over(u.locator("#n-import").count() == 0, "učitelka nevidí nahrávání dat")
    r.get_by_role("button", name="Nastavení").click()
    over(r.locator("#n-import").count() == 1, "ředitelka nahrávání dat vidí")
    r.screenshot(path=f"{snimky}/06-nastaveni-reditelka.png", full_page=True)

    # 11. Záznam: vedení vidí vše
    r.get_by_role("button", name="Záznam").click()
    zaznam = r.locator("tbody").inner_text()
    over("schválil" in zaznam and "přijal formulaci od AI" in zaznam and "Mgr. Tomáš Beran" in zaznam, "záznam ukazuje práci všech tří")
    over("Rozepsaná věta" not in zaznam and "čl. 12" not in zaznam, "záznam neobsahuje text zpráv")
    r.screenshot(path=f"{snimky}/07-zaznam.png", full_page=True)

    # 12. Přihlášení vydrží nové načtení stránky; odhlášení ho ukončí
    u.reload()
    u.wait_for_selector(".ukol")
    over("Mgr. Jana Horáková" in u.locator(".kdo").inner_text(), "po novém načtení je učitelka stále přihlášena")
    u.get_by_role("button", name="Ke schválení").click()
    over(u.locator("tbody tr").count() == 5, f"učitelka vidí svých 5 návrhů (je {u.locator('tbody tr').count()})")
    u.get_by_role("button", name="Přepnout osobu").click()
    ceka(u.locator("h1"), "po odhlášení je zpět úvodní obrazovka", text="Kdo se přihlašuje?")
    ceka(r.locator(".spojeni"), "ředitelka vidí, že jeden odešel", text="Právě přihlášeno: 2")

    # 12b. Dvě karty téhož prohlížeče mohou být dvě různé osoby
    karta = r.context.new_page()
    karta.goto(f"{adresa}/?skola={kod}")
    karta.get_by_role("button", name="Mgr. Lucie Sedláčková").click()
    karta.wait_for_selector(".kdo")
    r.get_by_role("button", name="Co čeká na vás").click()
    over("Mgr. Alena Kovářová" in r.locator(".kdo").inner_text() and "Mgr. Lucie Sedláčková" in karta.locator(".kdo").inner_text(), "dvě karty jednoho prohlížeče jsou dvě osoby")
    r.reload()
    r.wait_for_selector(".kdo")
    over("Mgr. Alena Kovářová" in r.locator(".kdo").inner_text(), "po novém načtení zůstává první karta ředitelkou")
    karta.close()

    # 13. Učitel bez třídy vidí jen svůj předmět
    u.get_by_role("button", name="Mgr. Eva Marková").click()
    u.wait_for_selector(".kdo")
    u.get_by_role("button", name="Absence a opatření").click()
    over("Nejste třídním učitelem" in u.locator(".prazdno").inner_text(), "učitelka bez třídy nevidí cizí docházku")
    u.get_by_role("button", name="Hodnocení").click()
    over(u.locator(".zalozky button").count() == 4 and "Biologie" in u.locator(".zalozky").inner_text(), "v hodnocení má jen biologii")

    # 14. Telefon
    m = okno(390, 800)
    presah = m.evaluate("document.documentElement.scrollWidth - window.innerWidth")
    over(presah <= 0, f"na telefonu úvodní stránka nepřetéká (přesah {presah}px)")
    m.get_by_role("button", name="Projít si agenta v jedné roli").click()
    m.wait_for_url("**/?skola=*")
    m.get_by_role("button", name="Mgr. Lucie Sedláčková").click()
    m.wait_for_selector(".kdo")
    presah = m.evaluate("document.documentElement.scrollWidth - window.innerWidth")
    over(presah <= 0, f"na telefonu aplikace nepřetéká (přesah {presah}px)")
    m.screenshot(path=f"{snimky}/08-telefon.png")
    prohlizec.close()

over(not chyby, f"konzole bez chyb ({chyby[:3]})")
ok = sum(1 for k in kontroly if k[0])
print(f"{ok} z {len(kontroly)} kontrol v pořádku")
sys.exit(0 if ok == len(kontroly) else 1)

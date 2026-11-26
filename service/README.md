# Služba pro formulace od AI

Funkce AWS Lambda s veřejnou adresou. Přijme text návrhu se značkami, zavolá model přes Bedrock a vrátí upravenou formulaci. Stejný vzor jako zásobník `nuharis-agent` u Obchodního agenta.

**Stav: nenasazeno.** Logika je otestovaná s náhradním modelem (`test/sluzba.test.mjs`). Šablona `template.yaml` prošla jen kontrolou syntaxe; proti AWS ověřená není.

Od verze 0.2 službu nevolá prohlížeč, ale server Školního agenta (proměnné `AI_ADRESA` a `AI_ZDROJ`). Server posílá v hlavičce Origin hodnotu `AI_ZDROJ`; ta musí být mezi povolenými adresami služby. Před nasazením stojí za to nahradit kontrolu původu sdíleným klíčem, protože volání už nejde z prohlížeče.

## Co služba dělá

- Zadání pro model skládá sama (`zadani.mjs`). Stránka posílá `{ uloha, text, fakta }`.
- Přijímá jen volání z povolených adres stránek. Tuto kontrolu jde obejít mimo prohlížeč, proto platí denní strop útraty.
- Po vyčerpání stropu vrací 429 a aplikace nechá text ze šablony.
- Obsah neukládá. Do logů píše druh úlohy, počty tokenů a cenu.

## Nasazení (až společně)

```
aws cloudformation package --template-file service/template.yaml \
  --s3-bucket <kbelík pro balíčky> --output-template-file /tmp/skola.yaml
aws cloudformation deploy --template-file /tmp/skola.yaml --stack-name nuharis-skola \
  --region eu-central-1 --capabilities CAPABILITY_NAMED_IAM \
  --parameter-overrides ModelId=<jako u nuharis-agent> ModelArny=<jako u role nuharis-agent-lambda> \
    PovoleneZdroje=<adresa, kde aplikace poběží>
```

Před nasazením ověřit:

1. `ModelId` a `ModelArny` převzít ze zásobníku `nuharis-agent`; zde záměrně nejsou vyplněné.
2. Balíček funkce má obsahovat jen `handler.mjs` a `zadani.mjs`.
3. Hlavičky CORS posílá adresa funkce podle šablony; funkce sama je nepřidává.
4. Kvóta účtu na model (u Obchodního agenta 10 dotazů za minutu).
5. Smazáním zásobníku zmizí vše najednou.

Adresu z výstupu `AdresaSluzby` vložte v aplikaci do Nastavení.

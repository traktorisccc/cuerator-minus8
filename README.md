# Cuerator — prototips 0.9.9

Mac lietotne (Electron) skatuves video sagatavošanai un pārskatīšanai. Cilnes: **Projekta dati**, **Setlist**, **Storyboard**, **Klientam** (publicēšana), **Iestatījumi** (zobrats augšā: autors, logo, serveris), **Videotiem** (nodošana operatoram); numura saturs ar komentāriem un numura lapa. Klients skatās un komentē web skatītājā (tas pats interfeiss) bez konta.

Kas mainījies salīdzinājumā ar 0.8 — sk. projektā `prototips-0.9.md`; 0.9.1 — `prototips-0.9.1.md`; 0.9.2 — `prototips-0.9.2.md`; 0.9.3 — `prototips-0.9.3.md` (logo, kājene, iepakošana `.dmg`); 0.9.4 — `prototips-0.9.4.md` (references ar video, noņemt/aizstāt/secība, `references/` katram numuram, ffprobe arm64); 0.9.5 — `prototips-0.9.5.md` (Iestatījumi: autors, savs logo, serveris; viens .dmg; kods bez personīgiem datiem); 0.9.6 — `prototips-0.9.6.md` (poga "Atjaunot" no GitHub; reference/skiču komentāri); 0.9.7 — `prototips-0.9.7.md` (vairāki ekrāni; audio ar oriģinālo nosaukumu); 0.9.8 — `prototips-0.9.8.md` (numuru `_stage` = `MAPPING_stage` kopija); 0.9.9 — `prototips-0.9.9.md` (materiāli uz AE, "↻ Mapping" visām kompozīcijām, servera faili bez skaņas, saite uz numuru, telefona izkārtojums).

---

## 0. Iepakošana: `Cuerator.app` un `.dmg` (0.9.3; 0.9.5 — viens .dmg)

Viens `.dmg` visiem: `dist/Cuerator-<versija>.dmg`. Logo pēc noklusējuma — Cuerator; savu logo katrs ieliek rīkā (**Iestatījumi → Autors → Izvēlēties logo…**) — tas redzams rīkā un klienta lapā (pēc "Publicēt"). Lietotnes ikona — Cuerator.

Terminālī (Apple Silicon Mac; būvēšana ~2–4 min):
```
cd "<ceļš>/Cuerator-app"
npm install          # vienreiz (pievieno electron-builder)
npm run dist
```
Uzstādīšana: atver `.dmg` → ievelc **Cuerator** mapē **Programmas** (Applications) → Dock paliek viena Cuerator ikona.
- **Bez Apple sertifikāta** (ad-hoc paraksts). Uz sava Mac (būvēts te) atveras uzreiz. **Kolēģim** (lejupielādēts .dmg), macOS 15+: pirmo reizi atver → brīdinājums → **Sistēmas iestatījumi → Privātums un drošība → "Atvērt tik un tā"** → parole. macOS 14 un vecāk: labais klikšķis → Atvērt.
- Iestatījumi (autors, logo, FTP serveris, nesen atvērtie) — tie paši, ko izstrādes versijai (`~/Library/Application Support/Cuerator`: `iestatijumi.json`, `logo.*`, `publicesana.json`). FTP parole Keychain: pirmajā publicēšanā macOS var jautāt "Cuerator vēlas izmantot … Safe Storage" → **Vienmēr atļaut**.
- Ikona un logo faili no avota: `python3 launcher/mkicon.py <Cuerator-dev/cuerator-logo.png>` (krāsa #ED1F24, ikona — tumšs noapaļots kvadrāts).

---

## 0a. Atjauninājumi ar pogu "Atjaunot" (0.9.6)

No 0.9.6 jaunas versijas nāk no GitHub Releases (`traktorisccc/cuerator-minus8`): rīkā **Iestatījumi → Atjauninājumi → Pārbaudīt → Atjaunot**. Rīks pats pārbauda pie palaišanas (bez interneta — klusē); pieejamai versijai — zaļš punkts pie zobrata. Instalē tikai poga.
- **Koda pakete** (parasti, ~0,3 MB) → `~/Library/Application Support/Cuerator/app-<versija>/`; ielādētājs (`loader.js`) to palaiž nākamajā startā. Ja jaunā versija neielādējas — nākamajā startā atpakaļ uz iepriekšējo + paziņojums.
- **Visa lietotne** (reti: Electron / ffmpeg) → Cuerator aizveras, nomaina `Cuerator.app`, atveras. macOS var prasīt "App Management" atļauju.
- Katra pakete parakstīta ar -8 atslēgu (ed25519); nepareizs paraksts → neinstalē. Izstrādes režīmā (`npm start`) vienmēr avota kods.

**Publicēšana (-8, uz Mac):**
```
npm run release:key          # vienreiz: atslēga ~/.cuerator/release-key.pem (chmod 600) + core/update-key.js; tad npm run dist
gh auth login                # vienreiz (brew install gh)
npm run release              # testi → koda pakete → paraksts → latest.json → gh release create v<versija>
npm run release -- --app     # + visa lietotne (Cuerator.app zip + .dmg), minApp = šī versija
npm run release -- --dry     # tikai sagatavo dist/release/<versija>/
```
"Kas jauns" — `relizes/<versija>.md` (vai `--notes "…"`). Versija — `package.json`.

---

## A. Ja iepriekšējā versija jau strādāja (atjaunināšana)

Darbam jaunu pakotņu nav; `npm install` vajadzīgs tikai iepakošanai (sk. 0.).

1. Aizver veco lietotni: **⌘Q** (vai Terminālī, kur tā palaista: **Ctrl+C**).
2. **Bez Termināļa (0.8):** mapē `Cuerator-app` ir **`Cuerator.app`** (0.9.3: Cuerator ikona) — dubultklikšķis palaiž rīku. Ievelc to Dock, lai būtu pie rokas. Ja mape ir ārējā diskā — disks jāpievieno; ja nav, palaidējs to pasaka.
   - Pirmajā reizē macOS var jautāt, vai atvērt — labais klikšķis uz `Cuerator.app` → **Open** → **Open**.
   - Ja rīks jau atvērts, palaidējs tikai pārslēdzas uz to.
3. Vai kā līdz šim Terminālī:
   ```
   cd "<ceļš>/Cuerator-app"
   npm start
   ```

Atjauninājumi kā līdz šim: jauni faili mapē → aizver rīku (⌘Q) un atver vēlreiz.

**Klienta skats:** pēc atjaunināšanas vienreiz **Klientam → Publicēt atkārtoti**, lai klienta lapā ir 0.9 (pasākuma bloks ar tehniskajiem datiem un skatuves bildēm, Enter — pievienot komentāru). Pirmajā publicēšanā rīks vecās web kopijas pats pārvieto no `PROJEKTI/Cuerator/web/` uz `RENDER/WEB/` (no jauna neko neaugšupielādē).

**Klienta skats (0.9.1):** pēc atjaunināšanas vienreiz **Klientam → Publicēt atkārtoti**. Klienta skata faili serverī tagad ir versijas mapē (`app-0.9.1-…/`), vecie `js/`, `styles/`, `assets/` tiek noņemti paši. Pirmo reizi augšupielādējas ~20 mazi faili (pāris sekundes), pēc tam — tikai, kad mainās rīka versija.

**Klienta skats (0.9.2):** vienreiz **Klientam → Publicēt atkārtoti** (jauna versijas mape `app-0.9.2-…/`, atjaunots `api.php`). Pēc tam tavas izmaiņas klienta komentāros (izdzēsts, atjaunots, ✓, atbilde) klients redz pats ~5 s laikā — "Publicēt" tam vairs nav vajadzīgs (rīks augšupielādē mazu failu `a.json`). Klienta lapa komentārus pārlādē ik ~30 s un atgriežoties cilnē.

**0.9.9:** Projekta dati → 5. sadaļa → **Atjaunināt**, **Ielikt AE skriptus mapē** un **Uzstādīt paneli AE**; katrā publicētajā projektā vienreiz **Klientam → Publicēt atkārtoti** (citādi saites uz numuriem un telefona pilnekrāns klientam nestrādā).

**AE skripti (0.9):** 4. skripts → v4. Projekta datos (5. sadaļa) parādīsies "Jaunāka versija → **Atjaunināt**" — nospied (vecais aiziet uz miskasti). Kamēr nav atjaunināts, poga "Komentāri → AE" to atgādina un vecā skripta nepalaiž.

**Ikona (0.9):** ja Dock vēl rāda veco — izņem `Cuerator.app` no Dock un ievelc vēlreiz (macOS ikonu kešs).

---

## B. Pirmā instalācija (jauns Mac vai tīra mape)

### 1. Node.js (vienreiz)
Pārbaudi Terminālī:
```
node --version
```
Ja rāda `v20` vai jaunāku — izlaid šo soli. Ja nav:
- ar Homebrew: `brew install node`
- vai lejupielādē **LTS** versiju no nodejs.org un instalē.

### 2. Lietotnes mape
Lietotnes kods ir mapē `Cuerator-app`. To var turēt uz ārējā diska vai iekšējā (piem. `~/Cuerator-app`). Projekti var būt uz jebkura diska — tie nav saistīti ar lietotnes mapi.

### 3. Instalēšana un palaišana
```
cd "<ceļš>/Cuerator-app"
npm install
npm start
```
`npm install` vienreiz lejupielādē Electron, ffmpeg/ffprobe un fontus (~3 min, vajag internetu). Pēc tam viss strādā bez interneta.

### 4. Pirmā palaišana
- **Esošs projekts:** Izvēlēties mapi → projekta mape (piem. `2026-05_Koncerts_Riga`). Ja tajā vēl nav Cuerator faila, rīks to sagatavos no esošajām mapēm un failiem.
- **Jauns projekts:** Jauns projekts → aizpildi Projekta datus (pasākums, setlist, tehniskie dati) → apakšā **Izveidot mapju struktūru** → izvēlies vietu diskā.
- **Tukša mape:** Atvērt projektu → izvēlies tukšu mapi → tā pati plūsma kā "Jauns projekts", bet mapes tiek veidotas **tieši šajā mapē**.

---

## Ja kaut kas neiet

| Problēma | Ko darīt |
|---|---|
| `npm install` uz ārējā diska met kļūdu (piem. "symlink", "EPERM") | Nokopē mapi `Cuerator-app` uz iekšējo disku (`~/Cuerator-app`), tur `npm install` un `npm start`. |
| `command not found: npm` | Node.js nav instalēts — sk. B.1. Pēc instalēšanas atver jaunu Termināļa logu. |
| Lietotne atveras, bet nav kadru / ilgumu | Pārbaudi, vai `npm install` beidzās bez kļūdām (tas uzliek ffprobe/ffmpeg; 0.9.4: ffprobe ir pakotne `@ffprobe-installer/ffprobe`, uz Mac arm64 — īsts arm64 fails). Vai: `brew install ffmpeg`. ffprobe pārbaude: `node scripts/ffprobe-check.js <mape> [--old <vecais ffprobe>]`. |
| `Cuerator.app` nekas nenotiek | Vai disks ar Cuerator-app mapi pievienots? Vai `node_modules` ir (`npm install`)? Pārbaudi ar `npm start` Terminālī — tur redzama kļūda. |
| Pēc atjaunināšanas dīvaina uzvedība | Aizver lietotni (⌘Q) un `npm start` vēlreiz. `PROJEKTI/Cuerator/cache/` var droši izdzēst — atjaunojas pats. |
| project.json bojāts | Rīks pats atver jaunāko rezerves kopiju no `PROJEKTI/Cuerator/backup/` un to paziņo. |

---

## Ko rīks raksta diskā

Savā mapē `PROJEKTI/Cuerator/` (burtu lielums netiek ņemts vērā):

| Fails | Kas tas ir |
|---|---|
| `project.json` | numuri, secība, statusi, piezīmes, tehniskie dati (cilvēkam lasāms) |
| `backup/project_*.json` | rezerves kopijas (ne biežāk kā reizi 10 min, pēdējās 50) |
| `zurnals.jsonl` | darbību žurnāls: kas un kad nokopēts, izveidots, nodots, pārvietots uz miskasti |
| `komentari/<autora id>.jsonl` | komentāri ar taimkodu (id — Iestatījumi → Autors) — tikai pievieno rindas, nekad nelabo |
| `komentari/klients.jsonl` | klienta komentāri un apstiprinājumi no servera — 0.9: apvieno ar jau ievilktajiem (arī pēc "Noņemt no servera" tie paliek) |
| `publicets.json` | kas un kad publicēts (lai augšupielādētu tikai izmaiņas) |
| `cache/` | kadri un ffprobe dati — droši izdzēšams |
| `eksports/` | `.ics` kalendāra faili |

Ārpus tās rīks tikai:
- **web kopijas klientam (0.9):** `RENDER/WEB/` (video 1920 px H.264) un `RENDER/WEB/skatuve/` (skatuves bildes JPEG ≤2560 px) — rīka paši faili, mapi var droši izdzēst (nākamajā publicēšanā izveidojas no jauna). Skenēšana un mapes vērošana to ignorē;
- **izveido** mapes (jaunam projektam visu struktūru; trūkstošās — ar pogu "Izveidot trūkstošās mapes"; jaunam numuram `MATERIALI/<numurs>/…`; idejām `references/`);
- **ieliek 6 AE skriptus** `PROJEKTI/AE/` (tikai ja to tur nav — esošos nepārraksta; atjaunināt — ar pogu, vecie uz miskasti);
- **AE panelis** `Cuerator.jsx` — tikai ar pogu "Uzstādīt AE paneli", AE mapē `Scripts/ScriptUI Panels/`;
- **palaiž AE skriptus** ar pogu (AppleScript) — tikai ar klikšķi, pēc pārbaudes, ka AE atvērts šī projekta .aep;
- **nodošana operatoram (izņēmums — pārvieto):** nododamos server failus **pārvieto** no `RENDER/SERVERIEM/` uz jaunu mapi `RENDER/SERVERIEM/NODOTS/<Projekts>_nodots_<NN>_<datums>/` un tur nosauc numurēti (`001_saule_v4.mov`) + `izmainas.txt`, `cue_sheet.csv`, `nodosana.json`. Tajā pašā diskā tā ir tikai pārsaukšana (uzreiz, bez vietas). Jau nodotu failu nodod vēlreiz ar APFS klonu; ja disks neprot (exFAT) — pārvieto no vecās mapes. Jaunākajai mapei — Finder zaļā birka. "Atsaukt nodošanu" — faili atpakaļ ar sākotnējiem nosaukumiem, mape uz miskasti;
- **gala komplekts:** `RENDER/SERVERIEM/GALA_<Projekts>_<datums>/` — katra numura pēdējā nodotā versija (APFS — kloni; citādi — pārvieto) + `cue_sheet.csv`, `gala.json`;
- **nokopē** ievilktos failus (oriģināli paliek; ja tāds pats fails jau ir — izlaiž);
- saglabā dziesmas tekstu un ekrānuzņēmumus (⌘V) numura mapē;
- **pārvieto uz macOS miskasti** — tikai versijas, ko pats izvēlies dzēst, un tikai pēc apstiprinājuma.

Darba faili (AE, audio, build, stage, materiāli) netiek ne pārsaukti, ne pārvietoti. "Noņemt no rīka" failu tikai paslēpj — diskā tas paliek.

---

## Testi
```
npm test             # core, update (atjauninātājs), screens (ekrāni), v099
CUERATOR_TEST_PROJECT="<ceļš>/2026-05_Koncerts_Riga" npm test   # tikai lasa
```

## Struktūra
```
loader.js       ielādētājs (0.9.6): iebūvētais kods vai atjauninājums app-<versija>/, pārbaudes režīms, atgriešanās
main.js         Electron galvenais process: logs, dialogi, IPC, mapes vērošana, melnraksts
preload.js      drošais tilts uz saskarni
core/           diska loģika bez Electron (testējama ar Node)
  names.js      īsie nosaukumi, versijas, lomas
  setlist.js    setlist sadalīšana, izpildītāja atdalīšana
  project.js    project.json (saglabāšana rindā), rezerves kopijas, žurnāls, mapes
  scan.js       failu atpazīšana pēc mapes + īsā nosaukuma, idejas, paslēptie
  catalog.js    skenēšana + ffprobe + kadri fonā
  media.js      ffprobe/ffmpeg, attēlu izmēri, video references proxy
  refs.js       references secība (refOrder) un atskaņojamais fails (proxy)
  settings.js   iestatījumi visiem projektiem: autors (id, vārds), savs logo (0.9.5)
  intake.js     materiālu kopēšana, dublikātu pārbaude, ievilkšana uz numura
  ops.js        projekta izveide no melnraksta, setlist pievienošana, .ics
  comments.js   komentāri ar taimkodu (komentari/*.jsonl)
  delivery.js   nodošana operatoram, "Serverī tagad", alfa pārbaude
  publish.js    publicēšana klientam (FTP), "Pārbaudīt serveri", klienta komentāri no servera
  client.js     klienta dati, web kopijas
  update.js     atjauninājumi no GitHub: manifests, ed25519 paraksts, koda pakete, visa lietotne (0.9.6)
  update-key.js atjauninājumu publiskā atslēga (npm run release:key)
  zip.js        mazs zip lasītājs/rakstītājs koda paketei
scripts/        dist.sh (.dmg), release.js (npm run release / release:key)
relizes/        "Kas jauns" katrai relīzei (<versija>.md)
web/            klienta skatītāja daļas serverim (web-api.js, api.php)
launcher/       Cuerator.app ikona (avots)
Cuerator.app    palaidējs bez Termināļa (shell skripts + ikona)
ae-scripts/     6 AE skripti, ko rīks ieliek jauna projekta PROJEKTI/AE
renderer/       saskarne (dizaina sistēma "Dizains manai platformai")
```

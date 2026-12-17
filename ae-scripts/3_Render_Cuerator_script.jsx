// Cuerator 3 — renderēt jaunu versiju (2026-12-01, v6: versija ņem vērā arī nodotos failus NODOTS mapēs; Render Queue)
// Palaiž KATRU REIZI, kad gribi renderēt: Project panelī iezīmē VIENU vai vairākas kompozīcijas (…_build / …_stage / …_server)
// (ja nekas nav iezīmēts — ņem atvērto kompozīciju)
// un palaid skriptu. Tas Render Queue pievieno ierakstus ar pareizu mapi, nākamo versijas numuru un iestatījumiem.
// Pēc tam vienkārši spied Render.  Ērtībai var piešķirt savu taustiņu kombināciju (sk. piezīmi lejā).
// Faili bez kārtas numura: Saule_build_v3.mp4. Vecās kompozīcijas ar numuru (010_Saule_build) arī der —
// numurs failā netiek likts, un versiju secība turpinās no vecajiem failiem (010_Saule_build_v7 → Saule_build_v8).
(function () {
    // ---- IESTATĪJUMI ----
    var MAPES = { build: "RENDER/BUILD", stage: "RENDER/STAGE", server: "RENDER/SERVERIEM" };
    var BUILD_PLATUMS = 1920;          // build renderis vienmēr 1920 px plats, augstums proporcionāli
    var H264_VEIDNES = ["H.264 - Match Render Settings - 15 Mbps", "H.264 - Match Render Settings - 40 Mbps",
                        "H.264 - Match Render Settings - 5 Mbps", "H.264"];
    var SERVER_VEIDNE = "DXV";         // server Output Module veidnes vārda daļa. Vajag DIVAS saglabātas veidnes:
                                       //   bez alfa — "DXV";  ar alfa — "DXV alpha". Precīzs nosaukums uzvar; citas DXV veidnes (piem. "DXV HQ") netraucē
    var ALFA_VARDS = "alpha";          // kompozīcijas atzīme: Saule_server_alpha → fails Saule_server_alpha_v4.mov
    // Rezerve: turi SHIFT, palaižot skriptu → katrai server kompozīcijai jautā "ar alfa?"

    var proj = app.project;
    if (!proj) { alert("Nav atvērta projekta."); return; }

    // Projekta sakne: .aep atrodas <sakne>/PROJEKTI/AE/
    // Atrod projekta sakni: kāpj augšup, līdz mapē ir RENDER vai MATERIALI (der, ja izvēlas arī apakšmapi, piem. PROJEKTI/AE)
    function findRoot(f) {
        for (var i = 0; f && i < 6; i++, f = f.parent)
            if (new Folder(f.fsName + "/RENDER").exists || new Folder(f.fsName + "/MATERIALI").exists) return f;
        return null;
    }
    var root = proj.file ? findRoot(proj.file.parent) : null;
    if (!root) { var pick = Folder.selectDialog("Izvēlies projekta mapi (tajā, kur ir RENDER)"); if (!pick) return; root = findRoot(pick); }
    if (!root) { alert("Neatradu projekta mapi (ar RENDER)."); return; }

    var sel = proj.selection, comps = [];
    for (var i = 0; i < sel.length; i++) if (sel[i] instanceof CompItem) comps.push(sel[i]);
    if (!comps.length && proj.activeItem instanceof CompItem) comps.push(proj.activeItem);
    if (!comps.length) { alert("Iezīmē Project panelī …_build / …_stage / …_server kompozīcijas."); return; }

    // Loma + bāzes nosaukums. Atļauti varianti pēc lomas: "Saule_build V2", "Saule_build 2", "Saule_build_alt"
    // → visi renderē kā Saule_build_v<nākamais> (viena versiju secība visiem variantiem).
    // Nosaukumos visur apakšsvītras: Saule_server_alpha, Saule_build_V2. (Atstarpes/defises arī tiek pieņemtas.)
    // Kārtas numurs priekšā (vecā konvencija, 010_Saule_build) tiek noņemts.
    function parse(name) {
        var m = name.match(/^(.*?_(build|stage|server))(?:[ _-].*)?$/i);
        if (!m) return null;
        var rest = name.substr(m[1].length).replace(/^[ _-]+/, "");
        var re = new RegExp("(^|[ _-])" + ALFA_VARDS + "($|[ _-])", "i");
        var alpha = re.test(rest);
        var variant = rest.replace(new RegExp("(^|[ _-]+)" + ALFA_VARDS + "(?=$|[ _-])", "i"), "").replace(/^[ _-]+|[ _-]+$/g, "");
        return { base: m[1].replace(/^\d{3}_/, ""), role: m[2].toLowerCase(), alpha: alpha, variant: variant };
    }
    // Cuerator nodošana (0.5) PĀRVIETO server failus uz SERVERIEM/NODOTS/<…>/ un tur pārsauc (001_saule_v4.mov).
    // Sākotnējie nosaukumi ir nodosana.json / gala.json ("source": ".../Saule_server_v4.mov") — tos arī ieskaita,
    // lai pēc nodošanas versiju secība turpinās (citādi nākamais renderis atkal būtu v1).
    function deliveredNames(dir) {
        var out = [];
        function readManifests(d, depth) {
            var subs = d.getFiles(function (x) { return x instanceof Folder; });
            for (var i = 0; i < subs.length; i++) {
                var names = ["nodosana.json", "gala.json"];
                for (var n = 0; n < names.length; n++) {
                    var mf = new File(subs[i].fsName + "/" + names[n]);
                    if (!mf.exists) continue;
                    try {
                        mf.encoding = "UTF-8"; mf.open("r"); var t = mf.read(); mf.close();
                        var re = /"source"\s*:\s*"([^"]+)"/g, m;
                        while ((m = re.exec(t))) out.push(m[1].split("/").pop());
                    } catch (eM) {}
                }
                if (depth > 0) readManifests(subs[i], depth - 1);
            }
        }
        try { readManifests(dir, 1); } catch (eD) {}
        return out;
    }
    function nextVersion(dir, base) {
        var max = 0, files = dir.getFiles();
        var re = new RegExp("^(?:\\d{3}_)?" + base.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "(?:_" + ALFA_VARDS + ")?_v(\\d+)\\.", "i");  // viena secība ar/bez alfa
        for (var i = 0; i < files.length; i++) { var m = decodeURI(files[i].name).match(re); if (m && +m[1] > max) max = +m[1]; }
        var dn = deliveredNames(dir);
        for (var di = 0; di < dn.length; di++) { var md = dn[di].match(re); if (md && +md[1] > max) max = +md[1]; }
        // + jau Render Queue esošie (vēl nerenderētie) ieraksti → divi ieraksti nekad nesaņem vienu versiju
        var rq = proj.renderQueue.items;
        for (var q = 1; q <= rq.length; q++) {
            try {
                var it = rq[q];
                for (var o = 1; o <= it.numOutputModules; o++) {
                    var fl = it.outputModule(o).file;
                    if (!fl || fl.parent.fsName !== dir.fsName) continue;
                    var mq = decodeURI(fl.name).match(re); if (mq && +mq[1] > max) max = +mq[1];
                }
            } catch (eQ) {}
        }
        return max + 1;
    }
    // Meklē veidni pēc vārda daļas (piem. "DXV") AE saglabātajās Output Module veidnēs
    function findTemplate(om, part, alpha) {
        var all = []; try { all = om.templates; } catch (e) {}
        // 1) precīza sakritība: "DXV" / "DXV Alpha" (lielie/mazie burti nav svarīgi)
        var exact = (part + (alpha ? " " + ALFA_VARDS : "")).toLowerCase();
        for (var i = 0; i < all.length; i++) if (all[i].toLowerCase() === exact) return all[i];
        // 2) citādi pirmā, kuras nosaukumā ir "DXV" (+ "alpha", ja vajag)
        for (var j = 0; j < all.length; j++) {
            var t = all[j].toLowerCase();
            if (t.indexOf(part.toLowerCase()) >= 0 && (t.indexOf("alpha") >= 0) === !!alpha) return all[j];
        }
        return null;
    }
    var askAlpha = false;
    try { askAlpha = ScriptUI.environment.keyboardState.shiftKey; } catch (eK) {}
    function tryTemplate(om, list) {
        for (var i = 0; i < list.length; i++) { if (!list[i]) continue; try { om.applyTemplate(list[i]); return list[i]; } catch (e) {} }
        return null;
    }

    app.beginUndoGroup("Cuerator renderēt versiju");
    var log = [];
    for (var c = 0; c < comps.length; c++) {
        var comp = comps[c], P = parse(comp.name);
        if (!P) { log.push(comp.name + ": nav loma (_build/_stage/_server) — izlaists"); continue; }
        var r = P.role;
        var dir = new Folder(root.fsName + "/" + MAPES[r]);
        if (!dir.exists) dir.create();
        var v = nextVersion(dir, P.base);

        var it = proj.renderQueue.items.add(comp);
        var om = it.outputModule(1);
        var note = [];

        if ((r === "build" || r === "stage") && P.alpha) note.push("alfa ignorēta (H.264 to neatbalsta)");
        if (r === "build" || r === "stage") {
            var t = tryTemplate(om, H264_VEIDNES);
            note.push(t ? "H.264" : "H.264 veidne nav atrasta — noklusētais formāts");
        } else if (SERVER_VEIDNE) {
            if (askAlpha) P.alpha = confirm(comp.name + "\n\nRenderēt AR alfa kanālu?");
            var sv = findTemplate(om, SERVER_VEIDNE, P.alpha);
            if (sv && tryTemplate(om, [sv])) note.push(sv);
            else note.push("⚠ nav veidnes '" + SERVER_VEIDNE + (P.alpha ? " … Alpha" : "") + "' — noklusētais formāts; izveido veidni (sk. skripta augšā)");
        }

        if (r === "build" && comp.width > BUILD_PLATUMS) {
            var f = Math.max(1, Math.floor(comp.width / BUILD_PLATUMS));
            var h = Math.round(comp.height * BUILD_PLATUMS / comp.width / 2) * 2;
            try { it.setSettings({ "Resolution": [f, f] }); note.push("rēķina 1/" + f); }
            catch (e1) { note.push("Resolution neizdevās: " + e1.message); }
            try { om.setSettings({ "Resize": true, "Resize to": [BUILD_PLATUMS, h] }); note.push(BUILD_PLATUMS + "×" + h); }
            catch (e2) {
                try { om.setSettings({ "Resize": true, "Resize to": { "x": BUILD_PLATUMS, "y": h } }); note.push(BUILD_PLATUMS + "×" + h); }
                catch (e3) { note.push("Resize neizdevās: " + e3.message); }
            }
        }

        // faila vārds pēdējais (veidne var nomainīt paplašinājumu)
        var ext = (om.file && om.file.name.match(/\.[^.]+$/)) ? om.file.name.match(/\.[^.]+$/)[0] : ".mov";
        var outName = P.base + (P.alpha && r === "server" ? "_" + ALFA_VARDS : "") + "_v" + v;
        om.file = new File(dir.fsName + "/" + outName + ext);
        log.push(outName + (P.variant ? "  ← variants \"" + P.variant + "\"" : "") + " → " + MAPES[r] + (note.length ? "  (" + note.join(", ") + ")" : ""));
        // žurnāls rīkam: kura kompozīcija (variants) deva kuru versiju
        try {
            var lf = new File(root.fsName + "/PROJEKTI/Cuerator/render_log.txt");
            if (!lf.parent.exists) lf.parent.create();
            lf.encoding = "UTF-8"; lf.lineFeed = "Unix"; lf.open("a");
            lf.writeln(new Date().toISOString ? new Date().toISOString() : String(new Date()));
            lf.writeln("  " + outName + "\t← " + comp.name);
            lf.close();
        } catch (eL) {}
    }
    app.endUndoGroup();
    alert("Render Queue pievienots:\n" + log.join("\n") + "\n\nSpied Render.");
})();
// Taustiņu kombinācija: ieliec šo failu AE mapē Scripts (Applications/Adobe After Effects …/Scripts),
// pārstartē AE, tad Edit > Keyboard Shortcuts → meklē "3_Render_Cuerator_script" → piešķir sev ērtu kombināciju.

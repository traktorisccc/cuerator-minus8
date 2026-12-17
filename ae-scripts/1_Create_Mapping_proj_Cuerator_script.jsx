// Cuerator 1 — MAPPING projekta sagatave (2026-12-14, v3: brīdina pirms izveides, ja Build izmērs nav ievadīts; v2: izmēri un fps no Cuerator)
// Kad: projekta sākumā, tukšā AE projektā (File > New Project), vienreiz.
// Ko dara: izveido _MAPPING mapi ar MAPPING_build / MAPPING_server / MAPPING_stage (+ PIXELMAP)
//          un saglabā projektu kā <projekta mape>/PROJEKTI/AE/<projekts>_MAPPING.aep
// Izmēri: MAPPING_build = Cuerator "Izvade — build mapping"; MAPPING_server = "server mapping" (ja atsevišķs kompakts, citādi = build);
//         MAPPING_stage = 1920×1080; fps no Cuerator. Ja Cuerator izmēru nav — 1920×1080 (paziņo).
// Pēc tam: uzbūvē ekrānus, saglabā (Cmd+S). Nosaukumus NEMAINI.
(function () {
    var FPS = 25, STAGE_W = 1920, STAGE_H = 1080;
    // Atrod projekta sakni: kāpj augšup, līdz mapē ir RENDER vai MATERIALI (der, ja izvēlas arī apakšmapi, piem. PROJEKTI/AE)
    function findRoot(f) {
        for (var i = 0; f && i < 6; i++, f = f.parent)
            if (new Folder(f.fsName + "/RENDER").exists || new Folder(f.fsName + "/MATERIALI").exists) return f;
        return null;
    }
    var pick = Folder.selectDialog("Izvēlies PROJEKTA mapi (tajā, kur ir MATERIALI, PROJEKTI, RENDER, SKATUVE)");
    if (!pick) return;
    var root = findRoot(pick);
    if (!root) { alert("Šajā mapē (un virs tās) nav RENDER vai MATERIALI — izvēlies projekta galveno mapi."); return; }
    var aeDir = new Folder(root.fsName + "/PROJEKTI/AE");
    if (!aeDir.exists) aeDir.create();
    var target = new File(aeDir.fsName + "/" + root.name + "_MAPPING.aep");

    // Izmēri no Cuerator projekta faila (tikai no ŠĪ projekta mapes)
    function readText(f) { f.encoding = "UTF-8"; if (!f.open("r")) return null; var t = f.read(); f.close(); return t; }
    function parseJson(t) { if (typeof JSON !== "undefined" && JSON.parse) return JSON.parse(t); return eval("(" + t + ")"); }
    function okSize(o) { return o && o.width > 0 && o.height > 0; }
    var B = { w: 1920, h: 1080 }, S = null, piez = [];
    var pf = new File(root.fsName + "/PROJEKTI/Cuerator/project.json");
    if (pf.exists) {
        try {
            var D = parseJson(readText(pf)), T = D.tech || {};
            if (T.fps > 0) FPS = T.fps;
            if (okSize(T.output)) B = { w: T.output.width, h: T.output.height };
            else piez.push("Build izmērs nav ievadīts Cuerator — 1920×1080");
            if (D.settings && D.settings.serverMapping === "compact") {
                if (okSize(T.serverOutput)) S = { w: T.serverOutput.width, h: T.serverOutput.height };
                else piez.push("Server izmērs nav ievadīts Cuerator — tāds pats kā build");
            }
        } catch (eP) { piez.push("project.json nevar nolasīt (" + eP.message + ") — 1920×1080"); }
    } else piez.push("Cuerator projekta faila nav — 1920×1080");
    if (!S) S = B;
    // 0.9.4: izmēri nav ievadīti → pasaka PIRMS izveides (var turpināt ar 1920×1080 vai pārtraukt un ievadīt Cuerator → Projekta dati → Tehniskie dati)
    if (piez.length && !confirm("Cuerator nav visu izmēru:\n\u26A0 " + piez.join("\n\u26A0 ") + "\n\nTurpināt ar šiem izmēriem?\n(Atcelt → ievadi izmērus Cuerator: Projekta dati → Tehniskie dati.)")) return;
    if (target.exists && !confirm(target.name + " jau eksistē. Pārrakstīt?")) return;

    var proj = app.project || app.newProject();
    app.beginUndoGroup("Cuerator 1 mapping");
    var f = proj.items.addFolder("_MAPPING");
    var g = proj.items.addFolder("PIXELMAP"); g.parentFolder = f;
    function comp(name, w, h, note) { var c = proj.items.addComp(name, w, h, 1, 10, FPS); c.parentFolder = f; c.comment = note; return c; }
    comp("MAPPING_build",  B.w, B.h, "Cuerator: organiskais ekrānu izkārtojums — tajā būvē numurus");
    comp("MAPPING_server", S.w, S.h, "Cuerator: kompaktais izkārtojums serveriem (ja nav vajadzīgs — atstāj tādu pašu kā build)");
    comp("MAPPING_stage",  STAGE_W, STAGE_H, "Cuerator: skatuves foto/render ar ekrāniem stage skatam");
    app.endUndoGroup();

    proj.save(target);
    alert("Saglabāts: PROJEKTI/AE/" + target.name +
          "\nMAPPING_build " + B.w + "×" + B.h + " · MAPPING_server " + S.w + "×" + S.h + " · MAPPING_stage " + STAGE_W + "×" + STAGE_H + " · " + FPS + " fps" +
          (piez.length ? "\n\n⚠ " + piez.join("\n⚠ ") : "") +
          "\n\nTagad: uzbūvē ekrānus, saglabā.\nNosaukumus nemaini — pēc tiem 2. skripts tos atrod.");
})();

// Cuerator 1 — MAPPING projekta sagatave (2027-01-01, v6: arī MAPPING_server jau satur ekrānus, ja render mapping atsevišķs; v5: MAPPING_stage jau satur ekrānus; v4: vairāki ekrāni; v3: brīdina pirms izveides, ja Build izmērs nav ievadīts)
// Kad: projekta sākumā, tukšā AE projektā (File > New Project), vienreiz.
// Ko dara: izveido _MAPPING mapi ar MAPPING_build / MAPPING_server / MAPPING_stage (+ PIXELMAP)
//          un saglabā projektu kā <projekta mape>/PROJEKTI/AE/<projekts>_MAPPING.aep
// Izmēri: MAPPING_build = Cuerator "Izvade — build mapping"; MAPPING_server = "server mapping" (ja atsevišķs kompakts, citādi = build);
//         MAPPING_stage = 1920×1080; fps no Cuerator. Ja Cuerator izmēru nav — 1920×1080 (paziņo).
// Vairāki ekrāni (Cuerator → Projekta dati → Ekrāni): katram MAPPING_<ekrāns>; ja ekrānam atsevišķs render mapping —
//         MAPPING_build_<ekrāns> un MAPPING_server_<ekrāns>. MAPPING_stage — viena visiem.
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

    // ---- EKRĀNI (0.9.7; tie paši likumi kā rīkā core/screens.js) ----
    // Vairāki ekrāni: ekrānam bez atsevišķa render mapping — <īsais>_<ekrāns>; ar atsevišķu — <īsais>_build_<ekrāns> un <īsais>_server_<ekrāns>.
    // Vecās kompozīcijas bez ekrāna nosaukuma (<īsais>_build, <īsais>_server) pieder pirmajam ekrānam. Stage — viena: <īsais>_stage.
    function norm(s) { return String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, ""); }
    function readScreens(D) {
        var T = (D && D.tech) || {}, raw = T.displays || [], out = [];
        for (var i = 0; i < raw.length; i++) {
            var s = raw[i]; if (!s || !s.fileName) continue;
            var o = (i === 0 ? T.output : s.output) || {}, so = (i === 0 ? T.serverOutput : s.serverOutput) || {};
            var sm = i === 0 ? (D.settings && D.settings.serverMapping) : s.serverMapping;
            out.push({ id: s.id, name: s.name || s.fileName, file: s.fileName, names: [s.fileName].concat(s.oldFileNames || []), first: i === 0,
                compact: sm === "compact", w: o.width || 0, h: o.height || 0, sw: so.width || 0, sh: so.height || 0 });
        }
        return out;
    }
    var B = { w: 1920, h: 1080 }, S = null, piez = [], EKR = [];
    var pf = new File(root.fsName + "/PROJEKTI/Cuerator/project.json");
    if (pf.exists) {
        try {
            var D = parseJson(readText(pf)), T = D.tech || {};
            if (T.fps > 0) FPS = T.fps;
            EKR = readScreens(D);
            if (EKR.length > 1) {
                for (var ei = 0; ei < EKR.length; ei++) {
                    var E = EKR[ei];
                    if (!(E.w > 0 && E.h > 0)) { E.w = 1920; E.h = 1080; piez.push(E.name + ": izmērs nav ievadīts Cuerator — 1920×1080"); }
                    if (E.compact && !(E.sw > 0 && E.sh > 0)) { E.sw = E.w; E.sh = E.h; piez.push(E.name + ": render mapping izmērs nav ievadīts — tāds pats kā build"); }
                }
            } else {
            if (okSize(T.output)) B = { w: T.output.width, h: T.output.height };
            else piez.push("Build izmērs nav ievadīts Cuerator — 1920×1080");
            if (D.settings && D.settings.serverMapping === "compact") {
                if (okSize(T.serverOutput)) S = { w: T.serverOutput.width, h: T.serverOutput.height };
                else piez.push("Server izmērs nav ievadīts Cuerator — tāds pats kā build");
            }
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
    var made = [], forStage = [];
    if (EKR.length > 1) {
        for (var ej = 0; ej < EKR.length; ej++) {
            var K = EKR[ej];
            var bn = (K.compact ? "MAPPING_build_" : "MAPPING_") + K.file;
            forStage.push(comp(bn, K.w, K.h, "Cuerator: ekrāns " + K.name + " — tajā būvē numurus" + (K.compact ? "" : " (tas pats arī serverim)")));
            made.push(bn + " " + K.w + "×" + K.h);
            if (K.compact) {
                comp("MAPPING_server_" + K.file, K.sw, K.sh, "Cuerator: ekrāns " + K.name + " — kompaktais izkārtojums serverim").layers.add(forStage[forStage.length - 1]);
                made.push("MAPPING_server_" + K.file + " " + K.sw + "×" + K.sh);
            }
        }
    } else {
    forStage.push(comp("MAPPING_build",  B.w, B.h, "Cuerator: organiskais ekrānu izkārtojums — tajā būvē numurus"));
    var ms = comp("MAPPING_server", S.w, S.h, "Cuerator: kompaktais izkārtojums serveriem (ja nav vajadzīgs — atstāj tādu pašu kā build)");
    // Atsevišķs render mapping: ekrāni jau iekšā. Saliec tos te vienreiz (kopijas + maskas) — visu numuru _server būs tāds pats.
    if (D && D.settings && D.settings.serverMapping === "compact") ms.layers.add(forStage[0]);
    made.push("MAPPING_build " + B.w + "×" + B.h); made.push("MAPPING_server " + S.w + "×" + S.h);
    }
    // MAPPING_stage: ekrāni jau iekšā (blakus). Uzliec tos savās vietās uz skatuves bildes — 2. skripts katram numuram dublēs tieši šo.
    var st = comp("MAPPING_stage",  STAGE_W, STAGE_H, "Cuerator: skatuves foto/render ar ekrāniem — paraugs visu numuru _stage"), tw = 0, mh = 0, si;
    for (si = 0; si < forStage.length; si++) { tw += forStage[si].width; if (forStage[si].height > mh) mh = forStage[si].height; }
    var sk = Math.min(STAGE_W / tw, STAGE_H / mh), sx = (STAGE_W - tw * sk) / 2;
    for (si = 0; si < forStage.length; si++) {
        var sl = st.layers.add(forStage[si]);
        sl.property("Scale").setValue([sk * 100, sk * 100]);
        sl.property("Position").setValue([sx + forStage[si].width * sk / 2, STAGE_H / 2]);
        sx += forStage[si].width * sk;
    }
    app.endUndoGroup();

    proj.save(target);
    alert("Saglabāts: PROJEKTI/AE/" + target.name +
          "\n" + made.join(" · ") + " · MAPPING_stage " + STAGE_W + "×" + STAGE_H + " · " + FPS + " fps" +
          (piez.length ? "\n\n⚠ " + piez.join("\n⚠ ") : "") +
          "\n\nTagad: uzbūvē ekrānus. MAPPING_stage ieliec skatuves bildi un uzliec ekrānus savās vietās — tieši tā izskatīsies visu numuru stage." +
          (/MAPPING_server_/.test(made.join(" ")) || (D && D.settings && D.settings.serverMapping === "compact") ? " MAPPING_server saliec ekrānus kompakti (slāņa kopijas + maskas): tāds būs visu numuru server." : "") + " Saglabā.\nNosaukumus nemaini — pēc tiem 2. skripts tos atrod.");
})();

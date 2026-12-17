// Cuerator 2 — galvenais (SHOW) projekts (2026-12-02, v3: viens numurs no Cuerator pogas "Izveidot AE comps"; ae-comps.json rīkam)
// Kad: kad MAPPING projekts gatavs. Tukšā AE projektā (File > New Project).
// Ko dara: 1) atrod un importē PROJEKTI/AE/<projekts>_MAPPING.aep
//          2) izveido _MATERIALI un _RENDER ar numuru kompozīcijām <īsais>_build / _stage / _server, izmēri no mapping
//             Numurus (dziesmas) ņem no PROJEKTI/Cuerator/project.json — aktīvais setlist Cuerator rīkā.
//          3) eksportē pa vienam kadram no katras MAPPING_ kompozīcijas uz SKATUVE/mapping/ (rīkam: izmēri + skatuves sadaļa)
//          4) saglabā kā PROJEKTI/AE/<projekts>_SHOW.aep
// Jaunus numurus vēlāk: pievieno tos Cuerator, tad palaid šo pašu skriptu atvērtajā SHOW projektā —
// esošo neaiztiek, pievieno tikai trūkstošo.
// Cuerator poga "Izveidot AE comps" iestata $.global.CUERATOR_CUE = <numura id> → tikai šis numurs (atvērtajā SHOW projektā).
// Beigās ieraksta PROJEKTI/Cuerator/ae-comps.json — kuriem numuriem AE ir kompozīcijas (rīks pēc tā maina statusu "Nav AE").
(function () {
    var ONLY = (typeof $.global.CUERATOR_CUE === "string" && $.global.CUERATOR_CUE) ? $.global.CUERATOR_CUE : null;
    $.global.CUERATOR_CUE = undefined;
    var NOKL_ILGUMS = 240;   // sekundes, ja numura ilgums Cuerator vēl nav zināms (kompozīcijas garumu var mainīt vēlāk)
    var MAT = ["audio", "bildes", "prerender", "stock"];

    var proj = app.project || app.newProject();
    // Atrod projekta sakni: kāpj augšup, līdz mapē ir RENDER vai MATERIALI (der, ja izvēlas arī apakšmapi, piem. PROJEKTI/AE)
    function findRoot(f) {
        for (var i = 0; f && i < 6; i++, f = f.parent)
            if (new Folder(f.fsName + "/RENDER").exists || new Folder(f.fsName + "/MATERIALI").exists) return f;
        return null;
    }
    var root = proj.file ? findRoot(proj.file.parent) : null;
    if (!root) { var pick = Folder.selectDialog("Izvēlies PROJEKTA mapi (tajā, kur ir MATERIALI, PROJEKTI, RENDER)"); if (!pick) return; root = findRoot(pick); }
    if (!root) { alert("Neatradu projekta mapi (ar RENDER / MATERIALI)."); return; }

    // ---- NUMURI no Cuerator projekta faila (tikai no ŠĪ projekta mapes) ----
    function readText(f) { f.encoding = "UTF-8"; if (!f.open("r")) return null; var t = f.read(); f.close(); return t; }
    function parseJson(t) { if (typeof JSON !== "undefined" && JSON.parse) return JSON.parse(t); return eval("(" + t + ")"); }
    function toShort(t) {   // rezerve, ja numuram nav īsā nosaukuma (rīks to parasti jau ir ierakstījis)
        var map = { "ā":"a","č":"c","ē":"e","ģ":"g","ī":"i","ķ":"k","ļ":"l","ņ":"n","š":"s","ū":"u","ž":"z",
                    "Ā":"A","Č":"C","Ē":"E","Ģ":"G","Ī":"I","Ķ":"K","Ļ":"L","Ņ":"N","Š":"S","Ū":"U","Ž":"Z" };
        var o = ""; for (var i = 0; i < t.length; i++) { var ch = t.charAt(i); o += map[ch] || ch; }
        return o.replace(/[^A-Za-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
    }
    var NUMURI = [], avots = "";
    var pf = new File(root.fsName + "/PROJEKTI/Cuerator/project.json");
    if (pf.exists) {
        try {
            var D = parseJson(readText(pf)), sl = null;
            for (var si = 0; si < D.setlists.length; si++) if (D.setlists[si].id === D.activeSetlist) sl = D.setlists[si];
            if (!sl) sl = D.setlists[0];
            for (var oi = 0; oi < sl.order.length; oi++) {
                var C = D.cues[sl.order[oi]]; if (!C) continue;
                var isais = C.shortName || toShort(C.title || ""); if (!isais) continue;
                NUMURI.push({ id: sl.order[oi], isais: isais, dur: C.duration > 0 ? C.duration : 0 });
            }
            avots = "Cuerator projekta fails (" + NUMURI.length + " numuri)";
        } catch (eP) { alert("Nevar nolasīt PROJEKTI/Cuerator/project.json:\n" + eP.message); return; }
    }
    if (!NUMURI.length) {
        var txt = prompt("Cuerator projekta faila nav (vai tajā nav numuru).\nIeraksti numuru īsos nosaukumus, atdalītus ar komatu:", "");
        if (!txt) return;
        var parts = txt.split(",");
        for (var pi = 0; pi < parts.length; pi++) { var sn = toShort(parts[pi]); if (sn) NUMURI.push({ isais: sn, dur: 0 }); }
        avots = "ievadīts ar roku (" + NUMURI.length + " numuri)";
    }

    var VISI = NUMURI;
    if (ONLY) {
        NUMURI = [];
        for (var qi = 0; qi < VISI.length; qi++) if (VISI[qi].id === ONLY) NUMURI.push(VISI[qi]);
        if (!NUMURI.length) { alert("Cuerator: šis numurs nav aktīvajā setlist (project.json)."); return; }
        if (!proj.file) { alert("Atver šī projekta SHOW .aep (PROJEKTI/AE) un mēģini vēlreiz."); return; }
    }

    function findItem(name, type, parent) {
        for (var i = 1; i <= proj.numItems; i++) { var it = proj.item(i);
            if (it.name === name && it instanceof type && (!parent || it.parentFolder === parent)) return it; }
        return null;
    }
    function folder(name, parent) {
        var f = findItem(name, FolderItem, parent || proj.rootFolder); if (f) return f;
        f = proj.items.addFolder(name); if (parent) f.parentFolder = parent; return f;
    }

    // Vai numura kompozīcija jau ir? Der arī vecais nosaukums ar kārtas numuru (010_Saule_build).
    function hasComp(base, role) {
        var re = new RegExp("^(\\d{3}_)?" + base.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "_" + role + "$", "i");
        for (var i = 1; i <= proj.numItems; i++) { var it = proj.item(i); if (it instanceof CompItem && re.test(it.name)) return true; }
        return false;
    }

    app.beginUndoGroup("Cuerator 2 show projekts");
    var log = ["Numuri: " + avots];

    // 1) MAPPING
    var mBuild = findItem("MAPPING_build", CompItem);
    if (!mBuild) {
        var mf = new File(root.fsName + "/PROJEKTI/AE/" + root.name + "_MAPPING.aep");
        if (!mf.exists) mf = File.openDialog("Neatradu " + mf.name + ". Izvēlies MAPPING .aep");
        if (!mf) { app.endUndoGroup(); return; }
        var imported = proj.importFile(new ImportOptions(mf));        // AE ieliek mapē "<fails>.aep"
        var inner = null;
        for (var i = 1; i <= imported.numItems; i++) if (imported.item(i).name === "_MAPPING") inner = imported.item(i);
        if (inner) { inner.parentFolder = proj.rootFolder; if (imported.numItems === 0) imported.remove(); }
        else imported.name = "_MAPPING";
        log.push("Importēts mapping: " + mf.name);
        mBuild = findItem("MAPPING_build", CompItem);
    } else log.push("Mapping jau ir projektā");
    var mServer = findItem("MAPPING_server", CompItem) || mBuild;
    var mStage  = findItem("MAPPING_stage",  CompItem);
    if (!mBuild || !mStage) { app.endUndoGroup(); alert("Mapping projektā nav MAPPING_build / MAPPING_stage."); return; }

    // 3) kadri rīkam (vienam numuram nav vajadzīgi)
    var md = new Folder(root.fsName + "/SKATUVE/mapping"); if (!md.exists) md.create();
    var mapDir = md.fsName + "/";
    var maps = ONLY ? [] : [mBuild, mServer, mStage];
    for (var m = 0; m < maps.length; m++) {
        try { maps[m].saveFrameToPng(0, new File(mapDir + maps[m].name + ".png")); }
        catch (e) { log.push("PNG " + maps[m].name + " neizdevās"); }
    }

    // 2) materiāli + numuri
    var fMat = folder("_MATERIALI");
    var fKop = folder("_KOPEJIE", fMat);
    for (var k = 0; k < MAT.length; k++) folder(MAT[k], fKop);
    var fRen = folder("_RENDER");
    var jauni = 0;
    for (var n = 0; n < NUMURI.length; n++) {
        var N = NUMURI[n], base = N.isais;
        if (hasComp(base, "build")) { log.push(base + " — jau ir"); continue; }
        if (!N.dur) { N.dur = NOKL_ILGUMS; log.push(base + " — ilgums nav zināms, kompozīcija " + NOKL_ILGUMS + " s (pamaini, ja vajag)"); }
        jauni++;
        var fM = folder(base, fMat); for (var s = 0; s < MAT.length; s++) folder(MAT[s], fM);
        var fR = folder(base, fRen);
        function comp(role, src) {
            var c = proj.items.addComp(base + "_" + role, src.width, src.height, src.pixelAspect, N.dur, mBuild.frameRate);
            c.parentFolder = fR; c.comment = "Cuerator: " + N.isais + " / " + role; return c;
        }
        var cBuild = comp("build", mBuild), cServer = comp("server", mServer), cStage = comp("stage", mStage);
        var g = cBuild.layers.add(mBuild); g.guideLayer = true;
        cServer.layers.add(cBuild);                        // kompaktam mappingam: ekrānus pārliek šeit
        var l = cStage.layers.add(cBuild);                 // šeit corner pin uz skatuves virsmām
        var sc = Math.min(cStage.width / cBuild.width, cStage.height / cBuild.height) * 100; l.property("Scale").setValue([sc, sc]);
        cStage.layers.add(mStage).moveToEnd();
        log.push(base + " — izveidots (" + mBuild.width + "×" + mBuild.height + ")");
    }
    app.endUndoGroup();

    // 4) saglabāt
    if (!proj.file) {
        var aeDir = new Folder(root.fsName + "/PROJEKTI/AE"); if (!aeDir.exists) aeDir.create();
        proj.save(new File(aeDir.fsName + "/" + root.name + "_SHOW.aep"));
        log.push("Saglabāts: PROJEKTI/AE/" + root.name + "_SHOW.aep");
    }
    // 5) rīkam: kuriem numuriem AE ir kompozīcijas (tikai, ja numuri nāk no project.json)
    try {
        var ir = [];
        for (var vi = 0; vi < VISI.length; vi++) if (VISI[vi].id && hasComp(VISI[vi].isais, "build")) ir.push('"' + VISI[vi].id + '"');
        if (ir.length || pf.exists) {
            var cf = new File(root.fsName + "/PROJEKTI/Cuerator/ae-comps.json");
            cf.encoding = "UTF-8";
            if (cf.open("w")) {
                cf.write('{"aep":' + (proj.file ? '"' + proj.file.fsName.replace(/\\/g, "\\\\").replace(/"/g, '\\"') + '"' : "null")
                    + ',"at":"' + new Date().toUTCString() + '","cues":[' + ir.join(",") + ']}');
                cf.close();
            }
        }
    } catch (eW) { log.push("ae-comps.json neizdevās: " + eW.message); }

    if (ONLY) { alert("Cuerator: " + (jauni ? NUMURI[0].isais + " — kompozīcijas izveidotas (_build / _server / _stage)." : NUMURI[0].isais + " — kompozīcijas jau bija.") + (proj.file ? "\nSaglabā projektu (⌘S)." : "")); return; }
    alert("Cuerator 2 — jauni numuri: " + jauni + "\n" + log.join("\n") + "\n\nRenderēšanai: 3_Render_Cuerator_script.jsx");
})();

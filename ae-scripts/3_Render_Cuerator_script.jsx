// Cuerator 3 — renderēt jaunu versiju (2027-01-01, v8: servera faili bez skaņas; v7: vairāki ekrāni ar kopīgu versiju, versijas ar diviem cipariem (v04); v6: versija ņem vērā arī nodotos failus)
// Palaiž KATRU REIZI, kad gribi renderēt: Project panelī iezīmē VIENU vai vairākas kompozīcijas (…_build / …_stage / …_server)
// (ja nekas nav iezīmēts — ņem atvērto kompozīciju)
// un palaid skriptu. Tas Render Queue pievieno ierakstus ar pareizu mapi, nākamo versijas numuru un iestatījumiem.
// Pēc tam vienkārši spied Render.  Ērtībai var piešķirt savu taustiņu kombināciju (sk. piezīmi lejā).
// Faili bez kārtas numura: Saule_build_v03.mp4. Vecās kompozīcijas ar numuru (010_Saule_build) arī der —
// numurs failā netiek likts, un versiju secība turpinās no vecajiem failiem (010_Saule_build_v7 → Saule_build_v08).
// Vairāki ekrāni (Cuerator → Ekrāni): visi numura ekrāni vienā reizē saņem VIENU versiju. Ekrānam bez atsevišķa render mapping
// kompozīcija ir viena (Saule_MAIN) → skripts jautā: preview (RENDER/BUILD), servera fails (RENDER/SERVERIEM) vai abi.
// Vienam numuram versijas numurs preview un serverim ir kopīgs: Saule_MAIN_v04.mp4 un Saule_MAIN_v04.mov vienmēr ir tas pats saturs.
// Ja iezīmēti ne visi ekrāni — jautā, vai pievienot pārējos.
// Preview un stage failiem skaņa paliek; servera failiem skaņu izslēdz (numura _build kompozīcijā ir audio, operatoram to nevajag).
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
    // Servera fails bez skaņas. Atgriež false, ja AE to neizdara (tad ierakstā pie faila redzams brīdinājums).
    function audioOff(om) {
        function isOff() { try { return /off|^0$|false/i.test(String(om.getSetting("Output Audio"))); } catch (e) { return null; } }
        var ways = ["Off", 0, false];
        for (var i = 0; i < ways.length; i++) {
            try { om.setSettings({ "Output Audio": ways[i] }); } catch (e) { continue; }
            if (isOff() === true) return true;      // tikai, ja AE apstiprina
        }
        return false;
    }
    var askAlpha = false;
    try { askAlpha = ScriptUI.environment.keyboardState.shiftKey; } catch (eK) {}
    function tryTemplate(om, list) {
        for (var i = 0; i < list.length; i++) { if (!list[i]) continue; try { om.applyTemplate(list[i]); return list[i]; } catch (e) {} }
        return null;
    }


    // ---- EKRĀNI (0.9.7, v7; tie paši likumi kā rīkā core/screens.js) ----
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

    // <īsais> + (loma) + (ekrāns) + (alpha / variants): "Saule_build_MAIN_V2" → Saule · build · MAIN · variants V2
    function readTail(rest, scr) {
        var r = rest, role = null, alpha = false, screen = null, all = [], i, j;
        function eat(w) {
            if (r === w) { r = ""; return true; }
            if (r.indexOf(w + "_") === 0) { r = r.substr(w.length + 1); return true; }
            return false;
        }
        for (i = 0; i < scr.length; i++) for (j = 0; j < scr[i].names.length; j++) all.push({ s: scr[i], n: norm(scr[i].names[j]) });
        all.sort(function (a, b) { return b.n.length - a.n.length; });
        function eatScreen() { for (var k = 0; k < all.length; k++) if (all[k].n && eat(all[k].n)) return all[k].s; return null; }
        screen = eatScreen();
        if (!screen) {
            var roles = ["build", "stage", "server"];
            for (i = 0; i < roles.length; i++) if (eat(roles[i])) { role = roles[i]; break; }
            if (role) { alpha = eat("alpha"); screen = eatScreen(); }
        }
        var toks = r ? r.split("_") : [], v = [];
        for (i = 0; i < toks.length; i++) { if (toks[i] === "alpha") alpha = true; else if (toks[i]) v.push(toks[i]); }
        return { role: role, alpha: alpha, screen: screen, variant: v.join("_") };
    }
    function splitName(name, cues, scr) {
        var key = norm(name), keys = [key, key.replace(/^\d{1,4}_/, "")], best = null;
        for (var a = 0; a < keys.length && !best; a++)
            for (var i = 0; i < cues.length; i++) {
                var sk = norm(cues[i].isais);
                if (!sk || keys[a].indexOf(sk + "_") !== 0) continue;
                var t = readTail(keys[a].substr(sk.length + 1), scr);
                if (!t.role && !t.screen) continue;
                if (!best || sk.length > best.len) { best = t; best.cue = cues[i]; best.len = sk.length; }
            }
        return best;
    }
    // Numura kompozīcija lomai un ekrānam (bez variantiem). Der arī vecie nosaukumi un kārtas numurs priekšā (010_).
    function screenComp(base, role, S) {
        var want = [], i, j;
        for (i = 0; i < S.names.length; i++) want.push(norm(base + "_" + role + "_" + S.names[i]));
        if (S.first) want.push(norm(base + "_" + role));
        if (role === "build" || !S.compact) for (i = 0; i < S.names.length; i++) want.push(norm(base + "_" + S.names[i]));
        if (role === "server" && !S.compact) { for (i = 0; i < S.names.length; i++) want.push(norm(base + "_build_" + S.names[i])); if (S.first) want.push(norm(base + "_build")); }
        for (j = 0; j < want.length; j++)
            for (i = 1; i <= proj.numItems; i++) {
                var it = proj.item(i);
                if (it instanceof CompItem && (norm(it.name) === want[j] || norm(it.name).replace(/^\d{3}_/, "") === want[j])) return it;
            }
        return null;
    }

    function readText(f) { f.encoding = "UTF-8"; if (!f.open("r")) return null; var t = f.read(); f.close(); return t; }
    function parseJson(t) { if (typeof JSON !== "undefined" && JSON.parse) return JSON.parse(t); return eval("(" + t + ")"); }
    var EKR = [], CUES = [];
    var pf = new File(root.fsName + "/PROJEKTI/Cuerator/project.json");
    if (pf.exists) {
        try {
            var D = parseJson(readText(pf)); EKR = readScreens(D);
            for (var cid in D.cues) if (D.cues.hasOwnProperty(cid) && D.cues[cid].shortName) CUES.push({ id: cid, isais: D.cues[cid].shortName });
        } catch (eP) { alert("Nevar nolasīt PROJEKTI/Cuerator/project.json:\n" + eP.message + "\nNekas nav pievienots."); return; }
    }
    var MULTI = EKR.length > 1;

    // Lielākā esošā versija šim numuram mapēs dirs (faili, nodotie faili, Render Queue) — neatkarīgi no ekrāna
    function maxVersion(dirs, cue) {
        var max = 0;
        function see(name) {
            var m = String(name).replace(/\.[^.]+$/, "").match(/^(.*)_v(\d+)$/i);
            if (!m) return;
            var P = splitName(m[1], CUES, EKR);
            if (P && P.cue.id === cue.id && P.role !== "stage" && +m[2] > max) max = +m[2];
        }
        for (var d = 0; d < dirs.length; d++) {
            if (dirs[d].exists) {
                var fs = dirs[d].getFiles(); for (var i = 0; i < fs.length; i++) see(decodeURI(fs[i].name));
                var dn = deliveredNames(dirs[d]); for (i = 0; i < dn.length; i++) see(dn[i]);
            }
            var rq = proj.renderQueue.items;
            for (var q = 1; q <= rq.length; q++) {
                try {
                    for (var o = 1; o <= rq[q].numOutputModules; o++) {
                        var fl = rq[q].outputModule(o).file;
                        if (fl && fl.parent.fsName === dirs[d].fsName) see(decodeURI(fl.name));
                    }
                } catch (eQ) {}
            }
        }
        return max;
    }
    // Viens logs: kas jārenderē un vai pievienot pārējos ekrānus. Atgriež null, ja atcelts.
    function askRender(needRole, others) {
        var w = new Window("dialog", "Cuerator — renderēt"), a = null, b = null, c = null;
        w.orientation = "column"; w.alignChildren = ["left", "top"];
        if (needRole) {
            w.add("statictext", undefined, "Ko renderēt?");
            a = w.add("checkbox", undefined, "Preview (H.264, RENDER/BUILD)"); a.value = true;
            b = w.add("checkbox", undefined, "Servera fails (" + SERVER_VEIDNE + ", RENDER/SERVERIEM)"); b.value = false;
        }
        if (others.length) {
            w.add("statictext", undefined, "Nav iezīmēti visi ekrāni.");
            c = w.add("checkbox", undefined, "Pievienot arī: " + others.join(", ")); c.value = true;
        }
        var g = w.add("group");
        g.add("button", undefined, "Pievienot Render Queue", { name: "ok" });
        g.add("button", undefined, "Atcelt", { name: "cancel" });
        if (w.show() !== 1) return null;
        return { build: a ? a.value : false, server: b ? b.value : false, all: c ? c.value : false };
    }

    // JOBS: { comp, r (loma), alpha, variant, outBase, v }
    var JOBS = [], log = [];
    if (!EKR.length) {
        // Viens ekrāns bez nosaukuma — kā līdz v6 (versiju nosaka, pievienojot Render Queue)
        for (var c0 = 0; c0 < comps.length; c0++) {
            var P0 = parse(comps[c0].name);
            if (!P0) { log.push(comps[c0].name + ": nav loma (_build/_stage/_server) — izlaists"); continue; }
            JOBS.push({ comp: comps[c0], r: P0.role, alpha: P0.alpha, variant: P0.variant, outBase: P0.base, v: 0 });
        }
    } else {
        var pick2 = [], needRole = false;
        for (var c1 = 0; c1 < comps.length; c1++) {
            var Q = splitName(comps[c1].name, CUES, EKR);
            if (!Q) { log.push(comps[c1].name + ": nav numura, lomas vai ekrāna nosaukuma — izlaists"); continue; }
            if (!Q.screen) Q.screen = EKR[0];
            Q.comp = comps[c1];
            if (!Q.role) { if (Q.screen.compact) Q.role = "build"; else { Q.ask = true; needRole = true; } }
            pick2.push(Q);
        }
        var has = function (list, cue, role, S) {
            for (var i = 0; i < list.length; i++) if (list[i].cue.id === cue.id && list[i].screen.id === S.id && list[i].role !== "stage" && (list[i].ask || !role || list[i].role === role)) return true;
            return false;
        };
        var others = [], seen = {};
        if (MULTI) for (var p1 = 0; p1 < pick2.length; p1++) {
            if (pick2[p1].role === "stage") continue;
            for (var s1 = 0; s1 < EKR.length; s1++)
                if (!has(pick2, pick2[p1].cue, pick2[p1].role, EKR[s1]) && !seen[EKR[s1].id]) { seen[EKR[s1].id] = true; others.push(EKR[s1].name); }
        }
        var A = { build: true, server: false, all: false };
        if (needRole || others.length) {
            A = askRender(needRole, others);
            if (!A) return;
            if (needRole && !A.build && !A.server) { alert("Nekas nav atzīmēts — nekas nav pievienots."); return; }
        }
        var full = [];
        for (var p2 = 0; p2 < pick2.length; p2++) {
            var X = pick2[p2], rr = X.ask ? [] : [X.role];
            if (X.ask) { if (A.build) rr.push("build"); if (A.server) rr.push("server"); }
            for (var r2 = 0; r2 < rr.length; r2++) full.push({ comp: X.comp, cue: X.cue, screen: X.screen, role: rr[r2], alpha: X.alpha, variant: X.variant });
        }
        if (A.all) {
            var base0 = full.length;
            for (var f1 = 0; f1 < base0; f1++) {
                if (full[f1].role === "stage") continue;
                for (var s2 = 0; s2 < EKR.length; s2++) {
                    if (has(full, full[f1].cue, full[f1].role, EKR[s2])) continue;
                    var oc = screenComp(full[f1].cue.isais, full[f1].role, EKR[s2]);
                    if (oc) full.push({ comp: oc, cue: full[f1].cue, screen: EKR[s2], role: full[f1].role, alpha: full[f1].alpha, variant: "" });
                    else if (!seen[full[f1].cue.id + EKR[s2].id]) { seen[full[f1].cue.id + EKR[s2].id] = true; log.push("⚠ " + full[f1].cue.isais + ": ekrānam " + EKR[s2].name + " nav kompozīcijas (palaid 2. skriptu)"); }
                }
            }
        }
        // Versijas: nākamā numuram (kopīga visiem ekrāniem; vairākiem ekrāniem — arī preview un serverim). Varianti — katrs nākamais numurs.
        var next = {}, round = {};
        for (var f2 = 0; f2 < full.length; f2++) {
            var J = full[f2], out;
            if (J.role === "stage") { JOBS.push({ comp: J.comp, r: "stage", alpha: J.alpha, variant: J.variant, outBase: J.cue.isais + "_stage", v: 0 }); continue; }
            var vk = J.cue.id + (MULTI ? "" : "|" + J.role);
            if (!next[vk]) {
                var ds = MULTI ? [new Folder(root.fsName + "/" + MAPES.build), new Folder(root.fsName + "/" + MAPES.server)] : [new Folder(root.fsName + "/" + MAPES[J.role])];
                next[vk] = maxVersion(ds, J.cue) + 1;
            }
            var rk = J.cue.id + "|" + J.role + "|" + J.screen.id;
            round[rk] = (round[rk] || 0) + 1;
            out = !MULTI ? J.cue.isais + "_" + J.role : J.cue.isais + "_" + (J.screen.compact ? J.role + "_" : "") + J.screen.file;
            JOBS.push({ comp: J.comp, r: J.role, alpha: J.alpha, variant: J.variant, outBase: out, v: next[vk] + round[rk] - 1 });
        }
    }

    app.beginUndoGroup("Cuerator renderēt versiju");
    for (var c = 0; c < JOBS.length; c++) {
        var P = JOBS[c], comp = P.comp, r = P.r;
        var dir = new Folder(root.fsName + "/" + MAPES[r]);
        if (!dir.exists) dir.create();
        var v = P.v || nextVersion(dir, P.outBase);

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
        if (r === "server") note.push(audioOff(om) ? "bez skaņas" : "⚠ skaņu neizdevās izslēgt — Output Module izslēdz Audio Output ar roku");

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
        var outName = P.outBase + (P.alpha && r === "server" ? "_" + ALFA_VARDS : "") + "_v" + (v < 10 ? "0" : "") + v;   // v04, v14; vecie v3 skaitās tajā pašā secībā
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

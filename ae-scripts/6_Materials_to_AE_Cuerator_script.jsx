// Cuerator 6 — "Materiāli → AE": numuru faili no mapes MATERIALI uz AE projektu (2027-01-01, v1)
// Kad: pēc "Šova projekts" un katru reizi, kad MATERIALI mapēs pienākuši jauni faili vai audio. Atvērtā SHOW projektā.
// Ko dara: AE mapē _MATERIALI/<numurs>/… importē failus no MATERIALI/<numurs>/ (audio, bildes, prerender, stock un tavas mapes) un
//          _kopejie. Izlaiž references/, teksts/ un no rīka noņemtos failus.
//          Aktīvo audio ieliek <īsais>_build kompozīcijas apakšā kā slēgtu slāni (vairākiem ekrāniem — tikai pirmajā).
//          PSD un AI — kā kompozīcija ar slāņiem (Retain Layer Sizes), numura garumā. Gara kadru rinda — viena sekvence.
// Nedublē: failu, kas AE jau ir (no tā paša ceļa, jebkurā AE mapē un veidā), neimportē; esošo nepārvieto un nepārsauc.
//          Tāds pats nosaukums un izmērs no citas vietas (piem. Downloads) — neimportē, parāda sarakstā.
// Ja _build kompozīcijā audio jau ir — neaiztiek, tikai paziņo, ja aktīvais audio ir cits.
// Diskā neko nemaina. Pirms importa — .aep kopija PROJEKTI/AE/_backup. Viss vienā Undo solī.
(function () {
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
    var NUMURI = [], avots = "", EKR = [];
    var pf = new File(root.fsName + "/PROJEKTI/Cuerator/project.json");
    if (pf.exists) {
        try {
            var D = parseJson(readText(pf)), sl = null;
            EKR = readScreens(D);
            for (var si = 0; si < D.setlists.length; si++) if (D.setlists[si].id === D.activeSetlist) sl = D.setlists[si];
            if (!sl) sl = D.setlists[0];
            for (var oi = 0; oi < sl.order.length; oi++) {
                var C = D.cues[sl.order[oi]]; if (!C) continue;
                var isais = C.shortName || toShort(C.title || ""); if (!isais) continue;
                NUMURI.push({ id: sl.order[oi], isais: isais, dur: C.duration > 0 ? C.duration : 0, cue: C });
            }
            avots = "Cuerator projekta fails (" + NUMURI.length + " numuri)";
        } catch (eP) { alert("Nevar nolasīt PROJEKTI/Cuerator/project.json:\n" + eP.message); return; }
    }
    if (!NUMURI.length) { alert("Cuerator project.json nav numuru."); return; }
    if (!proj.file) { alert("Atver šī projekta SHOW .aep (PROJEKTI/AE) un mēģini vēlreiz."); return; }

    // ---- CEĻI ----
    // macOS vienu un to pašu "ā" failu nosaukumos glabā divos veidos (salikts / burts + zīme); salīdzina vienā formā, bez lielo burtu atšķirības
    var SALIKTI = "ÀÁÂÃÄÅÇÈÉÊËÌÍÎÏÑÒÓÔÕÖÙÚÛÜÝàáâãäåçèéêëìíîïñòóôõöùúûüýÿĀāĂăĄąĆćĈĉĊċČčĎďĒēĔĕĖėĘęĚěĜĝĞğĠġĢģĤĥĨĩĪīĬĭĮįİĴĵĶķĹĺĻļĽľŃńŅņŇňŌōŎŏŐőŔŕŖŗŘřŚśŜŝŞşŠšŢţŤťŨũŪūŬŭŮůŰűŲųŴŵŶŷŸŹźŻżŽžȘșȚț",
        BURTI = "AAAAAACEEEEIIIINOOOOOUUUUYaaaaaaceeeeiiiinooooouuuuyyAaAaAaCcCcCcCcDdEeEeEeEeEeGgGgGgGgHhIiIiIiIiIJjKkLlLlLlNnNnNnOoOoOoRrRrRrSsSsSsSsTtTtUuUuUuUuUuUuWwYyYZzZzZzSsTt",
        ZIMES = "\u0300\u0301\u0302\u0303\u0308\u030A\u0327\u0300\u0301\u0302\u0308\u0300\u0301\u0302\u0308\u0303\u0300\u0301\u0302\u0303\u0308\u0300\u0301\u0302\u0308\u0301\u0300\u0301\u0302\u0303\u0308\u030A\u0327\u0300\u0301\u0302\u0308\u0300\u0301\u0302\u0308\u0303\u0300\u0301\u0302\u0303\u0308\u0300\u0301\u0302\u0308\u0301\u0308\u0304\u0304\u0306\u0306\u0328\u0328\u0301\u0301\u0302\u0302\u0307\u0307\u030C\u030C\u030C\u030C\u0304\u0304\u0306\u0306\u0307\u0307\u0328\u0328\u030C\u030C\u0302\u0302\u0306\u0306\u0307\u0307\u0327\u0327\u0302\u0302\u0303\u0303\u0304\u0304\u0306\u0306\u0328\u0328\u0307\u0302\u0302\u0327\u0327\u0301\u0301\u0327\u0327\u030C\u030C\u0301\u0301\u0327\u0327\u030C\u030C\u0304\u0304\u0306\u0306\u030B\u030B\u0301\u0301\u0327\u0327\u030C\u030C\u0301\u0301\u0302\u0302\u0327\u0327\u030C\u030C\u0327\u0327\u030C\u030C\u0303\u0303\u0304\u0304\u0306\u0306\u030A\u030A\u030B\u030B\u0328\u0328\u0302\u0302\u0302\u0302\u0308\u0301\u0301\u0307\u0307\u030C\u030C\u0326\u0326\u0326\u0326";
    function nfc(s) {
        s = String(s);
        if (!/[\u0300-\u036F]/.test(s)) return s;
        var o = "";
        for (var i = 0; i < s.length; i++) {
            var ch = s.charAt(i), nx = s.charAt(i + 1), hit = "";
            if (nx >= "\u0300" && nx <= "\u036F") for (var k = 0; k < SALIKTI.length; k++) if (BURTI.charAt(k) === ch && ZIMES.charAt(k) === nx) { hit = SALIKTI.charAt(k); break; }
            if (hit) { o += hit; i++; } else o += ch;
        }
        return o;
    }
    function keyOf(p) { return nfc(p).toLowerCase(); }
    function plainKey(s) {   // bez garumzīmēm, mazie burti, pārējais → "_" (kā core/names.js normKey)
        s = nfc(s);
        var o = ""; for (var i = 0; i < s.length; i++) { var k = SALIKTI.indexOf(s.charAt(i)); o += k >= 0 ? BURTI.charAt(k) : s.charAt(i); }
        return o.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
    }
    function nameOf(f) { return decodeURI(f.name); }
    function extOf(n) { var m = n.match(/\.([^.]+)$/); return m ? m[1].toLowerCase() : ""; }

    // ---- AUDIO: tie paši likumi kā rīkā (core/names.js audioSubrole, audioVersion; core/scan.js) ----
    var AUDIO_EXT = { wav: 1, aif: 1, aiff: 1, mp3: 1, m4a: 1, flac: 1, aac: 1, ogg: 1 };
    function audioRole(name) {
        var toks = "_" + plainKey(name) + "_", W = [["minus", "minus minuss instrumental instr playback backing"], ["click", "click klik klikis metronome tc ltc timecode"],
            ["ref", "ref reference demo rough"], ["master", "master mix final"]];
        for (var i = 0; i < W.length; i++) { var ws = W[i][1].split(" "); for (var k = 0; k < ws.length; k++) if (toks.indexOf("_" + ws[k] + "_") >= 0) return W[i][0]; }
        return "";
    }
    function audioVersion(stem) {
        var m = stem.match(/(?:^|[_\- (.])v0*(\d{1,3})(?=$|[_\- ).])/i);
        if (m) return parseInt(m[1], 10) || 1;
        var tries = [/^(.*?)[_\- ]v0*(\d{1,4})$/i, /^(.*?)[_\- ]0*(\d{1,4})$/, /^(.*?[A-Za-z])v0*(\d{1,4})$/, /^(.*?[A-Za-z])0*(\d{1,4})$/];
        for (var i = 0; i < tries.length; i++) { m = stem.match(tries[i]); if (m && m[1]) { var v = parseInt(m[2], 10) || 0; return v >= 1 && v <= 20 ? v : 1; } }
        return 1;
    }
    // Aktīvais audio: master, tad bez lomas, tad minus; lomā — gala (zvaigznīte), citādi lielākā versija, citādi jaunākais fails
    function activeAudio(cue, files) {
        var pins = {}, fin = cue.final || {}, by = { master: [], "": [], minus: [] }, i, k;
        for (k in (cue.pinnedFiles || {})) if (cue.pinnedFiles.hasOwnProperty(k)) pins[keyOf(k)] = cue.pinnedFiles[k];
        for (i = 0; i < files.length; i++) {
            var f = files[i];
            if (!f.audio) continue;
            var pin = pins[keyOf(f.rel)], role = pin && pin.role ? String(pin.role).replace(/^audio-?/, "") : audioRole(f.name);
            if (!by.hasOwnProperty(role)) continue;
            by[role].push({ f: f, v: (pin && pin.version) || audioVersion(f.name.replace(/\.[^.]+$/, "")), t: f.file.modified ? f.file.modified.getTime() : 0 });
        }
        var order = ["master", "", "minus"];
        for (i = 0; i < order.length; i++) {
            var list = by[order[i]]; if (!list.length) continue;
            var star = fin[order[i] ? "audio-" + order[i] : "audio"];
            if (star) for (k = 0; k < list.length; k++) if (keyOf(list[k].f.rel) === keyOf(star)) return list[k].f;
            list.sort(function (a, b) { return b.v - a.v || b.t - a.t; });
            return list[0].f;
        }
        return null;
    }

    // ---- KAS DISKĀ ----
    var F = (D.settings && D.settings.folders) || {}, MATERIALS = F.materials || "MATERIALI", SHARED = F.shared || "MATERIALI/_kopejie", MAXN = 50000;
    // Dokumenti, tabulas un projektu faili: nav AE materiāls (importējot .aep vai .prproj, AE ievilktu svešas kompozīcijas)
    var SKIP_EXT = { txt: 1, rtf: 1, doc: 1, docx: 1, pages: 1, xls: 1, xlsx: 1, csv: 1, tsv: 1, numbers: 1, json: 1, xml: 1, srt: 1, url: 1, webloc: 1, zip: 1, rar: 1,
        aep: 1, aet: 1, aepx: 1, jsx: 1, jsxbin: 1, ffx: 1, prproj: 1, drp: 1, mogrt: 1, blend: 1, skp: 1, key: 1, pptx: 1, db: 1, ini: 1 };
    var SEQ_EXT = { png: 1, tif: 1, tiff: 1, jpg: 1, jpeg: 1, exr: 1, tga: 1, dpx: 1 }, SEQ_MIN = 25;
    // Telefona un kameru nosaukumi: secīgi numuri, bet atsevišķas bildes
    var CAMERA = /^((IMG|_MG|_?DSC|DSCN|DSCF|PXL|MVI|GOPR|GX|GH|DJI|SAM|WP|Photo|Foto)[ _\-]*E?\d|P\d{6,8}\.|Screen ?shot )/i;
    var capped = false;
    function walk(dirAbs, rel, sub, skipTop, ignored, out, depth) {
        var d = new Folder(dirAbs); if (!d.exists || depth > 6) return;
        var list = d.getFiles();
        for (var i = 0; i < list.length; i++) {
            if (out.length >= MAXN) { capped = true; return; }
            var n = nameOf(list[i]);
            if (n.charAt(0) === "." || n === "Icon\r") continue;
            if (list[i] instanceof Folder) {
                if (sub === "" && skipTop[keyOf(n)]) continue;
                walk(list[i].fsName, rel + "/" + n, sub ? sub + "/" + n : n, skipTop, ignored, out, depth + 1);
            } else if (list[i] instanceof File) {
                var r = rel + "/" + n; if (ignored[keyOf(r)]) continue;
                out.push({ file: list[i], name: n, rel: r, sub: sub, ext: extOf(n), key: keyOf(list[i].fsName), audio: !!AUDIO_EXT[extOf(n)] && /^audio(\/|$)/i.test(sub) });
            }
        }
    }
    // Garas kadru rindas bez pārtraukumiem → viens elements; rindu ar caurumiem tikai parāda sarakstā
    var broken = [];
    function seqParts(name) { var m = name.match(/^(.*?)(\d{3,})\.([^.]+)$/); return m && SEQ_EXT[m[3].toLowerCase()] ? { pre: m[1], nr: m[2], ext: m[3].toLowerCase() } : null; }
    function dirKey(key) { return key.replace(/[\/\\][^\/\\]*$/, ""); }
    function groupSequences(files) {
        var G = {}, out = [], i, k;
        for (i = 0; i < files.length; i++) {
            var s = CAMERA.test(files[i].name) ? null : seqParts(files[i].name);
            if (!s) { out.push(files[i]); continue; }
            k = dirKey(files[i].key) + "|" + keyOf(s.pre) + "|" + s.nr.length + "|" + s.ext;
            files[i].nr = parseInt(s.nr, 10);
            (G[k] = G[k] || []).push(files[i]);
        }
        for (k in G) if (G.hasOwnProperty(k)) {
            var g = G[k]; g.sort(function (a, b) { return a.nr - b.nr; });
            var span = g[g.length - 1].nr - g[0].nr + 1;
            if (g.length >= SEQ_MIN && span === g.length) { g[0].frames = g; out.push(g[0]); }
            else if (g.length >= SEQ_MIN && span < g.length * 1.5) broken.push(g[0].rel + " … (" + g.length + " no " + span + " kadriem)");     // simtiem atsevišķu bilžu neimportē
            else for (i = 0; i < g.length; i++) out.push(g[i]);
        }
        return out;
    }

    // ---- KAS JAU IR AE ---- pēc faila ceļa, neatkarīgi no AE mapes, nosaukuma un importa veida
    var HAVE = {}, SEQS = {}, NAMES = {};
    (function () {
        for (var i = 1; i <= proj.numItems; i++) {
            var it = proj.item(i), ms = null, f = null;
            if (!(it instanceof FootageItem)) continue;
            try { ms = it.mainSource; f = ms.file; } catch (e) {}
            if (!f) continue;
            var k = keyOf(f.fsName), n = nameOf(f);
            if (!HAVE[k]) HAVE[k] = { item: it };
            var s = ms.isStill === false ? seqParts(n) : null;
            if (s) SEQS[dirKey(k) + "|" + keyOf(s.pre) + "|" + s.ext] = it;
            (NAMES[keyOf(n)] = NAMES[keyOf(n)] || []).push({ item: it, file: f });
        }
    })();
    function inAe(f) {
        if (HAVE[f.key]) return HAVE[f.key].item;
        var s = seqParts(f.name), q = s && SEQS[dirKey(f.key) + "|" + keyOf(s.pre) + "|" + s.ext];
        if (q) return q;
        if (f.frames) for (var i = 0; i < f.frames.length; i++) if (HAVE[f.frames[i].key]) return HAVE[f.frames[i].key].item;
        return null;
    }
    // Tāds pats nosaukums un izmērs, bet cits ceļš (piem. ievilkts no Downloads); ja tur faila vairs nav — pietiek ar nosaukumu
    function elsewhere(f) {
        var l = NAMES[keyOf(f.name)] || [];
        for (var i = 0; i < l.length; i++) if (!l[i].file.exists || l[i].file.length === f.file.length) return l[i];
        return null;
    }

    // Vai AE šo failu vispār prot atvērt? Ko neprot, neskaita pie jaunajiem (citādi to piedāvātu katru reizi)
    function canOpen(f) {
        try { var io = new ImportOptions(f.file); return io.canImportAs(ImportAsType.FOOTAGE) || io.canImportAs(ImportAsType.COMP_CROPPED_LAYERS); } catch (e) { return false; }
    }

    // ---- PLĀNS ----
    var other = [], bad = [], rows = [], present = 0;
    function plan(title, rel, skipTop, ignoredList, cueN) {
        var ign = {}, files = [], R = { title: title, n: cueN, neu: [], files: files }, i;
        for (i = 0; i < (ignoredList || []).length; i++) ign[keyOf(ignoredList[i])] = true;
        walk(root.fsName + "/" + rel, rel, "", skipTop, ign, files, 0);
        var list = groupSequences(files);
        for (i = 0; i < list.length; i++) {
            var f = list[i];
            if (SKIP_EXT[f.ext] || !f.ext) continue;
            f.item = inAe(f);
            if (f.item) { present++; continue; }
            var e = elsewhere(f);
            if (e) { if (e.file.exists) f.item = e.item; else f.gone = true; other.push(f.rel + (e.file.exists ? "  (AE ir no " + decodeURI(e.file.parent.fsName) + ")" : "  (AE ir, bet tas fails vairs nav atrodams — pārlinko)")); continue; }
            if (!canOpen(f)) { bad.push(f.rel); continue; }
            R.neu.push(f);
        }
        return R;
    }
    var SKIPTOP = { references: true, teksts: true }, IGN = (D.settings && D.settings.ignoredFiles) || [], i, j;

    function layerSrc(l) { try { return l.source || null; } catch (e) { return null; } }
    function buildOf(base) {
        if (EKR.length) return screenComp(base, "build", EKR[0]);
        for (var i = 1; i <= proj.numItems; i++) { var it = proj.item(i); if (it instanceof CompItem && norm(it.name).replace(/^\d{3}_/, "") === norm(base + "_build")) return it; }
        return null;
    }
    // Pirmais audio slānis kompozīcijā (arī iekš precomp); null — skaņas nav
    function audioIn(c, depth) {
        for (var i = 1; i <= c.numLayers; i++) {
            var s = layerSrc(c.layer(i)); if (!s) continue;
            if (s instanceof FootageItem && s.hasAudio && !s.hasVideo) return s;
            if (s instanceof CompItem && depth < 5) { var r = audioIn(s, depth + 1); if (r) return r; }
        }
        return null;
    }
    var notes = [];
    function stageOf(base) { for (var i = 1; i <= proj.numItems; i++) { var it = proj.item(i); if (it instanceof CompItem && norm(it.name).replace(/^\d{3}_/, "") === norm(base + "_stage")) return it; } return null; }
    function directAudio(c) { for (var i = 1; i <= c.numLayers; i++) { var s = layerSrc(c.layer(i)); if (s instanceof FootageItem && s.hasAudio && !s.hasVideo) return s; } return null; }
    for (i = 0; i < NUMURI.length; i++) {
        var N = NUMURI[i], C0 = N.cue, rel0 = C0.folder || MATERIALS + "/" + C0.title;
        var P = plan(N.isais, rel0, SKIPTOP, (C0.ignoredFiles || []).concat(IGN), N);
        var act = activeAudio(C0, P.files), bc = buildOf(N.isais);
        if (act && bc) {
            var had = audioIn(bc, 0), hf = null;
            var st0 = stageOf(N.isais), inStage = !had && st0 ? directAudio(st0) : null;
            if (inStage) notes.push(bc.name + ": audio neielikts, jo tas jau ir tieši " + st0.name + " kompozīcijā (citādi stage skanētu dubultā).");
            else if (!had) P.audio = { f: act, comp: bc };
            else { try { hf = had.mainSource.file; } catch (eH) {} if (hf && keyOf(hf.fsName) !== act.key && keyOf(nameOf(hf)) !== keyOf(act.name)) notes.push(bc.name + ": iekšā ir " + nameOf(hf) + ", bet aktīvais audio ir " + act.name + ". Ja vajag, nomaini pats."); }
        } else if (act && !bc) notes.push(N.isais + ": nav _build kompozīcijas, audio tajā neielikts (vispirms \"Šova projekts\").");
        if (P.audio && act.gone) { P.audio = null; notes.push(bc.name + ": audio " + act.name + " neielikts, jo AE projektā tas ir pazaudēts fails. Pārlinko to un palaid vēlreiz."); }
        if (P.neu.length || P.audio) rows.push(P);
    }
    if (capped) notes.push("Kādā mapē ir vairāk par " + MAXN + " failiem, pārējie nav apskatīti.");
    var K = plan("Kopējie materiāli", SHARED, SKIPTOP, IGN, null);
    if (K.neu.length) rows.push(K);

    function listText(title, l, max) { return l.length ? "\n\n" + title + " (" + l.length + "):\n" + l.slice(0, max).join("\n") + (l.length > max ? "\n… un vēl " + (l.length - max) : "") : ""; }
    var tail = listText("AE neatver", bad, 8) + listText("Nav importēts, jo tāds pats fails AE jau ir no citas vietas", other, 6) + listText("Kadru rindā trūkst kadru, nav importēts", broken, 4) + listText("Audio", notes, 6);
    if (!rows.length) { alert("Materiāli → AE: nekā jauna nav. AE jau ir " + present + " faili." + tail); return; }

    // ---- LOGS ----
    function word(n, a, b) { return n + " " + (n % 10 === 1 && n % 100 !== 11 ? a : b); }
    var w = new Window("dialog", "Cuerator — materiāli → AE"), cols, col = null, cb = [], r;
    w.orientation = "column"; w.alignChildren = ["left", "top"];
    w.add("statictext", undefined, "Importē jaunos failus no mapes " + MATERIALS + ". Kas AE jau ir, to neaiztiek un nedublē.");
    cols = w.add("group"); cols.orientation = "row"; cols.alignChildren = ["left", "top"];
    for (r = 0; r < rows.length; r++) {
        if (r % 16 === 0) { col = cols.add("group"); col.orientation = "column"; col.alignChildren = ["left", "top"]; }
        var t = rows[r].neu.length ? word(rows[r].neu.length, "jauns fails", "jauni faili") : "";
        if (rows[r].audio) t += (t ? " · " : "") + "audio → " + rows[r].audio.comp.name;
        cb[r] = col.add("checkbox", undefined, rows[r].title + " — " + t); cb[r].value = true;
    }
    if (proj.dirty) w.add("statictext", undefined, "Projektā ir nesaglabātas izmaiņas: rezerves kopija būs no pēdējās saglabāšanas.");
    var bg = w.add("group");
    bg.add("button", undefined, "Importēt", { name: "ok" });
    bg.add("button", undefined, "Atcelt", { name: "cancel" });
    if (w.show() !== 1) return;
    var todo = [];
    for (r = 0; r < rows.length; r++) if (cb[r].value) todo.push(rows[r]);
    if (!todo.length) { alert("Nekas nav atzīmēts — nekas nav mainīts."); return; }

    var dt = new Date(), p2 = function (x) { return (x < 10 ? "0" : "") + x; };
    var stamp = dt.getFullYear() + "-" + p2(dt.getMonth() + 1) + "-" + p2(dt.getDate()) + "_" + p2(dt.getHours()) + p2(dt.getMinutes()) + p2(dt.getSeconds());
    var bd = new Folder(proj.file.parent.fsName + "/_backup"); if (!bd.exists) bd.create();
    var bf = decodeURI(proj.file.name).replace(/\.aep$/i, "") + "_" + stamp + ".aep";
    if (!proj.file.exists || !proj.file.copy(bd.fsName + "/" + bf)) { alert("Materiāli → AE: neizdevās izveidot .aep rezerves kopiju mapē _backup. Nekas nav mainīts."); return; }

    // ---- IMPORTS ----
    // AE mape bez lielo burtu atšķirības (2. skripts veido _KOPEJIE, diskā _kopejie)
    function folderCI(name, parent) {
        for (var i = 1; i <= proj.numItems; i++) { var it = proj.item(i); if (it instanceof FolderItem && it.parentFolder && it.parentFolder.id === parent.id && keyOf(it.name) === keyOf(name)) return it; }
        var f = proj.items.addFolder(nfc(name)); f.parentFolder = parent; return f;
    }
    function targetFolder(R, sub) {
        var f = folderCI(R.n ? R.n.isais : "_KOPEJIE", folderCI("_MATERIALI", proj.rootFolder)), parts = sub ? sub.split("/") : [];
        for (var i = 0; i < parts.length; i++) f = folderCI(parts[i], f);
        return f;
    }
    // PSD / AI kompozīcija nedrīkst izskatīties pēc numura vai mapping kompozīcijas (piem. Saule_stage.psd)
    function safeCompName(c, ext) { if (/^MAPPING_/i.test(c.name) || splitName(c.name, NUMURI, EKR)) c.name = ext.toUpperCase() + " " + c.name; }
    function importOne(f, into, fps, dur) {
        var io = new ImportOptions(f.file), before = {}, i, it, res;
        if (f.ext === "psd" || f.ext === "ai") {
            if (io.canImportAs(ImportAsType.COMP_CROPPED_LAYERS)) {
                for (i = 1; i <= proj.numItems; i++) before[proj.item(i).id] = true;
                try {
                    io.importAs = ImportAsType.COMP_CROPPED_LAYERS;      // "Composition - Retain Layer Sizes"
                    res = proj.importFile(io);
                    for (i = 1; i <= proj.numItems; i++) { it = proj.item(i); if (!before[it.id] && it.id !== res.id && it.parentFolder && (it.parentFolder.id === proj.rootFolder.id || before[it.parentFolder.id])) it.parentFolder = into; }
                    res.parentFolder = into;
                    if (res instanceof CompItem) {
                        var old = res.duration, half = res.frameDuration * 0.5;
                        if (fps) res.frameRate = fps;
                        if (dur) {      // jaunas kompozīcijas garumu AE ņem no saviem iestatījumiem (līdz šim — jebkāds)
                            res.duration = dur; res.workAreaStart = 0; res.workAreaDuration = dur;
                            for (i = 1; i <= res.numLayers; i++) { var l = res.layer(i); if (l.outPoint >= old - half) { try { l.outPoint = dur; } catch (eO) {} } }
                        }
                        safeCompName(res, f.ext);
                        stats.comps++;
                    }
                    return res;
                } catch (eP) { io = new ImportOptions(f.file); }      // piem. bez slāņiem — ieliek kā parastu bildi
            }
        }
        if (!io.canImportAs(ImportAsType.FOOTAGE)) throw new Error("AE šo formātu neatver");
        io.importAs = ImportAsType.FOOTAGE;
        io.sequence = !!f.frames;
        res = proj.importFile(io);
        if (f.frames) { if (fps) { try { res.mainSource.conformFrameRate = fps; } catch (eF) {} } stats.seqs++; }
        res.parentFolder = into;
        return res;
    }
    // Ja viens numura video stage kompozīcijā vienlaikus ir divos slāņos (piem. atspulgs), skaņa paliek tikai pirmajam.
    // Tikai numura _stage: -8 paša kompozīcijas neaiztiek.
    function muteDoubles(c, build) {
        var heard = [];
        for (var q = 1; q <= c.numLayers; q++) {
            var l = c.layer(q), s = layerSrc(l), both = false, k;
            if (!s || s.id !== build.id || !l.audioEnabled) continue;
            for (k = 0; k < heard.length; k++) if (heard[k].from < l.outPoint && heard[k].to > l.inPoint) both = true;
            if (!both) { heard.push({ from: l.inPoint, to: l.outPoint }); continue; }
            var lk = l.locked; if (lk) l.locked = false;
            try { l.audioEnabled = false; } catch (e) {}
            if (lk) l.locked = true;
        }
    }

    var stats = { files: 0, comps: 0, seqs: 0, audio: 0 }, anyB = null;
    for (i = 0; i < NUMURI.length && !anyB; i++) anyB = buildOf(NUMURI[i].isais);
    app.beginUndoGroup("Cuerator materiāli → AE");
    try { app.beginSuppressDialogs(); } catch (eS) {}      // viens bojāts fails nedrīkst apturēt visu ar AE kļūdas logu
    try {
        for (r = 0; r < todo.length; r++) {
            var T = todo[r], B = T.n ? buildOf(T.n.isais) : null, fps = B ? B.frameRate : (anyB ? anyB.frameRate : ((D.tech && D.tech.fps) || 0)), dur = B ? B.duration : (T.n ? T.n.dur : 0);
            for (j = 0; j < T.neu.length; j++) {
                try { T.neu[j].item = importOne(T.neu[j], targetFolder(T, T.neu[j].sub), fps, dur); stats.files++; }
                catch (e1) { bad.push(T.neu[j].rel); }
            }
            if (T.audio) {
                var A = T.audio.f.item;
                if (!A || !A.hasAudio) { notes.push(T.audio.comp.name + ": audio " + T.audio.f.name + " neizdevās ielikt."); continue; }
                var L = T.audio.comp.layers.add(A);
                L.startTime = 0; L.moveToEnd(); L.locked = true;
                stats.audio++;
                var st1 = stageOf(T.n.isais); if (st1) muteDoubles(st1, T.audio.comp);
                if (A.duration && Math.abs(A.duration - T.audio.comp.duration) > 1.5 * T.audio.comp.frameDuration)
                    notes.push(T.audio.comp.name + ": audio " + Math.round(A.duration * 10) / 10 + " s, kompozīcija " + Math.round(T.audio.comp.duration * 10) / 10 + " s.");
            }
        }
    } catch (e6) { notes.push("Pārtraukts: " + e6.message + " (rinda " + e6.line + "). Edit > Undo atceļ visu."); }
    try { app.endSuppressDialogs(false); } catch (eS2) {}
    app.endUndoGroup();
    alert("Materiāli → AE: importēti " + word(stats.files, "fails", "faili")
        + (stats.comps ? "\nPSD un AI kā kompozīcijas ar slāņiem: " + stats.comps : "") + (stats.seqs ? "\nKadru sekvences: " + stats.seqs : "")
        + (stats.audio ? "\nAudio ielikts build kompozīcijās: " + stats.audio : "") + "\nAE jau bija: " + present + "\nRezerves kopija: _backup/" + bf
        + listText("AE neatver", bad, 8) + listText("Nav importēts, jo tāds pats fails AE jau ir no citas vietas", other, 6) + listText("Kadru rindā trūkst kadru, nav importēts", broken, 4) + listText("Audio", notes, 6) + "\n\nSaglabā projektu (⌘S).");
})();

// Cuerator 4 — komentāri → After Effects marķieri (2026-12-28, v7: vairāki ekrāni; v6: reference/skiču komentārus neliek; v4: izdarītos noņem bez jautāšanas)
// Kad: kad gribi redzēt Cuerator komentārus AE. Palaiž atvērtajā SHOW projektā (tajā, kur ir <īsais>_build kompozīcijas).
// Ko dara (sinhronizācija):
//   1) nolasa PROJEKTI/Cuerator/komentari/*.jsonl (tikai no ŠĪ projekta mapes) un project.json (numuru īsie nosaukumi);
//   2) katram komentāram, kas vēl JĀIZDARA (○ atvērts), pievieno marķieri <īsais>_build kompozīcijā: laiks = taimkods,
//      garums = diapazons, teksts = komentārs + autors + kur rakstīts; -8 — sarkans, pasūtītājs — ciāns;
//   3) uzreiz (bez jautāšanas, -8 lēmums 2026-12-03) noņem TIKAI SAVUS marķierus (ar "Cuerator k_…" komentārā), kuru
//      komentārs Cuerator ir izdarīts (✓) vai dzēsts; beigās — "Noņemti: N". Tavus marķierus (bez "Cuerator k_") nekad
//      neaiztiek. Ja marķierī ar roku izdzēs rindu "Cuerator k_…", tas kļūst par tavu marķieri.
// Vairāki ekrāni: komentārs nonāk tā ekrāna kompozīcijā, pie kura video tas rakstīts; stage un klienta komentāri — pirmajā ekrānā.
// Viss vienā AE Undo solī (Edit > Undo atjauno). Atkārtoti palaižot, esošos marķierus otrreiz neliek.
// Izņēmums no "AE darbības tikai pievienojošas" — tikai rīka paša marķieriem (autora lēmums 2026-12-01).
// v4: kļūdas gadījumā — paziņojums ar skripta nosaukumu, rindu un ko darīt (nevis AE vispārīgais "line 1" logs).
(function () {
    var SKRIPTS = "Cuerator 4 (komentāri → AE marķieri) v7";
    var undoOpen = false;
    try {
    // ---- IESTATĪJUMI ----
    var KRASA = 1;          // tavu komentāru marķieri: AE etiķetes numurs (1 = Red)
    var KRASA_KLIENTS = 14; // pasūtītāja komentāru marķieri: 14 = Cyan (pārbaudīts -8 AE 2026/2027 etiķešu sarakstā)
    var LOMA = "build";     // kompozīcija: <īsais>_build (stage kompozīcijās neko neliek)
    var ATZIME = "Cuerator ";  // marķiera komentāra beigās: "Cuerator k_…" — pēc tā skripts pazīst savus marķierus

    // Cuerator poga "Komentāri → AE" pie numura iestata $.global.CUERATOR_CUE = <numura id> → tikai šis numurs.
    // Palaižot ar roku (File → Scripts / panelis) — visi numuri.
    var ONLY = (typeof $.global.CUERATOR_CUE === "string" && $.global.CUERATOR_CUE) ? $.global.CUERATOR_CUE : null;
    $.global.CUERATOR_CUE = undefined;

    var proj = app.project;
    if (!proj) { alert("Nav atvērta projekta."); return; }
    function findRoot(f) {
        for (var i = 0; f && i < 6; i++, f = f.parent)
            if (new Folder(f.fsName + "/RENDER").exists || new Folder(f.fsName + "/MATERIALI").exists) return f;
        return null;
    }
    var root = proj.file ? findRoot(proj.file.parent) : null;
    if (!root) { var pick = Folder.selectDialog("Izvēlies projekta mapi (tajā, kur ir RENDER)"); if (!pick) return; root = findRoot(pick); }
    if (!root) { alert("Neatradu projekta mapi (ar RENDER)."); return; }

    function readText(f) { f.encoding = "UTF-8"; if (!f.open("r")) return null; var t = f.read(); f.close(); return t; }
    function parseJson(t) { if (typeof JSON !== "undefined" && JSON.parse) return JSON.parse(t); return eval("(" + t + ")"); }

    // ---- numuri: id → īsais nosaukums ----
    var pf = new File(root.fsName + "/PROJEKTI/Cuerator/project.json");
    if (!pf.exists) { alert("Nav PROJEKTI/Cuerator/project.json — vai šis ir Cuerator projekts?"); return; }
    var D;
    try { D = parseJson(readText(pf)); } catch (eP) { alert("Nevar nolasīt project.json:\n" + eP.message); return; }
    var SHORT = {}, TITLE = {};
    for (var id in D.cues) if (D.cues.hasOwnProperty(id)) { SHORT[id] = D.cues[id].shortName; TITLE[id] = D.cues[id].title; }
    var fpsProj = (D.tech && D.tech.fps) || 25;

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
    var EKR = readScreens(D), CUES = [];
    for (var ci in SHORT) if (SHORT.hasOwnProperty(ci) && SHORT[ci]) CUES.push({ id: ci, isais: SHORT[ci] });
    // Ekrāns, pie kura video komentārs rakstīts (pēc faila nosaukuma); nav zināms → pirmais
    function screenOf(c) {
        if (EKR.length < 2 || c.role === "stage") return EKR[0];
        var P = splitName(String(c.file || "").split("/").pop().replace(/\.[^.]+$/, "").replace(/_v\d+$/i, ""), CUES, EKR);
        if (P && P.screen) for (var i = 0; i < EKR.length; i++) if (EKR[i].id === P.screen.id) return EKR[i];
        return EKR[0];
    }
    function keyOf(c) { return EKR.length > 1 ? c.cue + "|" + screenOf(c).id : c.cue; }

    // ---- komentāri: notikumi → stāvoklis (tā pati loģika kā Cuerator) ----
    var dir = new Folder(root.fsName + "/PROJEKTI/Cuerator/komentari");
    var files = dir.exists ? dir.getFiles("*.jsonl") : [];
    var ev = [];
    for (var fi = 0; fi < files.length; fi++) {
        var t = readText(files[fi]); if (!t) continue;
        var lines = t.split("\n");
        for (var li = 0; li < lines.length; li++) {
            if (!lines[li].replace(/\s+/g, "")) continue;
            try { var o = parseJson(lines[li]); if (o && typeof o === "object") ev.push(o); } catch (eL) {}
        }
    }
    ev.sort(function (a, b) { return String(a.at) < String(b.at) ? -1 : String(a.at) > String(b.at) ? 1 : 0; });
    var C = {};
    // v6 (0.9.6): komentāri pie referencēm/skicēm (role "ref") nav par _build video — tos marķieros neliek
    // (citādi tie nonāktu kompozīcijas sākumā: bildei taimkoda nav)
    for (var e = 0; e < ev.length; e++) if (ev[e].type === "comment" && ev[e].id && !C[ev[e].id] && ev[e].role !== "ref") { C[ev[e].id] = ev[e]; C[ev[e].id].state = "open"; }
    for (var e2 = 0; e2 < ev.length; e2++) {
        var x = ev[e2];
        if (x.type === "state" && C[x.comment]) C[x.comment].state = x.state;
        if (x.type === "edit" && C[x.comment] && typeof x.text === "string") C[x.comment].text = x.text;
    }

    // ---- kompozīcijas ----
    function findComp(base) {
        var re = new RegExp("^(\\d{3}_)?" + base.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "_" + LOMA + "$", "i");
        for (var i = 1; i <= proj.numItems; i++) { var it = proj.item(i); if (it instanceof CompItem && re.test(it.name)) return it; }
        return null;
    }
    function idOf(mv) {
        var m = String(mv.comment || "").match(/Cuerator (k_[A-Za-z0-9]+)/);
        return m ? m[1] : null;
    }
    function tc(sec, fps) {
        var f = Math.round(sec * fps), r = Math.round(fps);
        function p2(n) { return (n < 10 ? "0" : "") + n; }
        return p2(Math.floor(f / (r * 3600))) + ":" + p2(Math.floor(f / (r * 60)) % 60) + ":" + p2(Math.floor(f / r) % 60) + ":" + p2(f % r);
    }

    // Kas jāpievieno un kas jānoņem
    var add = [], remove = [], missingComp = {}, already = 0;
    var comps = {}, label = {};
    for (var cid in C) if (C.hasOwnProperty(cid)) {
        var c = C[cid];
        if (!SHORT[c.cue] || (ONLY && c.cue !== ONLY)) continue;
        var ck = keyOf(c), sc = EKR.length ? screenOf(c) : null;
        if (!comps[ck]) { comps[ck] = (sc ? screenComp(SHORT[c.cue], LOMA, sc) : findComp(SHORT[c.cue])) || "nav"; label[ck] = SHORT[c.cue] + (EKR.length > 1 ? "_" + (sc.compact ? LOMA + "_" : "") + sc.file : "_" + LOMA); }
    }
    // esošie rīka marķieri katrā kompozīcijā
    var existing = {};   // compName → { id: [indekss…] }
    for (var cue in comps) if (comps.hasOwnProperty(cue)) {
        var comp = comps[cue];
        if (comp === "nav") { missingComp[label[cue]] = true; continue; }
        var mp = comp.markerProperty, map = {};
        for (var k = 1; k <= mp.numKeys; k++) { var mid = idOf(mp.keyValue(k)); if (mid) (map[mid] = map[mid] || []).push(k); }
        existing[comp.id] = map;
    }
    for (var cid2 in C) if (C.hasOwnProperty(cid2)) {
        var cc = C[cid2], cmp = comps[keyOf(cc)];
        if (ONLY && cc.cue !== ONLY) continue;
        if (!cmp || cmp === "nav") continue;
        var have = existing[cmp.id][cid2];
        var todo = cc.state === "open";
        if (todo && !have) add.push({ c: cc, comp: cmp });
        else if (todo && have) already++;
        else if (!todo && have) remove.push({ c: cc, comp: cmp, idx: have });
    }

    app.beginUndoGroup("Cuerator komentāri → marķieri");
    undoOpen = true;
    var added = 0, removed = 0, errs = [];
    // Noņem uzreiz (v4: bez jautāšanas). Indeksi nolasīti pirms pievienošanas; katrā kompozīcijā no beigām — lai nenobīdās.
    // v4: vienkārša forma (v3 rinda "(byComp[key] = byComp[key] || …).idx = byComp[key].idx…" ExtendScript varēja
    // aprēķināt labo pusi pirmo → "undefined is not an object"; pieņemts, nav pārbaudīts AE).
    var byComp = {};
    for (var r2 = 0; r2 < remove.length; r2++) {
        var key = String(remove[r2].comp.id);
        if (!byComp[key]) byComp[key] = { comp: remove[r2].comp, idx: [] };
        for (var r3 = 0; r3 < remove[r2].idx.length; r3++) byComp[key].idx.push(remove[r2].idx[r3]);
    }
    for (var kk in byComp) if (byComp.hasOwnProperty(kk)) {
        var ix = byComp[kk].idx;
        ix.sort(function (p, q) { return q - p; });
        for (var z = 0; z < ix.length; z++) {
            try { byComp[kk].comp.markerProperty.removeKey(ix[z]); removed++; } catch (eR) { errs.push(byComp[kk].comp.name + ": " + eR.message); }
        }
    }
    var addedClient = 0;
    for (var a = 0; a < add.length; a++) {
        var it2 = add[a], fps = it2.c.fps || fpsProj, tIn = it2.c.tcIn / fps;
        try {
            var who = (D.authors && D.authors[it2.c.author]) || it2.c.author; // 0.9.5: vārds no project.json "authors"
            var mv = new MarkerValue(it2.c.text + "\n— " + who + " · " + (it2.c.role || "") + " v" + ((it2.c.version || 1) < 10 ? "0" : "") + (it2.c.version || 1) + "\n" + ATZIME + it2.c.id);
            if (it2.c.tcOut != null && it2.c.tcOut > it2.c.tcIn) mv.duration = (it2.c.tcOut - it2.c.tcIn) / fps;
            var isClient = it2.c.authorRole === "client" || /^(klients?|client)/i.test(String(it2.c.author || ""));
            try { mv.label = isClient ? KRASA_KLIENTS : KRASA; } catch (eLab) {}
            if (isClient) addedClient++;
            try { var prm = {}; prm.cuerator = it2.c.id; mv.setParameters(prm); } catch (ePrm) {}
            it2.comp.markerProperty.setValueAtTime(tIn, mv);
            added++;
        } catch (eA) { errs.push(it2.comp.name + " " + tc(tIn, fps) + ": " + eA.message); }
    }
    app.endUndoGroup();
    undoOpen = false;

    var msg = (ONLY ? "Numurs: " + (TITLE[ONLY] || SHORT[ONLY] || ONLY) + "\n" : "") + "Pievienoti: " + added + " (" + (added - addedClient) + " sarkani" + (addedClient ? ", " + addedClient + " pasūtītāja — ciāni" : "") + ", " + LOMA + " kompozīcijās)\nJau bija: " + already + "\nNoņemti: " + removed + (removed ? " (izdarīti ✓ / dzēsti; Edit > Undo atjauno)" : "");
    var miss = []; for (var mc in missingComp) if (missingComp.hasOwnProperty(mc)) miss.push(mc);
    if (miss.length) msg += "\n\nNav kompozīcijas (komentāri izlaisti): " + miss.join(", ");
    if (errs.length) msg += "\n\nKļūdas:\n" + errs.slice(0, 8).join("\n");
    msg += "\n\nSaglabā projektu (⌘S), lai marķieri paliek.";
    alert(msg);
    } catch (err) {
        if (undoOpen) { try { app.endUndoGroup(); } catch (eU) {} }
        alert(SKRIPTS + " — kļūda" + (err && err.line ? " rindā " + err.line : "") + ":\n" + (err && err.message ? err.message : String(err))
            + "\n\nKo darīt: nofotografē šo logu un atsūti (rindas numurs palīdz atrast kļūdu)."
            + "\nProjektā nekas nav bojāts. Ja daļa marķieru jau pievienoti vai noņemti — Edit > Undo atjauno."
            + "\nPārbaudi arī, vai atvērts SHOW projekts un vai nav atvērts cits AE skripts / panelis.");
    }
})();

// Cuerator 5 — atjaunot stage no mapping (2026-12-28, v1)
// Kad: esi mainījis MAPPING_stage (skatuves bilde, ekrānu vieta, maska, efekts…) vai pievienojis ekrānu, bet numuru _stage jau ir izveidotas.
// Ko dara: parāda numurus, kuru _stage atšķiras no MAPPING_stage; iezīmētajiem uztaisa jaunu _stage — MAPPING_stage kopiju ar numura build
//          kompozīcijām. Ar roku mainītās pēc noklusējuma nav iezīmētas.
// Neko nedzēš: vecā kompozīcija paliek mapē _vecas_stage. Pirms tam — .aep kopija mapē PROJEKTI/AE/_backup. Viss vienā AE Undo solī.
// MAPPING_stage labo SHOW projektā (mapē _MAPPING): _MAPPING.aep pēc importa ir atsevišķa kopija.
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
                NUMURI.push({ id: sl.order[oi], isais: isais, dur: C.duration > 0 ? C.duration : 0 });
            }
            avots = "Cuerator projekta fails (" + NUMURI.length + " numuri)";
        } catch (eP) { alert("Nevar nolasīt PROJEKTI/Cuerator/project.json:\n" + eP.message); return; }
    }
    if (!NUMURI.length) { alert("Cuerator project.json nav numuru."); return; }
    if (!proj.file) { alert("Atver šī projekta SHOW .aep (PROJEKTI/AE) un mēģini vēlreiz."); return; }
    function findItem(name, type, parent) {
        for (var i = 1; i <= proj.numItems; i++) { var it = proj.item(i);
            if (it.name === name && it instanceof type && (!parent || it.parentFolder === parent)) return it; }
        return null;
    }
    function folder(name, parent) {
        var f = findItem(name, FolderItem, parent || proj.rootFolder); if (f) return f;
        f = proj.items.addFolder(name); if (parent) f.parentFolder = parent; return f;
    }

    // ---- STAGE NO MAPPING (0.9.8) — šis bloks 2. un 5. skriptā ir vienāds (pārbauda test/screens.test.js) ----
    // <īsais>_stage = MAPPING_stage dublikāts: visi slāņi, secība, transform, maskas, efekti un keyframes paliek;
    // nomainīts tikai avots tiem slāņiem, kuros ir MAPPING_<ekrāns> → šī numura build kompozīcija (kā Alt + vilkšana).
    function compFor(base, role) {
        var re = new RegExp("^(\\d{3}_)?" + base.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "_" + role + "$", "i");
        for (var i = 1; i <= proj.numItems; i++) { var it = proj.item(i); if (it instanceof CompItem && re.test(it.name)) return it; }
        return null;
    }
    function itemNamed(name) {
        for (var i = 1; i <= proj.numItems; i++) { var it = proj.item(i); if (it instanceof CompItem && it.name === name) return it; }
        return null;
    }
    function mapComp(role, S) {
        var c = null, i;
        for (i = 0; i < S.names.length && !c; i++) c = itemNamed("MAPPING_" + role + "_" + S.names[i]);
        if (!c && (role === "build" || !S.compact)) for (i = 0; i < S.names.length && !c; i++) c = itemNamed("MAPPING_" + S.names[i]);
        if (!c && S.first) c = itemNamed("MAPPING_" + role);
        return c;
    }
    // Ekrāni vienam numuram: kurš mapping ar kuru build jānomaina
    function stagePairs(base) {
        var out = [], i;
        if (EKR.length > 1) { for (i = 0; i < EKR.length; i++) out.push({ name: EKR[i].name, map: mapComp("build", EKR[i]), build: screenComp(base, "build", EKR[i]) }); }
        else out.push({ name: "build", map: itemNamed("MAPPING_build") || (EKR.length ? mapComp("build", EKR[0]) : null),
            build: compFor(base, "build") || (EKR.length ? screenComp(base, "build", EKR[0]) : null) });
        return out;
    }
    function layerSrc(l) { try { return l.source || null; } catch (e) { return null; } }
    function pairOf(src, pairs) {
        if (src) for (var i = 0; i < pairs.length; i++) if ((pairs[i].map && src.id === pairs[i].map.id) || (pairs[i].build && src.id === pairs[i].build.id)) return i;
        return -1;
    }
    // Kurā precomp (iekš MAPPING_stage) ir ielikts mapping? null — nekur
    function nestedIn(c, map, depth) {
        for (var i = 1; i <= c.numLayers; i++) {
            var s = layerSrc(c.layer(i));
            if (!(s instanceof CompItem)) continue;
            if (depth > 0 && s.id === map.id) return c.name;
            if (depth < 5 && /^MAPPING_/i.test(s.name) === false) { var r = nestedIn(s, map, depth + 1); if (r) return r; }
        }
        return null;
    }
    // Kompozīcijas "nospiedums": izkārtojums bez numura nosaukuma un garuma. Vienāds nospiedums = vienāds izkārtojums.
    function stagePrint(c, pairs) {
        var out = [c.width + "x" + c.height], end = c.duration - c.frameDuration * 0.5;
        function val(v) {
            if (v === null || v === undefined) return "";
            if (typeof v === "number") return String(Math.round(v * 1000) / 1000);
            if (v instanceof Array) { var a = []; for (var i = 0; i < v.length; i++) a.push(val(v[i])); return a.join(","); }
            if (v.vertices) return val(v.vertices) + ";" + val(v.inTangents) + ";" + val(v.outTangents) + ";" + v.closed;
            if (typeof v.text === "string") return v.text;
            return String(v);
        }
        // replaceSource expressions pārraksta uz jauno slāņa nosaukumu (MAPPING_MAIN → Saule_MAIN) — tas nav izkārtojuma maiņa
        function expr(e) {
            for (var i = 0; i < pairs.length; i++) {
                if (pairs[i].map) e = e.split(pairs[i].map.name).join("@E" + i);
                if (pairs[i].build) e = e.split(pairs[i].build.name).join("@E" + i);
            }
            return e;
        }
        function walk(g, always) {
            for (var i = 1; i <= g.numProperties; i++) {
                var q = g.property(i);
                try {
                    if (!always && !q.isModified) continue;
                    if (q.propertyType === PropertyType.PROPERTY) {
                        var s = q.matchName + "=";
                        if (q.numKeys) { for (var k = 1; k <= q.numKeys; k++) s += Math.round(q.keyTime(k) * 1000) + ":" + val(q.keyValue(k)) + "/"; }
                        else if (q.expressionEnabled) s += expr(q.expression);
                        else s += val(q.value);
                        out.push(s);
                    } else { out.push(q.matchName + (q.enabled === false ? " izsl." : "")); walk(q, false); }
                } catch (e) { out.push(q.matchName + "?"); }
            }
        }
        for (var j = 1; j <= c.numLayers; j++) {
            var l = c.layer(j), s = layerSrc(l), p = pairOf(s, pairs);
            var bits = [p >= 0 ? "E" + p : (s ? "S" + s.id : l.matchName), l.isNameSet ? l.name : "", l.enabled, l.guideLayer, l.blendingMode, l.threeDLayer, l.collapseTransformation,
                l.motionBlur, l.adjustmentLayer, l.trackMatteType, l.parent ? l.parent.index : 0, val(l.stretch), val(l.startTime), val(l.inPoint), l.outPoint >= end ? "END" : val(l.outPoint)];
            out.push(bits.join("|"));
            for (var i2 = 1; i2 <= l.numProperties; i2++) {
                var g2 = l.property(i2);
                if (g2.matchName === "ADBE Transform Group") walk(g2, true);
                else if (g2.isModified && g2.propertyType !== PropertyType.PROPERTY) { out.push(g2.matchName); walk(g2, false); }
            }
        }
        var t = out.join("\n"), h1 = 5381, h2 = 52711;
        for (var n = 0; n < t.length; n++) { var cc = t.charCodeAt(n); h1 = (h1 * 33 + cc) % 4294967296; h2 = (h2 * 31 + cc) % 4294967296; }
        return h1.toString(36) + h2.toString(36);
    }
    // Noklusētā vieta ekrānam, kura MAPPING_stage nav: ekrāni blakus, visi kadrā
    function slotScale(c, list) {
        var total = 0, maxH = 0;
        for (var i = 0; i < list.length; i++) { total += list[i].width; if (list[i].height > maxH) maxH = list[i].height; }
        return Math.min(c.width / total, c.height / maxH);
    }
    function addInSlot(c, list, idx) {
        var k = slotScale(c, list), x = 0, total = 0, i;
        for (i = 0; i < list.length; i++) total += list[i].width;
        x = (c.width - total * k) / 2;
        for (i = 0; i < idx; i++) x += list[i].width * k;
        var l = c.layers.add(list[idx]);
        l.property("Scale").setValue([k * 100, k * 100]);
        l.property("Position").setValue([x + list[idx].width * k / 2, c.height / 2]);
        return l;
    }
    // Uztaisa vienu stage kompozīciju. warn — masīvs brīdinājumiem.
    function makeStage(mStage, base, name, parent, dur, pairs, warn) {
        var c = mStage.duplicate(), half = c.frameDuration * 0.5, cut = mStage.duration - half, found = [], builds = [], i, j;
        c.name = name; c.parentFolder = parent;
        c.duration = dur; c.workAreaStart = 0; c.workAreaDuration = dur;      // citādi work area (un renderis) paliktu 10 s
        for (j = 1; j <= c.numLayers; j++) {
            var l = c.layer(j), lock = l.locked, src = layerSrc(l), reach = l.outPoint >= cut;
            if (lock) l.locked = false;
            for (i = 0; i < pairs.length; i++) {
                if (!pairs[i].map || !pairs[i].build || !src || src.id !== pairs[i].map.id) continue;
                l.replaceSource(pairs[i].build, true);
                if (!found[i] && (pairs[i].map.width !== pairs[i].build.width || pairs[i].map.height !== pairs[i].build.height))
                    warn.push(name + ": " + pairs[i].build.name + " ir " + pairs[i].build.width + "×" + pairs[i].build.height + ", bet " + pairs[i].map.name + " " + pairs[i].map.width + "×" + pairs[i].map.height + " — vieta var nesakrist");
                found[i] = true;
            }
            if (reach && l.outPoint < dur - half) {
                try { l.outPoint = dur; } catch (eO) {}
                if (l.outPoint < dur - half) warn.push(name + ": slānis \"" + l.name + "\" beidzas pēc " + Math.round(l.outPoint) + " s (numurs " + Math.round(dur) + " s)");
            }
            if (lock) l.locked = true;
        }
        for (i = 0; i < pairs.length; i++) if (pairs[i].build) builds.push(pairs[i].build);
        for (i = 0; i < pairs.length; i++) {
            if (found[i] || !pairs[i].build) continue;
            var inPre = pairs[i].map ? nestedIn(mStage, pairs[i].map, 0) : null;
            if (inPre) { warn.push(name + ": ekrāns " + pairs[i].name + " ir iekš \"" + inPre + "\", nevis tieši MAPPING_stage — tur tas nav nomainīts"); continue; }
            for (j = 0; j < builds.length; j++) if (builds[j].id === pairs[i].build.id) addInSlot(c, builds, j);
            warn.push(name + ": MAPPING_stage nav slāņa " + (pairs[i].map ? pairs[i].map.name : pairs[i].name) + " — ekrāns pielikts pa virsu noklusētā vietā");
        }
        c.comment = "Cuerator: " + base + " / stage #" + stagePrint(c, pairs);
        return c;
    }
    // ---- /STAGE NO MAPPING ----

    var mStage = itemNamed("MAPPING_stage");
    if (!mStage) { alert("Projektā nav MAPPING_stage."); return; }

    // Līdz 0.9.7 skripts ekrānus salika blakus noklusētā mērogā un apakšā ielika visu MAPPING_stage. Vai šī ir tāda, un neaiztikta?
    function oldScript(c, pairs) {
        var has = false, builds = [], i, n = 0;
        for (i = 0; i < pairs.length; i++) if (pairs[i].build) builds.push(pairs[i].build);
        if (!builds.length) return false;
        var k = slotScale(c, builds) * 100;
        for (i = 1; i <= c.numLayers; i++) {
            var l = c.layer(i), s = layerSrc(l);
            if (s && s.id === mStage.id) { has = true; continue; }
            if (pairOf(s, pairs) < 0) return false;
            var sc = l.property("ADBE Transform Group").property("ADBE Scale"), fx = l.property("ADBE Effect Parade"), mk = l.property("ADBE Mask Parade");
            if (sc.numKeys || Math.abs(sc.value[0] - k) > 0.05 || (fx && fx.numProperties) || (mk && mk.numProperties)) return false;
            n++;
        }
        return has && n === builds.length;
    }

    var rows = [], ok = 0, skip = [];
    for (var n = 0; n < NUMURI.length; n++) {
        var base = NUMURI[n].isais, pairs = stagePairs(base), have = 0, dur = 0;
        for (var pi = 0; pi < pairs.length; pi++) if (pairs[pi].build) { have++; if (pairs[pi].build.duration > dur) dur = pairs[pi].build.duration; }
        if (have < pairs.length) { if (have) skip.push(base); continue; }
        var old = compFor(base, "stage"), R = { base: base, pairs: pairs, dur: dur, old: old, on: true, text: "" };
        if (!old) R.text = "nav _stage — izveidos";
        else {
            var now = stagePrint(old, pairs), saved = String(old.comment || "").match(/ #([0-9a-z]+)$/);
            if (now === stagePrint(mStage, pairs)) { ok++; continue; }
            if (saved && saved[1] === now) R.text = "mapping ir mainījies";
            else if (!saved && oldScript(old, pairs)) R.text = "veidota ar veco skriptu";
            else { R.text = "mainīta ar roku"; R.on = false; }
        }
        rows.push(R);
    }
    var tail = (ok ? "\nJau sakrīt ar MAPPING_stage: " + ok + "." : "") + (skip.length ? "\nIzlaisti (nav visu ekrānu build — palaid 2. skriptu): " + skip.join(", ") + "." : "");
    // Ekrāns, kura MAPPING_stage vēl nav: numuru stage to nedabūs savā vietā
    var P0 = NUMURI.length ? stagePairs(NUMURI[0].isais) : [], lack = [];
    for (var a = 0; a < P0.length; a++) if (P0[a].map) {
        var isIn = false;
        for (var b = 1; b <= mStage.numLayers; b++) { var bs = layerSrc(mStage.layer(b)); if (bs && bs.id === P0[a].map.id) isIn = true; }
        if (!isIn && !nestedIn(mStage, P0[a].map, 0)) lack.push(P0[a].map.name);
    }
    if (lack.length) tail += "\n\n⚠ MAPPING_stage nav ekrāna: " + lack.join(", ") + ". Ieliec to savā vietā un palaid vēlreiz.";
    if (!rows.length) { alert("Cuerator 5 — nav ko atjaunot." + tail); return; }

    // Logs: numuri ar ķeksīšiem, pa 16 kolonnā
    var w = new Window("dialog", "Cuerator — atjaunot stage no mapping"), cb = [], cols, col = null;
    w.orientation = "column"; w.alignChildren = ["left", "top"];
    w.add("statictext", undefined, "Iezīmētajiem numuriem _stage uztaisīs no jauna pēc MAPPING_stage. Vecās paliks mapē _vecas_stage.");
    cols = w.add("group"); cols.orientation = "row"; cols.alignChildren = ["left", "top"];
    for (var r = 0; r < rows.length; r++) {
        if (r % 16 === 0) { col = cols.add("group"); col.orientation = "column"; col.alignChildren = ["left", "top"]; }
        cb[r] = col.add("checkbox", undefined, rows[r].base + " — " + rows[r].text); cb[r].value = rows[r].on;
    }
    if (proj.dirty) w.add("statictext", undefined, "Projektā ir nesaglabātas izmaiņas: rezerves kopija būs no pēdējās saglabāšanas.");
    var bg = w.add("group");
    bg.add("button", undefined, "Atjaunot iezīmētās", { name: "ok" });
    bg.add("button", undefined, "Atcelt", { name: "cancel" });
    if (w.show() !== 1) return;
    var todo = [];
    for (r = 0; r < rows.length; r++) if (cb[r].value) todo.push(rows[r]);
    if (!todo.length) { alert("Nekas nav atzīmēts — nekas nav mainīts."); return; }

    var dt = new Date(), p2 = function (x) { return (x < 10 ? "0" : "") + x; };
    var stamp = dt.getFullYear() + "-" + p2(dt.getMonth() + 1) + "-" + p2(dt.getDate()) + "_" + p2(dt.getHours()) + p2(dt.getMinutes()) + p2(dt.getSeconds());
    var bd = new Folder(proj.file.parent.fsName + "/_backup"); if (!bd.exists) bd.create();
    var bf = decodeURI(proj.file.name).replace(/\.aep$/i, "") + "_" + stamp + ".aep";
    if (!proj.file.exists || !proj.file.copy(bd.fsName + "/" + bf)) { alert("Cuerator 5: neizdevās izveidot .aep rezerves kopiju mapē _backup. Nekas nav mainīts."); return; }

    app.beginUndoGroup("Cuerator 5 stage no mapping");
    var warn = [], done = 0;
    try {
        for (r = 0; r < todo.length; r++) {
            var T = todo[r], O = T.old, name = O ? O.name : T.base + "_stage";
            var C2 = makeStage(mStage, T.base, name, O ? O.parentFolder : T.pairs[0].build.parentFolder, O ? O.duration : T.dur, T.pairs, warn);
            if (O) {
                // vietās, kur vecā kompozīcija jau ielikta, ieliek jauno
                var used = O.usedIn;
                for (var u = 0; u < used.length; u++) for (var q = 1; q <= used[u].numLayers; q++) {
                    var ul = used[u].layer(q), us = layerSrc(ul);
                    if (us && us.id === O.id) { var lk = ul.locked; if (lk) ul.locked = false; ul.replaceSource(C2, true); if (lk) ul.locked = true; }
                }
                for (var z = 1; z <= proj.renderQueue.numItems; z++) { var ri = proj.renderQueue.item(z); if (ri.comp && ri.comp.id === O.id && ri.status === RQItemStatus.QUEUED) warn.push(name + ": Render Queue ir vecā kompozīcija — pievieno no jauna"); }
                O.name = "vecs_" + name + "_" + stamp;
                O.parentFolder = folder("_vecas_stage");
            }
            done++;
        }
    } catch (e5) { warn.push("Pārtraukts pie " + todo[r].base + ": " + e5.message + " (rinda " + e5.line + "). Edit > Undo atceļ visu."); }
    app.endUndoGroup();
    alert("Cuerator 5 — atjaunotas stage: " + done + " no " + todo.length + "\nRezerves kopija: _backup/" + bf + tail
        + (warn.length ? "\n\n⚠ " + warn.slice(0, 8).join("\n⚠ ") + (warn.length > 8 ? "\n… un vēl " + (warn.length - 8) : "") : "") + "\n\nSaglabā projektu (⌘S).");
})();

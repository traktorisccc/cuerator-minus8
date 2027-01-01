// Cuerator 5 — "↻ Mapping": atjaunot numurus no mapping (2027-01-01, v2: build, server un stage, ne tikai stage; v1: atjaunot stage no mapping)
// Kad: esi mainījis mapping — ekrāna izmēru (MAPPING_build), render mapping (MAPPING_server) vai MAPPING_stage (bilde, ekrānu vieta, maska…).
// Ko dara: parāda numurus, kuru kompozīcijas atšķiras no mapping; iezīmētajiem:
//   build  — maina tikai kompozīcijas izmēru (un pieliek mapping slāni kreisajā augšējā stūrī). Animācijas un citus slāņus neaiztiek.
//   server — tas pats mapping kā build: seko build izmēram. Atsevišķs render mapping: jauna MAPPING_server kopija ar numura build;
//            režģis un uzraksti tajā ir guide slāņi. Ja MAPPING_server ekrāni nav salikti no MAPPING_build slāņiem — maina tikai izmēru.
//   stage  — jauna MAPPING_stage kopija ar numura build.
// Ar roku mainītās server / stage pēc noklusējuma nav iezīmētas.
// Neko nedzēš: vecās kompozīcijas paliek mapēs _vecas_server / _vecas_stage. Pirms tam — .aep kopija PROJEKTI/AE/_backup. Viss vienā Undo solī.
// Numuriem, kam jau ir renderi, paziņo "renderē no jauna" (arī Cuerator rīkā — no PROJEKTI/Cuerator/ae-mapping.json).
// Mapping labo SHOW projektā (mapē _MAPPING): _MAPPING.aep pēc importa ir atsevišķa kopija.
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

    // ---- STAGE NO MAPPING (0.9.8; 0.9.9 — arī server no MAPPING_server) — šis bloks 2. un 5. skriptā ir vienāds (pārbauda test/screens.test.js) ----
    // <īsais>_stage = MAPPING_stage dublikāts: visi slāņi, secība, transform, maskas, efekti un keyframes paliek;
    // nomainīts tikai avots tiem slāņiem, kuros ir MAPPING_<ekrāns> → šī numura build kompozīcija (kā Alt + vilkšana).
    // Tāpat <īsais>_server no MAPPING_server, ja render mapping ir atsevišķs un tajā ekrāni salikti no MAPPING_build slāņiem;
    // pārējie slāņi (režģis, uzraksti) kļūst par guide, lai nenonāk servera failā.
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
    // server — režģa un uzrakstu guide slēdzi neskaita (numurā tie vienmēr ir guide).
    function stagePrint(c, pairs, server) {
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
            var bits = [p >= 0 ? "E" + p : (s ? "S" + s.id : l.matchName), l.isNameSet ? l.name : "", l.enabled, server && p < 0 ? "g" : l.guideLayer, l.blendingMode, l.threeDLayer, l.collapseTransformation,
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
    // Vai mapping kompozīcijā kāds ekrāns ir ielikts tieši (slānis ar MAPPING_<ekrāns>)?
    function hasScreen(tmpl, pairs) {
        for (var i = 1; i <= tmpl.numLayers; i++) { var p = pairOf(layerSrc(tmpl.layer(i)), pairs); if (p >= 0 && pairs[p].map && layerSrc(tmpl.layer(i)).id === pairs[p].map.id) return true; }
        return false;
    }
    // Ja viens un tas pats numura video vienlaikus ir divos slāņos (piem. atspulgs), skaņa paliek tikai pirmajam — citādi tā skan dubultā
    function muteDoubles(c, pairs) {
        var heard = [], n = 0;
        for (var i = 1; i <= c.numLayers; i++) {
            var l = c.layer(i), p = pairOf(layerSrc(l), pairs), both = false, k;
            if (p < 0 || !l.audioEnabled) continue;
            for (k = 0; k < heard.length; k++) if (heard[k].p === p && heard[k].from < l.outPoint && heard[k].to > l.inPoint) both = true;
            if (!both) { heard.push({ p: p, from: l.inPoint, to: l.outPoint }); continue; }      // pārgriezts slānis (viens aiz otra) skan tālāk
            var lk = l.locked; if (lk) l.locked = false;
            try { l.audioEnabled = false; n++; } catch (e) {}
            if (lk) l.locked = true;
        }
        return n;
    }
    // Uztaisa vienu kompozīciju pēc mapping parauga. role — "stage" vai "server"; warn — masīvs brīdinājumiem.
    function makeFrom(tmpl, role, base, name, parent, dur, pairs, warn) {
        var c = tmpl.duplicate(), half = c.frameDuration * 0.5, cut = tmpl.duration - half, found = [], builds = [], i, j;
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
            if (role === "server" && pairOf(layerSrc(l), pairs) < 0 && !l.adjustmentLayer && !l.nullLayer && !l.isTrackMatte) { try { l.guideLayer = true; } catch (eG) {} }
            if (lock) l.locked = true;
        }
        for (i = 0; i < pairs.length; i++) if (pairs[i].build) builds.push(pairs[i].build);
        for (i = 0; i < pairs.length; i++) {
            if (found[i] || !pairs[i].build) continue;
            var inPre = pairs[i].map ? nestedIn(tmpl, pairs[i].map, 0) : null;
            if (inPre) { warn.push(name + ": ekrāns " + pairs[i].name + " ir iekš \"" + inPre + "\", nevis tieši " + tmpl.name + " — tur tas nav nomainīts"); continue; }
            if (role !== "stage") continue;      // render mapping mēdz būt katram ekrānam savs — citi ekrāni tajā nav vajadzīgi
            for (j = 0; j < builds.length; j++) if (builds[j].id === pairs[i].build.id) addInSlot(c, builds, j);
            warn.push(name + ": MAPPING_stage nav slāņa " + (pairs[i].map ? pairs[i].map.name : pairs[i].name) + " — ekrāns pielikts pa virsu noklusētā vietā");
        }
        muteDoubles(c, pairs);
        c.comment = "Cuerator: " + base + " / " + role + " #" + stagePrint(c, pairs, role === "server");
        return c;
    }
    // ---- /STAGE NO MAPPING ----

    function pad2(x) { return (x < 10 ? "0" : "") + x; }
    function dims(c) { return c.width + "×" + c.height; }

    var mStage = itemNamed("MAPPING_stage");
    if (!mStage) { alert("Projektā nav MAPPING_stage."); return; }
    var KOMPAKTS = !!(D.settings && D.settings.serverMapping === "compact");     // viens ekrāns ar atsevišķu render mapping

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
    // Vai slānis ir ielikts "kā ir": mērogs 100 %, bez pagrieziena, keyframes, expression, parent, maskām un efektiem?
    function plain(l) {
        try {
            var T = l.property("ADBE Transform Group"), names = ["ADBE Anchor Point", "ADBE Position", "ADBE Scale", "ADBE Rotate Z"];
            if (l.parent || l.threeDLayer) return false;
            for (var i = 0; i < names.length; i++) { var q = T.property(names[i]); if (q.numKeys || q.expressionEnabled || q.dimensionsSeparated) return false; }
            var sc = T.property("ADBE Scale").value, fx = l.property("ADBE Effect Parade"), mk = l.property("ADBE Mask Parade");
            return Math.abs(sc[0] - 100) < 0.01 && Math.abs(sc[1] - 100) < 0.01 && Math.abs(T.property("ADBE Rotate Z").value) < 0.01
                && !(fx && fx.numProperties) && !(mk && mk.numProperties);
        } catch (e) { return false; }
    }
    function near(a, b) { return Math.abs(a[0] - b[0]) < 0.5 && Math.abs(a[1] - b[1]) < 0.5; }
    // Neizkustināts: avota kreisais augšējais stūris sakrīt ar kompozīcijas stūri
    function atCorner(l) { var T = l.property("ADBE Transform Group"); return near(T.property("ADBE Position").value, T.property("ADBE Anchor Point").value); }
    // Līdz 0.9.8 skripts server kompozīcijā ielika tikai numura build. Vai tā ir neaiztikta?
    function oldServer(c, pairs) {
        if (c.numLayers !== 1 || pairOf(layerSrc(c.layer(1)), pairs) < 0 || !plain(c.layer(1))) return false;
        return atCorner(c.layer(1)) || near(c.layer(1).property("ADBE Transform Group").property("ADBE Position").value, [c.width / 2, c.height / 2]);
    }
    // Slāņi ar šo avotu, kas pirms izmēra maiņas bija stūrī (vai neaiztikti pa vidu) — pēc maiņas tos atliek stūrī. Pārvietotus neaiztiek.
    // Vajag abus: mainoties avota izmēram, AE pats pārceļ slāņa anchor uz jauno vidu, bet position atstāj (pārbaudīts AE 26.3).
    function cornerLayers(c, src) {
        var out = [];
        for (var i = 1; i <= c.numLayers; i++) {
            var l = c.layer(i), s = layerSrc(l);
            if (!s || s.id !== src.id || !plain(l)) continue;
            if (atCorner(l) || near(l.property("ADBE Transform Group").property("ADBE Position").value, [c.width / 2, c.height / 2])) out.push(l);
        }
        return out;
    }
    function toCorner(list, src) {
        for (var i = 0; i < list.length; i++) {
            var l = list[i], lk = l.locked; if (lk) l.locked = false;
            var T = l.property("ADBE Transform Group");
            T.property("ADBE Anchor Point").setValue([src.width / 2, src.height / 2]);
            T.property("ADBE Position").setValue([src.width / 2, src.height / 2]);
            if (lk) l.locked = true;
        }
    }
    function differs(c, w, h) { return c.width !== w || c.height !== h; }
    function resize(c, w, h) { c.width = w; c.height = h; }

    // Kuriem numuriem un lomām jau ir renderi (arī nodotie)? Tiem pēc izmaiņām jārenderē no jauna.
    var RENDERED = {};
    (function () {
        var F = (D.settings && D.settings.folders) || {}, dirs = { build: F.build || "RENDER/BUILD", stage: F.stage || "RENDER/STAGE", server: F.server || "RENDER/SERVERIEM" };
        function see(role, name) {
            var P = splitName(String(name).replace(/\.[^.]+$/, ""), NUMURI, EKR);
            if (P) RENDERED[P.cue.isais + "|" + role] = true;
        }
        function delivered(d, depth) {
            var subs = d.getFiles(function (x) { return x instanceof Folder; });
            for (var i = 0; i < subs.length; i++) {
                for (var n = 0; n < 2; n++) {
                    var mf = new File(subs[i].fsName + "/" + ["nodosana.json", "gala.json"][n]);
                    if (!mf.exists) continue;
                    var t = readText(mf) || "", re = /"source"\s*:\s*"([^"]+)"/g, m;
                    while ((m = re.exec(t))) see("server", m[1].split("/").pop());
                }
                if (depth > 0) delivered(subs[i], depth - 1);
            }
        }
        for (var r in dirs) if (dirs.hasOwnProperty(r)) {
            var dir = new Folder(root.fsName + "/" + dirs[r]); if (!dir.exists) continue;
            var fs = dir.getFiles(function (x) { return x instanceof File && /\.(mp4|mov|m4v|mxf|avi)$/i.test(x.name); });
            for (var i = 0; i < fs.length; i++) see(r, decodeURI(fs[i].name));
            if (r === "server") { try { delivered(dir, 1); } catch (eD) {} }
        }
    })();

    // Visas numura build kompozīcijas ekrānam, arī varianti (Saule_build_V2). Variants — tikai, ja izmērs tāds pats kā pamata build:
    // citādi tā ir -8 palīgkompozīcija ar līdzīgu nosaukumu (piem. Saule_build_logo), ko nedrīkst mainīt.
    function buildsFor(base, pair) {
        var out = pair.build ? [pair.build] : [], i;
        for (i = 1; i <= proj.numItems; i++) {
            var it = proj.item(i);
            if (!(it instanceof CompItem) || (pair.build && it.id === pair.build.id)) continue;
            var P = splitName(it.name, NUMURI, EKR);
            if (!P || P.cue.isais !== base || !P.variant || P.role === "stage" || P.role === "server") continue;
            if (EKR.length > 1 && (P.screen ? P.screen.id : EKR[0].id) !== pair.sid) continue;
            if (pair.build && !differs(it, pair.build.width, pair.build.height)) out.push(it);
        }
        return out;
    }

    // ---- kas mainījies ----
    // JOB: { base, id, role, on, text, run(warn) }
    var rows = [], ok = 0, skip = [], noScreens = {}, ownServer = false;
    // Kompozīcija, ko uztaisa no jauna pēc parauga (stage; server ar atsevišķu render mapping)
    function copyJob(R, tmpl, role, name, old, build) {
        var J = { role: role, on: true, text: "", name: old ? old.name : name };
        if (!old) J.text = "nav — izveidos";
        else {
            var srv = role === "server", now = stagePrint(old, R.pairs, srv), saved = String(old.comment || "").match(/ #([0-9a-z]+)$/);
            if (now === stagePrint(tmpl, R.pairs, srv)) return null;
            if (saved && saved[1] === now) J.text = "mapping ir mainījies";
            else if (!saved && (srv ? oldServer(old, R.pairs) : oldScript(old, R.pairs))) J.text = "veidota ar veco skriptu";
            else { J.text = "mainīta ar roku"; J.on = false; }
        }
        J.run = function (warn) { replaceComp(makeFrom(tmpl, role, R.base, J.name, old ? old.parentFolder : build.parentFolder, old ? old.duration : R.dur, R.pairs, warn), old, J.name, role, warn); };
        return J;
    }
    // Kompozīcija, kurai maina tikai izmēru (saturs paliek). on false — -8 to ir kārtojis ar roku
    function sizeJob(role, comps, w, h, corner, on) {
        var todo = [], names = [], i;
        for (i = 0; i < comps.length; i++) if (differs(comps[i], w, h)) { todo.push(comps[i]); names.push(comps[i].name); }
        if (!todo.length) return null;
        return { role: role, on: on, text: dims(todo[0]) + " → " + w + "×" + h + (on ? "" : " (mainīta ar roku)"), tip: names.join(", "), run: function (warn) {
            for (var k = 0; k < todo.length; k++) { var cl = corner ? cornerLayers(todo[k], corner) : []; resize(todo[k], w, h); toCorner(cl, corner); queued(todo[k], warn); }
        } };
    }
    for (var n = 0; n < NUMURI.length; n++) {
        var base = NUMURI[n].isais, pairs = stagePairs(base), have = 0, dur = 0, pi;
        for (pi = 0; pi < pairs.length; pi++) {
            pairs[pi].sid = EKR.length > 1 ? EKR[pi].id : null;
            if (pairs[pi].build) { have++; if (pairs[pi].build.duration > dur) dur = pairs[pi].build.duration; }
        }
        if (have < pairs.length) { if (have) skip.push(base); continue; }
        var R = { base: base, id: NUMURI[n].id, pairs: pairs, dur: dur, jobs: [] }, add = function (j) { if (j) R.jobs.push(j); };
        for (pi = 0; pi < pairs.length; pi++) {
            var M = pairs[pi].map, E = EKR.length ? EKR[pi] : null, compact = E ? E.compact : KOMPAKTS;
            if (M) add(sizeJob("build", buildsFor(base, pairs[pi]), M.width, M.height, M, true));
            if (EKR.length > 1 && !compact) continue;     // ekrānam bez atsevišķa render mapping server kompozīcijas nav
            var srv = EKR.length > 1 ? screenComp(base, "server", E) : compFor(base, "server"), mS = E ? mapComp("server", E) : itemNamed("MAPPING_server");
            if (compact && mS && (!M || mS.id !== M.id)) {
                if (hasScreen(mS, pairs)) add(copyJob(R, mS, "server", base + "_server" + (EKR.length > 1 ? "_" + E.file : ""), srv, pairs[pi].build));
                else { noScreens[mS.name] = true; if (srv) add(sizeJob("server", [srv], mS.width, mS.height, null, oldServer(srv, pairs))); }
            } else if (!compact && srv && M) {
                // MAPPING_server ar saturu, bet Cuerator iestatīts "tas pats, kas build" → nav skaidrs, kurš pareizais: piedāvā, bet neatzīmē
                var own = mS && mS.id !== M.id && mS.numLayers > 0 && differs(mS, M.width, M.height);
                if (own) ownServer = true;
                add(sizeJob("server", [srv], M.width, M.height, pairs[pi].build, !own && oldServer(srv, pairs)));
            }
        }
        add(copyJob(R, mStage, "stage", base + "_stage", compFor(base, "stage"), pairs[0].build));
        if (R.jobs.length) rows.push(R); else ok++;
    }

    // ---- piezīmes zem saraksta ----
    var tail = (ok ? "\nJau sakrīt ar mapping: " + ok + "." : "") + (skip.length ? "\nIzlaisti (nav visu ekrānu build — palaid \"Šova projekts\"): " + skip.join(", ") + "." : "");
    // Ekrāns, kura MAPPING_stage vēl nav: numuru stage to nedabūs savā vietā
    var P0 = NUMURI.length ? stagePairs(NUMURI[0].isais) : [], lack = [], a, b;
    for (a = 0; a < P0.length; a++) if (P0[a].map) {
        var isIn = false;
        for (b = 1; b <= mStage.numLayers; b++) { var bs = layerSrc(mStage.layer(b)); if (bs && bs.id === P0[a].map.id) isIn = true; }
        if (!isIn && !nestedIn(mStage, P0[a].map, 0)) lack.push(P0[a].map.name);
        var W = EKR.length ? EKR[a].w : (D.tech && D.tech.output && D.tech.output.width) || 0, H = EKR.length ? EKR[a].h : (D.tech && D.tech.output && D.tech.output.height) || 0;
        if (W && H && differs(P0[a].map, W, H)) tail += "\n⚠ " + P0[a].map.name + " ir " + dims(P0[a].map) + ", bet Cuerator ievadīts " + W + "×" + H + ". Izlabo Projekta datos.";
    }
    if (lack.length) tail += "\n\n⚠ MAPPING_stage nav ekrāna: " + lack.join(", ") + ". Ieliec to savā vietā un palaid vēlreiz.";
    for (var ns in noScreens) if (noScreens.hasOwnProperty(ns)) tail += "\n⚠ " + ns + " ekrāni nav salikti no MAPPING_build slāņiem, tāpēc server kompozīcijām var mainīt tikai izmēru.";
    if (ownServer) tail += "\n⚠ MAPPING_server ir cits izmērs nekā MAPPING_build, bet Cuerator iestatīts, ka server mapping ir tas pats. Ja tas ir atsevišķs, ieslēdz to Projekta datos → Tehniskie dati.";
    if (!rows.length) { alert("↻ Mapping — nav ko atjaunot." + tail); return; }

    // ---- logs: numurs × build / server / stage, pa 16 kolonnā ----
    var ROLES = ["build", "server", "stage"];
    var w = new Window("dialog", "Cuerator — atjaunot no mapping"), cols, col = null, r, j;
    w.orientation = "column"; w.alignChildren = ["left", "top"];
    w.add("statictext", undefined, "build: mainās tikai kompozīcijas izmērs, tavas animācijas neaiztiek.");
    w.add("statictext", undefined, "server un stage: uztaisa no jauna pēc mapping; vecās paliek mapēs _vecas_server un _vecas_stage.");
    cols = w.add("group"); cols.orientation = "row"; cols.alignChildren = ["left", "top"]; cols.spacing = 24;
    for (r = 0; r < rows.length; r++) {
        if (r % 16 === 0) { col = cols.add("group"); col.orientation = "column"; col.alignChildren = ["left", "top"]; col.spacing = 4; }
        var line = col.add("group"), why = [], rr = false;
        line.orientation = "row"; line.alignChildren = ["left", "center"];
        var nm = line.add("statictext", undefined, rows[r].base); nm.preferredSize = [130, 18];
        rows[r].cb = {};
        for (var q = 0; q < ROLES.length; q++) {
            var list = [], on = true, txt = [];
            for (j = 0; j < rows[r].jobs.length; j++) if (rows[r].jobs[j].role === ROLES[q]) { list.push(rows[r].jobs[j]); if (!rows[r].jobs[j].on) on = false; txt.push((rows[r].jobs[j].tip ? rows[r].jobs[j].tip + ": " : "") + rows[r].jobs[j].text); }
            var box = line.add("checkbox", undefined, ROLES[q]); box.preferredSize = [68, 18];
            box.value = !!list.length && on; box.enabled = !!list.length;
            if (!list.length) continue;
            rows[r].cb[ROLES[q]] = box;
            box.helpTip = txt.join("; ");
            why.push(ROLES[q] + " " + list[0].text + (list.length > 1 ? " (+" + (list.length - 1) + ")" : ""));
        }
        for (q = 0; q < ROLES.length; q++) if (RENDERED[rows[r].base + "|" + ROLES[q]]) rr = true;
        line.add("statictext", undefined, why.join(" · ") + (rr ? " · ir renderi: renderē no jauna" : ""));
    }
    if (proj.dirty) w.add("statictext", undefined, "Projektā ir nesaglabātas izmaiņas: rezerves kopija būs no pēdējās saglabāšanas.");
    var bg = w.add("group");
    bg.add("button", undefined, "Atjaunot iezīmētās", { name: "ok" });
    bg.add("button", undefined, "Atcelt", { name: "cancel" });
    if (w.show() !== 1) return;
    var todo = [], count = 0;
    for (r = 0; r < rows.length; r++) {
        var mine = [];
        for (j = 0; j < rows[r].jobs.length; j++) if (rows[r].cb[rows[r].jobs[j].role].value) mine.push(rows[r].jobs[j]);
        if (mine.length) { todo.push({ R: rows[r], jobs: mine }); count += mine.length; }
    }
    if (!todo.length) { alert("Nekas nav atzīmēts — nekas nav mainīts."); return; }

    var dt = new Date();
    var stamp = dt.getFullYear() + "-" + pad2(dt.getMonth() + 1) + "-" + pad2(dt.getDate()) + "_" + pad2(dt.getHours()) + pad2(dt.getMinutes()) + pad2(dt.getSeconds());
    var bd = new Folder(proj.file.parent.fsName + "/_backup"); if (!bd.exists) bd.create();
    var bf = decodeURI(proj.file.name).replace(/\.aep$/i, "") + "_" + stamp + ".aep";
    if (!proj.file.exists || !proj.file.copy(bd.fsName + "/" + bf)) { alert("↻ Mapping: neizdevās izveidot .aep rezerves kopiju mapē _backup. Nekas nav mainīts."); return; }

    function queued(c, warn) {
        for (var z = 1; z <= proj.renderQueue.numItems; z++) { var ri = proj.renderQueue.item(z); if (ri.comp && ri.comp.id === c.id && ri.status === RQItemStatus.QUEUED) warn.push(c.name + ": Render Queue ir vecais ieraksts — izdzēs to un pievieno no jauna"); }
    }
    // Jaunā kompozīcija vecās vietā; vecā netiek dzēsta
    function replaceComp(C2, O, name, role, warn) {
        if (!O) return;
        var used = O.usedIn;
        for (var u = 0; u < used.length; u++) for (var q = 1; q <= used[u].numLayers; q++) {
            var ul = used[u].layer(q), us = layerSrc(ul);
            if (us && us.id === O.id) { var lk = ul.locked; if (lk) ul.locked = false; ul.replaceSource(C2, true); if (lk) ul.locked = true; }
        }
        queued(O, warn);
        O.name = "vecs_" + name + "_" + stamp;
        O.parentFolder = folder(role === "server" ? "_vecas_server" : "_vecas_stage");
    }

    app.beginUndoGroup("Cuerator atjaunot no mapping");
    var warn = [], done = 0, changed = {}, hand = [], again = [], at = null;
    try {
        for (r = 0; r < todo.length; r++) {
            var T = todo[r], roles = {};
            at = T.R.base;
            for (j = 0; j < T.jobs.length; j++) {      // build vienmēr pirmie: server un stage ņem to jauno izmēru
                T.jobs[j].run(warn); done++;
                roles[T.jobs[j].role] = true;
                if (T.jobs[j].role === "build") { roles.server = true; roles.stage = true; hand.push(T.R.base); }
            }
            changed[T.R.id] = roles;
            for (q = 0; q < ROLES.length; q++) if (roles[ROLES[q]] && RENDERED[T.R.base + "|" + ROLES[q]]) { again.push(T.R.base); break; }
        }
    } catch (e5) { warn.push("Pārtraukts pie " + at + ": " + e5.message + " (rinda " + e5.line + "). Edit > Undo atceļ visu."); }
    app.endUndoGroup();

    // rīkam: kad kuram numuram mapping mainīts → pie vecākiem renderiem rāda "renderē no jauna" (pazūd pēc jauna rendera)
    try {
        var af = new File(root.fsName + "/PROJEKTI/Cuerator/ae-mapping.json"), J0 = { cues: {} };
        if (af.exists) { try { J0 = parseJson(readText(af)) || J0; } catch (eJ) {} }
        var all = J0.cues || {}, parts = [], ms = new Date().getTime(), cid, rl, bits2;
        for (cid in changed) if (changed.hasOwnProperty(cid)) { all[cid] = all[cid] || {}; for (rl in changed[cid]) if (changed[cid].hasOwnProperty(rl)) all[cid][rl] = ms; }
        for (cid in all) if (all.hasOwnProperty(cid)) {
            bits2 = [];
            for (rl in all[cid]) if (all[cid].hasOwnProperty(rl) && all[cid][rl] > 0) bits2.push('"' + rl + '":' + all[cid][rl]);
            parts.push('"' + cid + '":{' + bits2.join(",") + "}");
        }
        af.encoding = "UTF-8";
        if (af.open("w")) { af.write('{"cues":{' + parts.join(",") + "}}"); af.close(); }
    } catch (eA) { warn.push("ae-mapping.json neizdevās: " + eA.message); }

    function uniq(list) { var o = [], s = {}; for (var i = 0; i < list.length; i++) if (!s["_" + list[i]]) { s["_" + list[i]] = true; o.push(list[i]); } return o; }
    alert("↻ Mapping — atjaunotas kompozīcijas: " + done + " no " + count + " (" + todo.length + (todo.length === 1 ? " numurs" : " numuri") + ")\nRezerves kopija: _backup/" + bf
        + (again.length ? "\n\nRenderē no jauna (renderi ir ar veco mapping): " + uniq(again).join(", ") : "")
        + (hand.length ? "\n\nPārbaudi ar roku, vai saturs build kompozīcijā ir savā vietā: " + uniq(hand).join(", ") : "")
        + (tail ? "\n" + tail : "")
        + (warn.length ? "\n\n⚠ " + warn.slice(0, 8).join("\n⚠ ") + (warn.length > 8 ? "\n… un vēl " + (warn.length - 8) : "") : "") + "\n\nSaglabā projektu (⌘S).");
})();

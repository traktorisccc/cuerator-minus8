// Cuerator 2 — galvenais (SHOW) projekts (2027-01-01, v6: _server no MAPPING_server, ja render mapping atsevišķs; v5: _stage = MAPPING_stage kopija ar numura build; v4: vairāki ekrāni; v3: viens numurs no Cuerator pogas)
// Kad: kad MAPPING projekts gatavs. Tukšā AE projektā (File > New Project).
// Ko dara: 1) atrod un importē PROJEKTI/AE/<projekts>_MAPPING.aep
//          2) izveido _MATERIALI un _RENDER ar numuru kompozīcijām <īsais>_build / _stage / _server, izmēri no mapping
//             Numurus (dziesmas) ņem no PROJEKTI/Cuerator/project.json — aktīvais setlist Cuerator rīkā.
//          3) eksportē pa vienam kadram no katras MAPPING_ kompozīcijas uz SKATUVE/mapping/ (rīkam: izmēri + skatuves sadaļa)
//          4) saglabā kā PROJEKTI/AE/<projekts>_SHOW.aep
// Jaunus numurus vēlāk: pievieno tos Cuerator, tad palaid šo pašu skriptu atvērtajā SHOW projektā —
// esošo neaiztiek, pievieno tikai trūkstošo.
// Vairāki ekrāni: katram numuram kompozīcija katram ekrānam (<īsais>_<ekrāns>; ar atsevišķu render mapping — _build_<ekrāns> un
// _server_<ekrāns>), _stage — viena. Ekrānu pievienojot vēlāk, šis pats skripts pievieno trūkstošās kompozīcijas arī esošajiem
// numuriem (pirms tam .aep kopija mapē _backup); esošo _stage neaiztiek — tam ir 5. skripts (poga "↻ Mapping").
// _stage: MAPPING_stage dublikāts, kurā MAPPING_<ekrāns> slāņiem nomainīts tikai avots uz numura build kompozīciju.
// _server ar atsevišķu render mapping: tāpat no MAPPING_server, ja tajā ekrāni salikti no MAPPING_build slāņiem; pārējie slāņi — guide.
// Tāpēc MAPPING_stage (skatuves bilde, ekrānu vietas, maskas, efekti) sakārto PIRMS šī skripta.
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
    function hasComp(base, role) { return !!compFor(base, role); }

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

    var MULTI = EKR.length > 1;
    var KOMPAKTS = !!(D && D.settings && D.settings.serverMapping === "compact");     // viens ekrāns ar atsevišķu render mapping
    // Vai numuram ir visas ekrānu kompozīcijas? (vairāki ekrāni)
    function missingFor(base) {
        var miss = [];
        for (var i = 0; i < EKR.length; i++) {
            if (!screenComp(base, "build", EKR[i])) miss.push({ s: EKR[i], role: "build" });
            if (EKR[i].compact && !screenComp(base, "server", EKR[i])) miss.push({ s: EKR[i], role: "server" });
        }
        return miss;
    }
    var log = ["Numuri: " + avots];
    // Esošam projektam pievieno kompozīcijas → vispirms saglabātā .aep kopija (pamatprincips 5)
    if (MULTI && proj.file && proj.file.exists) {
        var need = false;
        for (var ni = 0; ni < NUMURI.length; ni++) if (missingFor(NUMURI[ni].isais).length) need = true;
        if (need) {
            var bd = new Folder(proj.file.parent.fsName + "/_backup"); if (!bd.exists) bd.create();
            var dt = new Date(), p2 = function (n) { return (n < 10 ? "0" : "") + n; };
            var bf = decodeURI(proj.file.name).replace(/\.aep$/i, "") + "_" + dt.getFullYear() + "-" + p2(dt.getMonth() + 1) + "-" + p2(dt.getDate()) + "_" + p2(dt.getHours()) + p2(dt.getMinutes()) + p2(dt.getSeconds()) + ".aep";
            if (!proj.file.copy(bd.fsName + "/" + bf)) { alert("Cuerator 2: neizdevās izveidot .aep rezerves kopiju mapē _backup. Nekas nav mainīts."); return; }
            log.push("Rezerves kopija: _backup/" + bf);
        }
    }

    app.beginUndoGroup("Cuerator 2 show projekts");

    // 1) MAPPING
    var haveMap = MULTI ? !!findItem("MAPPING_stage", CompItem) : false;
    var mBuild = MULTI ? (haveMap ? mapComp("build", EKR[0]) : null) : findItem("MAPPING_build", CompItem);
    if (!mBuild && !haveMap) {
        var mf = new File(root.fsName + "/PROJEKTI/AE/" + root.name + "_MAPPING.aep");
        if (!mf.exists) mf = File.openDialog("Neatradu " + mf.name + ". Izvēlies MAPPING .aep");
        if (!mf) { app.endUndoGroup(); return; }
        var imported = proj.importFile(new ImportOptions(mf));        // AE ieliek mapē "<fails>.aep"
        var inner = null;
        for (var i = 1; i <= imported.numItems; i++) if (imported.item(i).name === "_MAPPING") inner = imported.item(i);
        if (inner) { inner.parentFolder = proj.rootFolder; if (imported.numItems === 0) imported.remove(); }
        else imported.name = "_MAPPING";
        log.push("Importēts mapping: " + mf.name);
        mBuild = MULTI ? mapComp("build", EKR[0]) : findItem("MAPPING_build", CompItem);
    } else log.push("Mapping jau ir projektā");
    if (MULTI) {
        // Ekrāns pievienots pēc mapping izveides → tukša mapping kompozīcija ar izmēru no Cuerator
        var fMap = findItem("_MAPPING", FolderItem);
        for (var ek = 0; ek < EKR.length; ek++) {
            var E = EKR[ek];
            var newMap = function (role, w, h) {
                var nm = "MAPPING_" + (E.compact ? role + "_" : "") + E.file;
                var c = proj.items.addComp(nm, w || 1920, h || 1080, 1, 10, (mBuild || findItem("MAPPING_stage", CompItem) || { frameRate: 25 }).frameRate);
                if (fMap) c.parentFolder = fMap;
                log.push("Jauns mapping: " + nm + " " + c.width + "×" + c.height + (w && h ? "" : " — izmērs Cuerator nav ievadīts"));
                return c;
            };
            E.mBuild = mapComp("build", E) || newMap("build", E.w, E.h);
            E.mServer = E.compact ? (mapComp("server", E) || newMap("server", E.sw || E.w, E.sh || E.h)) : E.mBuild;
            if (E.w && (E.mBuild.width !== E.w || E.mBuild.height !== E.h)) log.push("⚠ " + E.mBuild.name + " ir " + E.mBuild.width + "×" + E.mBuild.height + ", Cuerator " + E.w + "×" + E.h);
        }
        mBuild = EKR[0].mBuild;
    }
    var mServer = findItem("MAPPING_server", CompItem) || mBuild;
    var mStage  = findItem("MAPPING_stage",  CompItem);
    if (!mBuild || !mStage) { app.endUndoGroup(); alert("Mapping projektā nav MAPPING_build / MAPPING_stage."); return; }

    // 3) kadri rīkam (vienam numuram nav vajadzīgi)
    var md = new Folder(root.fsName + "/SKATUVE/mapping"); if (!md.exists) md.create();
    var mapDir = md.fsName + "/";
    var maps = ONLY ? [] : [mBuild, mServer, mStage];
    if (MULTI && !ONLY) { maps = [mStage]; for (var em = 0; em < EKR.length; em++) { maps.push(EKR[em].mBuild); if (EKR[em].compact) maps.push(EKR[em].mServer); } }
    for (var m = 0; m < maps.length; m++) {
        try { maps[m].saveFrameToPng(0, new File(mapDir + maps[m].name + ".png")); }
        catch (e) { log.push("PNG " + maps[m].name + " neizdevās"); }
    }

    var warn = [];
    function stageFor(base, parent) {
        var pairs = stagePairs(base), d = 0;
        for (var i = 0; i < pairs.length; i++) if (pairs[i].build && pairs[i].build.duration > d) d = pairs[i].build.duration;
        return makeFrom(mStage, "stage", base, base + "_stage", parent, d, pairs, warn);
    }
    // Server kompozīcija ar atsevišķu render mapping: MAPPING_server kopija. Ja tajā ekrāni nav salikti no MAPPING_build — kā līdz 0.9.8:
    // tukša kompozīcija ar numura build, ko pārliek ar roku.
    function serverFor(base, role, mSrv, build, mk) {
        var pairs = stagePairs(base);
        if (hasScreen(mSrv, pairs)) return makeFrom(mSrv, "server", base, base + "_" + role, build.parentFolder, build.duration, pairs, warn);
        var c = mk(role, mSrv); c.layers.add(build); return c;
    }
    // Vairāki ekrāni: trūkstošās kompozīcijas vienam numuram. mk(piedēklis, izmēru avots) — tā pati comp(), kas vienam ekrānam.
    function addScreens(base, miss, mk, hadStage) {
        var added = [], i, S;
        for (i = 0; i < miss.length; i++) {
            S = miss[i].s;
            if (miss[i].role !== "build") continue;
            var cb = mk(S.compact ? "build_" + S.file : S.file, S.mBuild);
            var g = cb.layers.add(S.mBuild); g.guideLayer = true;
            added.push(cb.name);
        }
        for (i = 0; i < miss.length; i++) {
            S = miss[i].s;
            if (miss[i].role !== "server") continue;
            added.push(serverFor(base, "server_" + S.file, S.mServer, screenComp(base, "build", S), mk).name);
        }
        if (hadStage) { log.push(base + " — pievienots: " + added.join(", ") + ". " + base + "_stage neaiztikts: ieliec jauno ekrānu MAPPING_stage un spied \"↻ Mapping\"."); return; }
        var st = stageFor(base, screenComp(base, "build", EKR[0]).parentFolder);
        log.push(base + " — izveidots: " + added.join(", ") + ", " + st.name);
    }

    // 2) materiāli + numuri
    var fMat = folder("_MATERIALI");
    var fKop = folder("_KOPEJIE", fMat);
    for (var k = 0; k < MAT.length; k++) folder(MAT[k], fKop);
    var fRen = folder("_RENDER");
    var jauni = 0;
    for (var n = 0; n < NUMURI.length; n++) {
        var N = NUMURI[n], base = N.isais;
        var miss = MULTI ? missingFor(base) : null;
        if (MULTI ? !miss.length : hasComp(base, "build")) { log.push(base + " — jau ir"); continue; }
        if (MULTI) {   // numuram jau ir kāda ekrāna kompozīcija → jaunajām tas pats ilgums
            for (var ed = 0; ed < EKR.length; ed++) { var ec = screenComp(base, "build", EKR[ed]); if (ec && ec.duration > 0) { N.dur = ec.duration; break; } }
        }
        if (!N.dur) { N.dur = NOKL_ILGUMS; log.push(base + " — ilgums nav zināms, kompozīcija " + NOKL_ILGUMS + " s (pamaini, ja vajag)"); }
        jauni++;
        var fM = folder(base, fMat); for (var s = 0; s < MAT.length; s++) folder(MAT[s], fM);
        var fR = folder(base, fRen);
        function comp(role, src) {
            var c = proj.items.addComp(base + "_" + role, src.width, src.height, src.pixelAspect, N.dur, mBuild.frameRate);
            c.parentFolder = fR; c.comment = "Cuerator: " + N.isais + " / " + role; return c;
        }
        if (MULTI) { addScreens(base, miss, comp, hasComp(base, "stage")); continue; }
        var cBuild = comp("build", mBuild);
        var g = cBuild.layers.add(mBuild); g.guideLayer = true;
        if (KOMPAKTS) serverFor(base, "server", mServer, cBuild, comp);
        else comp("server", mServer.numLayers ? mServer : mBuild).layers.add(cBuild);     // MAPPING_server tukša = server mapping tas pats, kas build
        if (!hasComp(base, "stage")) stageFor(base, fR);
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
        for (var vi = 0; vi < VISI.length; vi++) if (VISI[vi].id && (MULTI ? screenComp(VISI[vi].isais, "build", EKR[0]) : hasComp(VISI[vi].isais, "build"))) ir.push('"' + VISI[vi].id + '"');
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

    // vienādi brīdinājumi visiem numuriem → rāda pirmos
    var wtxt = warn.length ? "\n\n⚠ " + warn.slice(0, 6).join("\n⚠ ") + (warn.length > 6 ? "\n… un vēl " + (warn.length - 6) : "") : "";
    if (ONLY) { alert("Cuerator: " + (jauni ? NUMURI[0].isais + " — kompozīcijas izveidotas" + (MULTI ? " (" + EKR.length + " ekrāni + _stage)." : " (_build / _server / _stage).") : NUMURI[0].isais + " — kompozīcijas jau bija.") + (proj.file ? "\nSaglabā projektu (⌘S)." : "") + wtxt); return; }
    alert("Cuerator 2 — jauni numuri: " + jauni + "\n" + log.join("\n") + wtxt + "\n\nTālāk: \"Materiāli → AE\" ieliek numuru failus un audio. Saglabā projektu (⌘S).");
})();

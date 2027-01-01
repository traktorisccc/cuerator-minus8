// Cuerator — AE panelis (ScriptUI), 2027-01-01, v5 (6 pogas pēc darba gaitas, 2 kolonnās; tie paši nosaukumi un skaidrojumi kā Cuerator sadaļā "Tālākās darbības")
// Uzstādīšana: šo failu ieliek "/Applications/Adobe After Effects 20xx/Scripts/ScriptUI Panels/" (Cuerator to dara ar pogu
// "Uzstādīt paneli AE") → AE izvēlnē Window → Cuerator.jsx; paneli var piedokot kā jebkuru citu.
// Pogas palaiž ATVĒRTĀ projekta skriptus no tā mapes PROJEKTI/AE (tās pašas versijas, ko lieto Cuerator pogas).
// Pats panelis neko projektā nemaina — to dara skripti (katrs ar saviem paziņojumiem un AE Undo).
(function (thisObj) {
    // Nosaukumi un skaidrojumi: tie paši renderer/js/ae.js (pārbauda test/core.test.js)
    var STEPS = [
        { step: 1, label: "Mapping projekts", tip: "Palaid tukšā AE projektā. Izveido mapping kompozīcijas pēc izmēriem no Cuerator. Pēc tam uzbūvē ekrānus un MAPPING_stage saliec tos vietās uz skatuves bildes." },
        { step: 2, label: "Šova projekts", tip: "Palaid jaunā, tukšā AE projektā. Ieliek mapping un katram numuram izveido build, server un stage kompozīcijas. Ja vēlāk nāk klāt numuri, palaid vēlreiz: pievieno tikai trūkstošos." },
        { step: 6, label: "Materiāli → AE", tip: "Importē numuru failus no mapes MATERIALI un audio ieliek build kompozīcijā. Vari izvēlēties, kuriem numuriem. Palaižot vēlreiz, pievieno tikai jaunos failus." },
        { step: 5, label: "↻ Mapping", tip: "Atjauno numurus, ja esi mainījis mapping. Build kompozīcijām maina tikai izmēru, server un stage uztaisa no jauna pēc mapping. Vari izvēlēties, kuriem numuriem. Vecās paliek mapēs _vecas_server un _vecas_stage." },
        { step: 4, label: "Komentāri → AE", tip: "Atvērtos komentārus no Cuerator ieliek kā marķierus: tavi sarkani, pasūtītāja ciāna. Izdarīto komentāru marķierus noņem." },
        { step: 3, label: "Renderēt iezīmētās", tip: "Vispirms iezīmē kompozīcijas. Ieliek tās Render Queue ar pareizo mapi, nosaukumu un nākamo versijas numuru. Servera faili ir bez skaņas. Pēc tam spied Render." }
    ];
    var NARROW = 270;      // šaurāks panelis — pogas vienā kolonnā

    function findRoot(f) {
        for (var i = 0; f && i < 6; i++, f = f.parent)
            if (new Folder(f.fsName + "/RENDER").exists || new Folder(f.fsName + "/MATERIALI").exists) return f;
        return null;
    }
    function projectRoot(ask) {
        var p = app.project;
        var r = p && p.file ? findRoot(p.file.parent) : null;
        if (!r && ask) {
            var pick = Folder.selectDialog("Izvēlies Cuerator projekta mapi (tajā, kur ir RENDER)");
            if (pick) r = findRoot(pick);
        }
        return r;
    }
    function scriptFor(root, step) {
        var dir = new Folder(root.fsName + "/PROJEKTI/AE");
        if (!dir.exists) return null;
        var files = dir.getFiles(function (f) { return f instanceof File && new RegExp("^" + step + "[_\\- ].*\\.jsx(bin)?$", "i").test(decodeURI(f.name)); });
        if (!files.length) return null;
        files.sort(function (a, b) { return decodeURI(a.name) < decodeURI(b.name) ? -1 : 1; });
        return files[files.length - 1];
    }
    // Skaidrojums vairākās rindās: garu vienu rindu AE izstiepj pāri visam ekrānam
    function wrap(t) {
        var words = t.split(" "), out = "", line = "";
        for (var i = 0; i < words.length; i++) {
            if (line && (line + " " + words[i]).length > 60) { out += line + "\n"; line = words[i]; }
            else line += (line ? " " : "") + words[i];
        }
        return out + line;
    }

    function build(o) {
        var w = (o instanceof Panel) ? o : new Window("palette", "Cuerator", undefined, { resizeable: true });
        w.orientation = "column";
        w.alignChildren = ["fill", "top"];
        w.spacing = 6;
        w.margins = 8;
        var head = w.add("group");
        head.orientation = "row"; head.alignChildren = ["fill", "center"]; head.spacing = 6;
        var info = head.add("statictext", undefined, "", { truncate: "middle" });
        info.helpTip = "Atvērtā AE projekta Cuerator mape";
        info.preferredSize = [100, 18];
        function refresh() {
            var r = projectRoot(false);
            info.text = r ? decodeURI(r.name) : "Nav Cuerator projekta";
        }
        var rb = head.add("button", undefined, "↻");
        rb.helpTip = "Nolasīt, kurš projekts atvērts";
        rb.preferredSize = [28, 22];
        rb.alignment = ["right", "center"];
        rb.onClick = refresh;

        var rows = [], row = null;
        for (var i = 0; i < STEPS.length; i++) (function (s) {
            if (i % 2 === 0) { row = w.add("group"); row.orientation = "row"; row.alignChildren = ["fill", "center"]; row.spacing = 6; rows.push(row); }
            var b = row.add("button", undefined, s.label);
            b.preferredSize = [130, 26];
            b.helpTip = wrap(s.tip);
            b.onClick = function () {
                var root = projectRoot(s.step <= 2);
                if (!root) { alert("Neatradu Cuerator projekta mapi. " + (s.step >= 3 ? "Atver šī projekta SHOW .aep (PROJEKTI/AE)." : "")); return; }
                var f = scriptFor(root, s.step);
                if (!f) { alert("Mapē PROJEKTI/AE nav skripta \"" + s.label + "\".\nCuerator: Projekta dati → \"Ielikt AE skriptus mapē\"."); return; }
                try { $.global.CUERATOR_CUE = undefined; $.evalFile(f); }
                catch (e) { alert(decodeURI(f.name) + ":\n" + e.toString()); }
                refresh();
            };
        })(STEPS[i]);
        refresh();

        var narrow = false;
        function fit() {
            var n = w.size && w.size.width > 0 && w.size.width < NARROW;
            if (n !== narrow) {
                narrow = n;
                for (var i = 0; i < rows.length; i++) rows[i].orientation = n ? "column" : "row";
                w.layout.layout(true);
            }
            w.layout.resize();
        }
        w.onResizing = w.onResize = fit;
        w.layout.layout(true);
        fit();      // šaurā docked logā uzreiz vienā kolonnā, negaidot izmēra maiņu
        return w;
    }

    var win = build(thisObj);
    if (win instanceof Window) { win.center(); win.show(); }
})(this);

// Cuerator — AE panelis (ScriptUI), 2026-12-28, v4 (tās pašas pogas un nosaukumi kā Cuerator sadaļā "Tālākās darbības")
// Uzstādīšana: šo failu ieliek "/Applications/Adobe After Effects 20xx/Scripts/ScriptUI Panels/" (Cuerator to dara ar pogu
// "Uzstādīt paneli AE") → AE izvēlnē Window → Cuerator.jsx; paneli var piedokot kā jebkuru citu.
// Pogas palaiž ATVĒRTĀ projekta skriptus no tā mapes PROJEKTI/AE (tās pašas versijas, ko lieto Cuerator pogas).
// Pats panelis neko projektā nemaina — to dara skripti (katrs ar saviem paziņojumiem un AE Undo).
(function (thisObj) {
    var STEPS = [
        { step: 1, label: "\u25B6  Mapping projekts", tip: "Tukšā AE projektā izveido mapping kompozīcijas pēc projekta datiem" },
        { step: 2, label: "\u25B6  Šova projekts", tip: "Tukšā AE projektā izveido kompozīcijas katram numuram (šova projektā — tikai jaunajiem)" },
        { step: 3, label: "\u25B6  Renderēt iezīmētās", tip: "Iezīmētās kompozīcijas → Render Queue, mapes un nākamā versija" },
        { step: 4, label: "\u25B6  Komentāri → AE", tip: "Komentāri no Cuerator → marķieri _build kompozīcijās (tavi sarkani, pasūtītāja zili)" },
        { step: 5, label: "\u25B6  Atjaunot stage no mapping", tip: "Numuru _stage no jauna pēc MAPPING_stage (izvēlies, kuriem; vecās paliek _vecas_stage)" }
    ];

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

    function build(o) {
        var w = (o instanceof Panel) ? o : new Window("palette", "Cuerator", undefined, { resizeable: true });
        w.orientation = "column";
        w.alignChildren = ["fill", "top"];
        w.spacing = 6;
        w.margins = 8;
        var info = w.add("statictext", undefined, "", { truncate: "middle" });
        info.helpTip = "Atvērtā AE projekta Cuerator mape";
        function refresh() {
            var r = projectRoot(false);
            info.text = r ? decodeURI(r.name) : "— projekts nav saglabāts Cuerator mapē —";
        }
        for (var i = 0; i < STEPS.length; i++) (function (s) {
            var b = w.add("button", undefined, s.label);
            b.helpTip = s.tip;
            b.onClick = function () {
                var root = projectRoot(s.step <= 2);
                if (!root) { alert("Neatradu Cuerator projekta mapi. " + (s.step >= 3 ? "Atver šī projekta SHOW .aep (PROJEKTI/AE)." : "")); return; }
                var f = scriptFor(root, s.step);
                if (!f) { alert("Mapē PROJEKTI/AE nav " + s.step + ". skripta.\nCuerator: Projekta dati → \"Ielikt AE skriptus mapē\"."); return; }
                try { $.global.CUERATOR_CUE = undefined; $.evalFile(f); }
                catch (e) { alert(decodeURI(f.name) + ":\n" + e.toString()); }
                refresh();
            };
        })(STEPS[i]);
        var rb = w.add("button", undefined, "↻");
        rb.helpTip = "Atjaunot (kurš projekts atvērts)";
        rb.preferredSize = [28, 22];
        rb.alignment = ["right", "top"];
        rb.onClick = refresh;
        refresh();
        w.onResizing = w.onResize = function () { this.layout.resize(); };
        w.layout.layout(true);
        return w;
    }

    var win = build(thisObj);
    if (win instanceof Window) { win.center(); win.show(); }
})(this);

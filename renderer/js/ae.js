// AE skripti ar pogu no Cuerator (0.6) un AE paneļa uzstādīšana.
// Pārbaudes (kurš .aep atvērts) un palaišana notiek galvenajā procesā (core/ae.js, AppleScript).
import { btn } from './dom.js';
import { state, call, flushSave, toast, render, rescan, notify, navigate } from './app.js';

/** Vienādi nosaukumi visur: Cuerator sadaļa 5, AE panelis, paziņojumi. */
export const AE_LABELS = { 1: 'Mapping projekts', 2: 'Šova projekts', 3: 'Renderēt iezīmētās', 4: 'Komentāri → AE', 5: '↻ Mapping', 6: 'Materiāli → AE' };
/** Soļi pēc darba gaitas (kā AE panelī); skaitlis — skripta numurs. */
export const AE_ORDER = [1, 2, 6, 5, 4, 3];
/** Skaidrojumi, uzbraucot ar peli — tie paši AE panelī (ae-panel/Cuerator.jsx). */
export const AE_TIPS = {
  1: 'Palaid tukšā AE projektā. Izveido mapping kompozīcijas pēc izmēriem no Cuerator. Pēc tam uzbūvē ekrānus un MAPPING_stage saliec tos vietās uz skatuves bildes.',
  2: 'Palaid jaunā, tukšā AE projektā. Ieliek mapping un katram numuram izveido build, server un stage kompozīcijas. Ja vēlāk nāk klāt numuri, palaid vēlreiz: pievieno tikai trūkstošos.',
  3: 'Vispirms iezīmē kompozīcijas. Ieliek tās Render Queue ar pareizo mapi, nosaukumu un nākamo versijas numuru. Servera faili ir bez skaņas. Pēc tam spied Render.',
  4: 'Atvērtos komentārus no Cuerator ieliek kā marķierus: tavi sarkani, pasūtītāja ciāna. Izdarīto komentāru marķierus noņem.',
  5: 'Atjauno numurus, ja esi mainījis mapping. Build kompozīcijām maina tikai izmēru, server un stage uztaisa no jauna pēc mapping. Vari izvēlēties, kuriem numuriem. Vecās paliek mapēs _vecas_server un _vecas_stage.',
  6: 'Importē numuru failus no mapes MATERIALI un audio ieliek build kompozīcijā. Vari izvēlēties, kuriem numuriem. Palaižot vēlreiz, pievieno tikai jaunos failus.',
};

let busy = null; // solis, kas pašlaik palaists (AE skripts var gaidīt atbildi AE dialogā)

/** Palaiž projekta AE skriptu (1–6). opts.cue — tikai šim numuram (4. skripts). */
export async function runAe(step, opts = {}) {
  if (busy) { toast('AE skripts jau darbojas — pabeidz to After Effects logā.', 'warning'); return; }
  // Projekta mapē vecs skripts, kas dara ko citu nekā poga sola → vispirms atjaunināt:
  // 4. līdz v3 — kļūda, noņemot izdarīto marķierus (0.9); 5. v1 — tikai stage, nevis viss mapping (0.9.9)
  const need = { 4: 4, 5: 2 }[step];
  const sc = need && state.scan && (state.scan.aeScripts || []).filter((x) => x.step === step).pop();
  if (sc && sc.outdated && (sc.version || 1) < need) {
    notify(`Mapē PROJEKTI/AE ir vecs skripts pogai "${AE_LABELS[step]}" (v${sc.version}, rīkā v${sc.bundledVersion}). Vispirms: Projekta dati → 5. sadaļa → Atjaunināt.`,
      { action: 'Atvērt Projekta datus', onClick: () => navigate('ievade') });
    return;
  }
  busy = step;
  render();
  try {
    await flushSave(); // skripti 2 un 4 lasa project.json
    toast(`AE: ${opts.label || AE_LABELS[step]}… (skats pārslēdzas uz After Effects)`);
    const r = await call('ae:run', state.root, state.data, step, opts);
    toast(`AE: ${opts.label || AE_LABELS[step]} — pabeigts`);
    if (step === 2 || step === 5) rescan(); // ae-comps.json → statuss "Nav AE" pāriet uz "Nav sākts"; ae-mapping.json → "renderē no jauna"
    return r;
  } catch (e) {
    toast(e.message, 'danger');
  } finally {
    busy = null;
    render();
  }
}

export const aeBusy = () => busy;

/** Poga "Palaist AE" pie skripta soļa. */
export function aeRunButton(step, label = 'Palaist AE', title = null, opts = {}) {
  return btn(busy === step ? 'Darbojas…' : label, () => runAe(step, opts), {
    size: 'sm', disabled: !!busy,
    title: title || AE_TIPS[step] || 'Palaiž šo skriptu atvērtajā After Effects (pirms tam pārbauda, vai atvērts pareizais projekts)',
  });
}

/** Numura komentāru sarakstā: tikai šī numura komentāri → sarkani marķieri AE (4. skripts). */
export function aeCommentsButton(cueId) {
  return btn(busy === 4 ? 'Sūta…' : 'Komentāri → AE', () => runAe(4, { cue: cueId }), {
    size: 'sm', kind: 'ghost', disabled: !!busy,
    title: 'Šī numura darāmie komentāri → marķieri <dziesma>_build kompozīcijā (tavi sarkani, pasūtītāja ciāni). Izdarīto (✓) un dzēsto komentāru marķierus (tikai rīka) noņem uzreiz — Edit > Undo atjauno.',
  });
}

/** Uzstādīt Cuerator paneli visās instalētajās AE versijās (viena parole visām). */
export async function installAePanel() {
  try {
    const r = await call('ae:installPanel');
    if (r.installed.length) {
      const miss = r.failedVersions && r.failedVersions.length ? ` Neizdevās: ${r.failedVersions.join(', ')} (${r.failed[0].error}).` : '';
      toast(`Panelis uzstādīts: AE ${r.versions.join(', ')}. Restartē AE → Window → Cuerator.jsx.${miss}`, miss ? 'warning' : undefined);
    } else toast(`Automātiski neizdevās${r.reason ? ` (${r.reason})` : r.failed && r.failed[0] ? ` (${r.failed[0].error})` : ''}. Atvērta mape ar paneli — ievelc Cuerator.jsx AE mapē Scripts/ScriptUI Panels.`, 'warning');
  } catch (e) { toast(e.message, 'danger'); }
}

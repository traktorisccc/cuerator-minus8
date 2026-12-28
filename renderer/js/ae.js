// AE skripti ar pogu no Cuerator (0.6) un AE paneļa uzstādīšana.
// Pārbaudes (kurš .aep atvērts) un palaišana notiek galvenajā procesā (core/ae.js, AppleScript).
import { btn } from './dom.js';
import { state, call, flushSave, toast, render, rescan, notify, navigate } from './app.js';

/** Vienādi nosaukumi visur: Cuerator sadaļa 5, AE panelis, paziņojumi. */
export const AE_LABELS = { 1: 'Mapping projekts', 2: 'Šova projekts', 3: 'Renderēt iezīmētās', 4: 'Komentāri → AE', 5: 'Atjaunot stage no mapping' };

let busy = null; // solis, kas pašlaik palaists (AE skripts var gaidīt atbildi AE dialogā)

/** Palaiž projekta AE skriptu (1–5). opts.cue — tikai šim numuram (4. skripts). */
export async function runAe(step, opts = {}) {
  if (busy) { toast('AE skripts jau darbojas — pabeidz to After Effects logā.', 'warning'); return; }
  // 0.9: projekta mapē vecs 4. skripts (līdz v3 — kļūda, noņemot izdarīto marķierus) → vispirms atjaunināt
  const sc = step === 4 && state.scan && (state.scan.aeScripts || []).find((x) => x.step === 4);
  if (sc && sc.outdated && (sc.version || 1) < 4) {
    notify(`Mapē PROJEKTI/AE ir vecs 4. skripts (v${sc.version}). Rīkā ir v${sc.bundledVersion} — tas izdarītos (✓) marķierus noņem bez jautāšanas un bez kļūdas. Vispirms: Projekta dati → 5. sadaļa → Atjaunināt.`,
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
    if (step === 2) rescan(); // ae-comps.json → statuss "Nav AE" pāriet uz "Nav sākts"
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
// ▶ ir teksta zīme (ne ikona), tāpat kā AE panelī — lai pogas abās vietās izskatās vienādi (-8 lēmums 2026-12-02).
export const PLAY = '\u25B6\u2002';
export function aeRunButton(step, label = 'Palaist AE', title = null, opts = {}) {
  return btn(busy === step ? 'Darbojas…' : PLAY + label, () => runAe(step, opts), {
    size: 'sm', disabled: !!busy,
    title: title || 'Palaiž šo skriptu atvērtajā After Effects (pirms tam pārbauda, vai atvērts pareizais projekts)',
  });
}

/** Numura komentāru sarakstā: tikai šī numura komentāri → sarkani marķieri AE (4. skripts). */
export function aeCommentsButton(cueId) {
  return btn(busy === 4 ? 'Sūta…' : PLAY + 'Komentāri → AE', () => runAe(4, { cue: cueId }), {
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

// Bilde lielā skatā virs lietotnes: × / Esc / klikšķis ārpus bildes aizver, ← → pārslēdz.
import { h, icon } from './dom.js';

let current = null;

export function openLightbox(items, index = 0, { onShow = null, resolveVideo = null } = {}) {
  closeLightbox();
  if (!items.length) return;
  let i = Math.max(0, Math.min(index, items.length - 1));
  const img = h('img', { alt: '' });
  const name = h('span', { class: 'ellipsis' });
  const counter = h('span', { class: 'ui-tc ui-muted' });
  const stageEl = h('div', { class: 'lightbox__stage' }, img);
  let vid = null;
  let token = 0;
  const show = () => {
    const it = items[i];
    const mine = ++token;
    if (vid) { vid.pause(); vid.remove(); vid = null; }
    if (it.kind === 'video') {
      // 0.9.4 (9): video references — <video controls loop muted>; rīkā neatskaņojamiem kodekiem — proxy (resolveVideo)
      img.style.display = 'none';
      vid = h('video', { controls: true, loop: true, playsinline: true, autoplay: true, 'aria-label': it.name, style: { maxWidth: '100%', maxHeight: '100%' } });
      vid.muted = true;
      stageEl.appendChild(vid);
      Promise.resolve(resolveVideo ? resolveVideo(it) : it.url).then((u) => { if (mine === token && vid) vid.src = u; })
        .catch((e) => { if (mine === token && vid) { vid.replaceWith(h('p', { class: 'ui-muted' }, `Nevar atskaņot: ${e.message}`)); vid = null; } });
    } else {
      img.style.display = '';
      img.src = it.url;
    }
    img.alt = it.name;
    name.textContent = it.rel || it.name;
    counter.textContent = items.length > 1 ? `${i + 1} / ${items.length}` : '';
  };
  const go = (d) => { i = (i + d + items.length) % items.length; show(); };
  const iconBtn = (iconName, label, onClick) => h('button', { class: 'ui-btn ui-btn--icon lightbox__btn', type: 'button', 'aria-label': label, title: label, onClick: (e) => { e.stopPropagation(); onClick(); } }, icon(iconName));

  const el = h('div', { class: 'lightbox', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Bilde', onClick: (e) => { if (e.target === el || e.target === stage) closeLightbox(); } });
  const stage = stageEl;
  el.append(
    stage,
    iconBtn('x', 'Aizvērt (Esc)', closeLightbox),
    items.length > 1 ? h('div', { class: 'lightbox__nav' }, iconBtn('chevronLeft', 'Iepriekšējā (←)', () => go(-1)), iconBtn('chevronRight', 'Nākamā (→)', () => go(1))) : '',
    h('div', { class: 'lightbox__bar' }, counter, name,
      onShow ? h('button', { class: 'ui-btn ui-btn--sm', type: 'button', title: 'Rādīt Finder', onClick: (e) => { e.stopPropagation(); onShow(items[i]); } }, icon('folder')) : null));
  el.querySelector('.lightbox__btn').classList.add('lightbox__close');

  const onKey = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); closeLightbox(); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); go(-1); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); go(1); }
  };
  document.addEventListener('keydown', onKey, true);
  current = { el, onKey };
  show();
  document.body.appendChild(el);
}

export function closeLightbox() {
  if (!current) return;
  document.removeEventListener('keydown', current.onKey, true);
  current.el.remove();
  current = null;
}

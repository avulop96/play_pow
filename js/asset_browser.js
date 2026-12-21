/* Pixel World V3 — complete static asset catalogue and lazy sheet browser.
 * Uses exact source-sheet dimensions/atlas region coordinates. It deliberately does not
 * infer animation cells or pivots where the supplied source metadata has none.
 */
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const root = $('assetBrowser');
  if (!root) return;
  const C = window.PW && window.PW.assetCatalog;
  const grid = $('assetGrid'), search = $('assetSearch'), category = $('assetCategory');
  const status = $('assetStatus');
  let files = [];
  const esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  function render() {
    const q = search.value.trim().toLowerCase(), cat = category.value;
    const list = files.filter(f => (cat === 'all' || f.category === cat) && (!q || (f.path+' '+f.category).toLowerCase().includes(q)));
    grid.replaceChildren();
    const frag = document.createDocumentFragment();
    for (const f of list) {
      const card = document.createElement('article'); card.className = 'assetCard';
      const img = document.createElement('img'); img.loading = 'lazy'; img.decoding = 'async'; img.alt = f.path; img.src = 'assets/' + f.path;
      const title = document.createElement('b'); title.textContent = f.path.split('/').pop();
      const meta = document.createElement('small'); meta.textContent = `${f.category} · ${f.width}×${f.height} · ${(f.bytes/1024).toFixed(0)} KB`;
      card.append(img,title,meta); frag.append(card);
    }
    grid.append(frag); status.textContent = `${list.length}/${files.length} sheets · source geometry preserved`;
  }
  function open() { root.classList.add('open'); root.setAttribute('aria-hidden','false'); render(); }
  function close() { root.classList.remove('open'); root.setAttribute('aria-hidden','true'); }
  $('assetBrowserBtn')?.addEventListener('click', open);
  $('assetBrowserClose')?.addEventListener('click', close);
  search.addEventListener('input', render); category.addEventListener('change', render);
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && root.classList.contains('open')) close(); });
  const load = () => {
    if (C && C.manifest) return Promise.resolve(C.manifest);
    return fetch('assets/atlas_manifest.json').then(r => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); });
  };
  load().then(m => {
    files = Array.isArray(m.files) ? m.files : [];
    for (const c of [...new Set(files.map(f => f.category))].sort()) {
      const opt = document.createElement('option'); opt.value = c; opt.textContent = c; category.append(opt);
    }
    status.textContent = `${files.length} source sheets · lean mode`;
    render();
  }).catch(err => { status.textContent = 'Asset manifest unavailable'; console.error('[V3 assets]', err); });
})();

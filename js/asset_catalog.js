(() => {
'use strict';
window.PW = window.PW || {};
const C = window.PW.assetCatalog = {manifest:null, ready:false, error:null};
fetch('assets/atlas_manifest.json').then(r => {
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return r.json();
}).then(data => { C.manifest=data; C.ready=true; })
.catch(err => { C.error=String(err); console.warn('[asset catalog]', err); });
})();

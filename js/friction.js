'use strict'
// Safety friction shared by every apply button. Hold-to-apply used to depend on the 3D stage being on (dark scheme, not "classic",
// 3D not off). The stage is gone; the hold now always applies, which is the stricter of the old behaviours (docs/redesign/01-design-spec.md 14.4).
;(function (root) {
  const api = { holdToApply: () => true }
  root.JylliFriction = api
  if (typeof module !== 'undefined' && module.exports) module.exports = api
})(typeof window !== 'undefined' ? window : globalThis)

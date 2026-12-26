// Liquid Glass: the only numbers that decide what is behind the glass and how thick it is (UMD).
// tools/redesign/theme-lab.js measures contrast against the worst case these allow, tools/glass/build-scenes.js draws inside
// them and js/glass/backdrop.js clamps the user's wallpaper to them, so the measurement holds for every picture.
// Every channel of a backdrop pixel stays <= dark.bound in the dark scheme and >= light.bound in the light scheme.
;(function (root) {
  const RANGE = {
    dark: {
      bound: 140, tint: [28, 26, 25], win: 0.70, float: 0.88,
      card: ['#FFFFFF', 0.07], raised: ['#FFFFFF', 0.11], hover: ['#FFFFFF', 0.14], sunken: ['#000000', 0.22], line: ['#FFFFFF', 0.11], soft: 0.16,
    },
    light: {
      bound: 150, tint: [247, 246, 244], win: 0.74, float: 0.90,
      card: ['#FFFFFF', 0.62], raised: ['#FFFFFF', 0.36], hover: ['#000000', 0.05], sunken: ['#000000', 0.045], line: ['#000000', 0.09], soft: 0.12,
    },
  }

  const api = { RANGE }
  root.JylliGlassRange = api
  if (typeof module !== 'undefined' && module.exports) module.exports = api
})(typeof window !== 'undefined' ? window : globalThis)

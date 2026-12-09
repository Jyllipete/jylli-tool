#!/bin/sh
# Phase 3 shell matrix: every theme x scheme in English, Finnish on two themes, the small window and 150 % zoom. Output is gitignored.
O=docs/redesign/shots/p3/matrix
for t in jylli fern mauve ultramarine fog apricot moss dusk; do for s in dark light; do
  npx electron tools/ui-preview/preview-main.js --home --theme $t --scheme $s --lang en --out $O --tag en-$t-$s >/dev/null 2>&1
done; done
for t in jylli dusk; do for s in dark light; do npx electron tools/ui-preview/preview-main.js --home --theme $t --scheme $s --lang fi --out $O --tag fi-$t-$s >/dev/null 2>&1; done; done
npx electron tools/ui-preview/preview-main.js --home --theme fern --scheme dark --lang fi --size 1060x660 --out $O --tag small-fi >/dev/null 2>&1
npx electron tools/ui-preview/preview-main.js --home --theme apricot --scheme light --lang en --size 1280x820 --zoom 1.5 --out $O --tag zoom150 >/dev/null 2>&1
echo done

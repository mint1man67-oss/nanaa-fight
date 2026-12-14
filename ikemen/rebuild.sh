#!/usr/bin/env bash
# يبني content.zip لبناء «أحا فايت» من محتوى Ikemen + شخصية نعنع.
# الاستخدام:  bash ikemen/rebuild.sh /path/to/nanaa-ikemen.zip
set -euo pipefail
ZIP="${1:?usage: rebuild.sh <nanaa-char.zip>}"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"      # repo root
SRC=/tmp/fiiight                                              # mathmati/fiiight clone
OUT="$ROOT/ikemen/ahafight/content.zip"

[[ -d "$SRC/engine" ]] || { echo "clone mathmati/fiiight into $SRC first"; exit 1; }

rm -rf /tmp/nan_new && mkdir -p /tmp/nan_new && (cd /tmp/nan_new && unzip -q "$ZIP")
rm -rf "$SRC/content/chars/nanaa" && cp -r /tmp/nan_new/chars/nanaa "$SRC/content/chars/nanaa"
echo "nanaa files:"; ls "$SRC/content/chars/nanaa"

python3 - "$SRC" "$OUT" <<'PY'
import zipfile, os, sys
root, out = sys.argv[1], sys.argv[2]
if os.path.exists(out): os.remove(out)
z = zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED, compresslevel=6)
def walk(base, sub, skip_manifest=False):
    p = os.path.join(root, base, sub)
    for dp, dns, fs in os.walk(p):
        for d in dns:   # Ikemen needs explicit directory entries in the zip
            full = os.path.join(dp, d)
            rel = os.path.relpath(full, os.path.join(root, base)) + '/'
            if '.git' in rel: continue
            z.writestr(zipfile.ZipInfo(rel), b'')
        for f in fs:
            full = os.path.join(dp, f)
            rel = os.path.relpath(full, os.path.join(root, base))
            if '.git' in rel or rel.endswith('.spv'): continue
            if skip_manifest and rel.endswith('MANIFEST.md'): continue
            z.write(full, rel)
for d in ['data', 'external', 'font']:
    walk('engine', d)
for d in os.listdir(os.path.join(root, 'content')):
    if os.path.isdir(os.path.join(root, 'content', d)):
        z.writestr(zipfile.ZipInfo(d + '/'), b'')
        walk('content', d, skip_manifest=True)
z.close()
print('content.zip:', round(os.path.getsize(out) / 1048576, 1), 'MB')
PY

echo "now push:"
echo "  cd $ROOT && git add ikemen/ahafight/content.zip && git commit -m 'ikemen: nanaa final char' && git push"

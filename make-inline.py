#!/usr/bin/env python3
"""يعيد بناء assets/inline.js من ملفات JSON.
شغّله بعد أي تعديل في roster/reg/cats/stages/frames/skins:
    python3 make-inline.py
"""
import json, pathlib
root = pathlib.Path(__file__).parent
out = {
    "roster": json.load(open(root / "assets/roster.json", encoding="utf-8")),
    "reg": json.load(open(root / "assets/reg.json", encoding="utf-8")),
    "cats": json.load(open(root / "assets/cats.json", encoding="utf-8")),
    "stages": json.load(open(root / "assets/stages.json", encoding="utf-8")),
    "framesIndex": json.load(open(root / "assets/frames/index.json", encoding="utf-8")),
}
skins = root / "assets/frames/skins.json"
if skins.exists():
    out["skins"] = json.load(open(skins, encoding="utf-8")).get("skins", {})
js = "/* بيانات اللعبة مضمّنة: بتشتغل من غير أي fetch (مهم لـfile:// جوه التطبيق) */\nwindow.__INLINE = " + json.dumps(out, ensure_ascii=False, separators=(",", ":")) + ";\n"
(root / "assets/inline.js").write_text(js, encoding="utf-8")
print("assets/inline.js", len(js), "bytes")

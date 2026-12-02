# Regenerate every plugin's shared ui.tsx / shared.css / icons.tsx from the templates, keeping its prefix, kinds and icons
import glob
import os
import re
import shutil
import subprocess
import sys

P = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "plugins")
GEN = os.path.join(os.path.dirname(os.path.abspath(__file__)), "gen.py")
extra = dict(arg.split("=") for arg in sys.argv[1:])  # folder=Icon1,Icon2 to add icons

# Copied as they are, into every plugin that has one. tools/check/copies.mjs checks the same list
SHARED = ["ask.ts", "chats.css", "chats.tsx", "DateField.tsx", "files.css", "files.tsx", "friends.ts", "guard.ts", "known.ts", "menu.tsx", "placeIn.ts", "places.ts", "saved.ts", "say.ts", "searchWatch.ts", "snowflake.ts", "undo.ts"]
for name in SHARED:
    for copy in sorted(glob.glob(os.path.join(P, "*", name))):
        shutil.copyfile(os.path.join(os.path.dirname(GEN), name), copy)

failed = False
for ui in sorted(glob.glob(os.path.join(P, "*", "ui.tsx"))):
    folder = os.path.basename(os.path.dirname(ui))
    prefix = re.search(r'classNameFactory\("([^"]+)-"\)', open(ui, encoding="utf-8").read()).group(1)
    css = open(os.path.join(P, folder, "shared.css"), encoding="utf-8").read()
    kinds = "ui,form" if f".{prefix}-input {{" in css else "ui"
    icons = re.findall(r"export const (\w+)Icon = icon", open(os.path.join(P, folder, "icons.tsx"), encoding="utf-8").read())
    icons = sorted((set(icons) - {"Lock"}) | set(filter(None, extra.get(folder, "").split(","))))
    r = subprocess.run([sys.executable, "-I", GEN, P, folder, prefix, kinds, *icons], capture_output=True, text=True)
    print(folder, prefix, kinds, "ok" if r.returncode == 0 else r.stderr[-300:])
    failed = failed or r.returncode != 0

sys.exit(1 if failed else 0)

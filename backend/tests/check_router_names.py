# Static check: every name pyflakes flags as "may be undefined, or defined from star imports"
# in routers/*.py must actually exist in the imported module namespace (catches NameErrors after split).
import subprocess, re, importlib, sys, os, builtins
sys.path.insert(0, "/app/backend")
os.chdir("/app/backend")
out = subprocess.run([sys.executable, "-m", "pyflakes", "routers/", "server.py"], capture_output=True, text=True).stdout
pat = re.compile(r"^(.*?\.py):(\d+):\d+:? '?(\w+)'? may be undefined, or defined from star imports")
missing = []
cache = {}
for line in out.splitlines():
    m = pat.match(line)
    if not m:
        continue
    path, ln, name = m.groups()
    mod = path.replace("/", ".")[:-3]
    if mod not in cache:
        cache[mod] = importlib.import_module(mod)
    if not hasattr(cache[mod], name) and not hasattr(builtins, name):
        missing.append(f"{path}:{ln} {name}")
print("MISSING:", len(missing))
for x in missing:
    print(x)

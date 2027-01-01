from pathlib import Path
p = Path('c:/Users/Myst/Desktop/prizgames-p/sw.js')
s = p.read_text()
s = s.replace("const CACHE_NAME = 'prizgames-cache-v1';", "const CACHE_NAME = 'prizgames-cache-v2';")
p.write_text(s)
print('done')

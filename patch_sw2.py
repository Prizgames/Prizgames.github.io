from pathlib import Path
p = Path('c:/Users/Myst/Desktop/prizgames-p/sw.js')
s = p.read_text()
s = s.replace("const CACHE_NAME = 'prizgames-cache-v2';", "const CACHE_NAME = 'prizgames-cache-v3';")
p.write_text(s)
print('done')

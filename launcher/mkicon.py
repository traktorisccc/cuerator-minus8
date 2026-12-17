# Cuerator logo faili (0.9.3, -8 lēmumi 2026-12-04):
#   - lietotnes ikona — skices variants C: logo uz tumša noapaļota kvadrāta (abām versijām viena);
#   - logo rīka galvā (renderer/assets/logo-cuerator.png) un klienta lapas favicon (renderer/assets/favicon.png);
#   - krāsa — rīka sarkanā #ED1F24 (--accent, kā -8 logo), nevis avota #FF0000. Caurspīdīgums no avota.
# Lietošana (no Cuerator-app mapes): python3 launcher/mkicon.py <cuerator-logo.png>
# Avots: Cuerator-dev/cuerator-logo.png (1000×1000, sarkans, vidus caurspīdīgs). Vajag Pillow.
import os, sys
from PIL import Image, ImageDraw

HERE = os.path.dirname(os.path.abspath(__file__))
APP = os.path.dirname(HERE)
RED = (237, 31, 36)      # --accent #ED1F24
BG = (20, 20, 20, 255)   # --bg #141414 (rīka fons)
S = 1024                 # audekls (macOS ikonas režģis)
BOX = 824                # noapaļotais kvadrāts
R = round(BOX * 0.225)
LOGO = 600               # logo diametrs kvadrātā
SS = 4                   # malu nogludināšana

src = Image.open(sys.argv[1]).convert('RGBA')
logo = Image.new('RGBA', src.size, RED + (0,))
logo.putalpha(src.getchannel('A'))  # forma no avota, krāsa — vienmēr #ED1F24
logo.save(os.path.join(HERE, 'cuerator-logo.png'), optimize=True)

# ikona (variants C)
mask = Image.new('L', (BOX * SS, BOX * SS), 0)
ImageDraw.Draw(mask).rounded_rectangle([0, 0, BOX * SS - 1, BOX * SS - 1], radius=R * SS, fill=255)
mask = mask.resize((BOX, BOX), Image.LANCZOS)
tile = Image.new('RGBA', (BOX, BOX), BG)
tile.putalpha(mask)
tile.alpha_composite(logo.resize((LOGO, LOGO), Image.LANCZOS), ((BOX - LOGO) // 2, (BOX - LOGO) // 2))  # aplis mazāks par kvadrātu
icon = Image.new('RGBA', (S, S), (0, 0, 0, 0))
icon.alpha_composite(tile, ((S - BOX) // 2, (S - BOX) // 2))
icon.save(os.path.join(HERE, 'Cuerator.png'), optimize=True)
icon.save(os.path.join(HERE, 'Cuerator.icns'), sizes=[(16, 16), (32, 32), (64, 64), (128, 128), (256, 256), (512, 512), (1024, 1024)])

# rīka galva (64 px, 2× ekrāniem 128) un favicon (64 px; pārlūks samazina līdz 16/32)
assets = os.path.join(APP, 'renderer', 'assets')
logo.resize((128, 128), Image.LANCZOS).save(os.path.join(assets, 'logo-cuerator.png'), optimize=True)
logo.resize((64, 64), Image.LANCZOS).save(os.path.join(assets, 'favicon.png'), optimize=True)
print('gatavs: launcher/Cuerator.png, Cuerator.icns, cuerator-logo.png; renderer/assets/logo-cuerator.png, favicon.png')

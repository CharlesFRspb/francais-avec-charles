"""
Convertit les portraits de personnages roleplay en WebP haute qualité.
- Input  : assets/{id}.{png,jpg,jpeg,webp}  (les 12 originaux ~8 Mo)
- Output : assets/characters/{id}.webp      (1024x1024, ~150-250 ko)

Normalise les noms (underscores -> tirets) pour matcher les IDs de scénarios.
Les originaux ne sont PAS supprimés.

Usage : python scripts/convert-characters.py
"""
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent / "public"  # racine du site publié
SRC = ROOT / "assets"
DST = ROOT / "assets" / "characters"
SIZE = 1024       # haute résolution -> visible en grand (modal, card)
QUALITY = 88      # WebP lossy : 85-90 = quasi-indiscernable de l'original

# IDs valides de scénarios actifs (pour ignorer d'autres images dans assets/)
VALID_IDS = {
    "hotel-checkin", "marche-fruits", "voisin-rencontre",
    "pharmacie-rhume", "train-guichet", "commissariat-vol",
    "refus-invitation", "aeroport-bagage", "presentation-client",
    "entretien-embauche", "conflit-voisin", "prefecture-titre",
}

DST.mkdir(parents=True, exist_ok=True)
exts = {".png", ".jpg", ".jpeg", ".webp"}

processed = 0
for src in sorted(SRC.iterdir()):
    if src.suffix.lower() not in exts or src.is_dir():
        continue
    # Normalise : underscores -> tirets
    stem = src.stem.replace("_", "-")
    if stem not in VALID_IDS:
        continue

    img = Image.open(src).convert("RGB")
    # Crop carré centré
    w, h = img.size
    s = min(w, h)
    left, top = (w - s) // 2, (h - s) // 2
    img = img.crop((left, top, left + s, top + s))
    # Resize seulement si l'original est plus grand
    if s != SIZE:
        img = img.resize((SIZE, SIZE), Image.LANCZOS)

    out = DST / f"{stem}.webp"
    img.save(out, "WEBP", quality=QUALITY, method=6)
    print(f"{src.name:35s} -> characters/{out.name:30s} ({out.stat().st_size // 1024} ko)")
    processed += 1

missing = VALID_IDS - {p.stem for p in DST.glob("*.webp")}
print(f"\nFini : {processed} images converties dans {DST}")
if missing:
    print(f"⚠ Manquants : {sorted(missing)}")

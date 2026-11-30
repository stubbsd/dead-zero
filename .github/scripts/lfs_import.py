#!/usr/bin/env python3
"""Decode import/*.b64 chunks into real art files for Git LFS."""
import base64
import sys
from pathlib import Path

EXPECTED = {
    Path("assets/blood.png"): 601590,
    Path("assets/brute.png"): 904293,
    Path("assets/runner.png"): 1507003,
    Path("assets/shambler.png"): 909990,
    Path("assets/street.jpg"): 584560,
}

ATTRS = (
    "assets/*.png filter=lfs diff=lfs merge=lfs -text\n"
    "assets/*.jpg filter=lfs diff=lfs merge=lfs -text\n"
    "assets/*.jpeg filter=lfs diff=lfs merge=lfs -text\n"
)

def main() -> None:
    Path(".gitattributes").write_text(ATTRS)
    root = Path("import")
    if not root.exists():
        print("no import directory; art should already be in Git LFS")
        return

    groups: dict[Path, list[tuple[int, Path]]] = {}
    for path in root.rglob("*"):
        if not path.is_file():
            continue
        name = path.name
        parent = path.parent.relative_to(root)
        if name.endswith(".b64"):
            key = parent / name[:-4]
            groups.setdefault(key, []).append((0, path))
        elif ".b64." in name:
            base, _, idx = name.rpartition(".b64.")
            key = parent / base
            groups.setdefault(key, []).append((int(idx), path))
        else:
            sys.exit(f"unexpected import file: {path}")

    if not groups:
        sys.exit("import directory is empty")

    for key, parts in sorted(groups.items(), key=lambda item: str(item[0])):
        parts.sort()
        blob = b"".join(base64.b64decode(part.read_text().strip()) for _, part in parts)
        key.parent.mkdir(parents=True, exist_ok=True)
        key.write_bytes(blob)
        print(f"wrote {key} {len(blob)}")

    missing = [str(path) for path in EXPECTED if not path.exists()]
    if missing:
        sys.exit("missing art: " + ", ".join(missing))
    bad = [
        f"{path} is {path.stat().st_size}, expected {size}"
        for path, size in EXPECTED.items()
        if path.stat().st_size != size
    ]
    if bad:
        sys.exit("size mismatch: " + "; ".join(bad))


if __name__ == "__main__":
    main()

#!/usr/bin/env python3
"""Decode import/*.b64 chunks into real art files for Git LFS."""
import base64
import sys
from pathlib import Path

EXPECTED = {
    Path("assets/blood.png"): 383801,
    Path("assets/brute.png"): 348332,
    Path("assets/runner.png"): 543847,
    Path("assets/shambler.png"): 349439,
    Path("assets/street.jpg"): 191007,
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
        missing = [str(path) for path in EXPECTED if not path.exists() or path.stat().st_size != EXPECTED[path]]
        if missing:
            sys.exit("no import directory and art is missing: " + ", ".join(missing))
        print("art already present")
        return

    groups: dict[Path, list[tuple[int, Path]]] = {}
    for path in sorted(root.rglob("*")):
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

    for key, parts in sorted(groups.items(), key=lambda item: str(item[0])):
        parts.sort()
        blob = b"".join(base64.b64decode(part.read_text().strip()) for _, part in parts)
        key.parent.mkdir(parents=True, exist_ok=True)
        key.write_bytes(blob)
        print(f"wrote {key} {len(blob)}")

    bad = []
    for path, size in EXPECTED.items():
        if not path.exists():
            bad.append(f"missing {path}")
            continue
        actual = path.stat().st_size
        if actual != size:
            bad.append(f"{path} is {actual}, expected {size}")
            continue
        head = path.read_bytes()[:8]
        if path.suffix == ".png" and not head.startswith(b"\x89PNG"):
            bad.append(f"{path} is not a png")
        if path.suffix == ".jpg" and not head.startswith(b"\xff\xd8"):
            bad.append(f"{path} is not a jpeg")
    if bad:
        sys.exit("art check failed: " + "; ".join(bad))


if __name__ == "__main__":
    main()

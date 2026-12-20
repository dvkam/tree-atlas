"""Prepare the read-only asset input expected by the frozen pilot layout.

Only creates a generated compatibility directory, relative links and frozen
catalogue metadata. It does not copy inventory data, change source assets,
install dependencies, connect to PostgreSQL, or reseal the contract. Run from
WSL; Windows may require extra rights for directory symlinks.
"""
import argparse
import json
import os
from pathlib import Path

EXPECTED_DATA_ENTRIES = {"manifest.json", "provenance", "releases"}


def prepare(repo: Path) -> dict[str, object]:
    repo = repo.resolve(strict=True)
    workspace = repo / "experiments/local-pilot"
    if not workspace.is_dir() or workspace.is_symlink():
        raise RuntimeError("The expected experiments/local-pilot directory is missing or linked.")
    if workspace.resolve() != workspace:
        raise RuntimeError("The pilot directory must stay inside this checkout without linked parents.")
    source = repo / "public/data"
    if not source.is_dir() or source.resolve() != source:
        raise RuntimeError("The checkout's public/data directory is missing or linked elsewhere.")
    if not (source / "manifest.json").is_file():
        raise RuntimeError("The checkout's public/data/manifest.json is missing.")
    frozen_manifest = workspace / "baseline-catalogue/manifest.json"
    if frozen_manifest.is_symlink() or not frozen_manifest.is_file():
        raise RuntimeError("The pilot's frozen baseline catalogue manifest is missing or linked.")

    compatibility = workspace / "tree-atlas"
    public = compatibility / "public"
    for parent in (compatibility, public):
        if parent.is_symlink() or (parent.exists() and not parent.is_dir()):
            raise RuntimeError(f"Refusing to replace or follow an unexpected compatibility path: {parent}")
    public.mkdir(parents=True, exist_ok=True)

    data = public / "data"
    created = False
    if data.is_symlink():
        if data.resolve() != source:
            raise RuntimeError(f"The existing asset link points elsewhere: {data}")
        # The first workspace layout linked the whole live catalogue. Replace only that
        # known generated link with the frozen-manifest overlay required after main moves.
        data.unlink()
        data.mkdir()
        created = True
    elif data.exists() and not data.is_dir():
        raise RuntimeError(f"Refusing to replace an existing asset path: {data}")
    elif not data.exists():
        data.mkdir()
        created = True

    unexpected = sorted(path for path in data.iterdir() if path.name not in EXPECTED_DATA_ENTRIES)
    if unexpected:
        raise RuntimeError(f"Refusing to use an existing asset path with unexpected entries: {unexpected[0]}")

    frozen_bytes = frozen_manifest.read_bytes()
    manifest = data / "manifest.json"
    if manifest.is_symlink() or (manifest.exists() and not manifest.is_file()):
        raise RuntimeError(f"Refusing to replace an unexpected frozen manifest path: {manifest}")
    if manifest.exists():
        if manifest.read_bytes() != frozen_bytes:
            raise RuntimeError(f"The existing frozen manifest differs from the pilot input: {manifest}")
    else:
        manifest.write_bytes(frozen_bytes)
        created = True

    for name in ("provenance", "releases"):
        target = source / name
        if not target.is_dir() or target.resolve() != target:
            raise RuntimeError(f"The checkout's public/data/{name} directory is missing or linked elsewhere.")
        link = data / name
        if link.is_symlink():
            if link.resolve() != target:
                raise RuntimeError(f"The existing {name} link points elsewhere: {link}")
        elif link.exists():
            raise RuntimeError(f"Refusing to replace an existing {name} path: {link}")
        else:
            link.symlink_to(os.path.relpath(target, data), target_is_directory=True)
            created = True

    return {"assetInput": str(data), "source": str(source), "created": created,
            "inventoryCopied": False, "sourceChanged": False, "deployment": False}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.parse_args()
    repo = Path(__file__).resolve().parents[3]
    print(json.dumps(prepare(repo), indent=2))


if __name__ == "__main__":
    main()

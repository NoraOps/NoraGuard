"""Build a minimal installable .vsix (zip) without vsce/npm."""
from __future__ import annotations

import json
import os
import sys
import zipfile
from pathlib import Path
from xml.sax.saxutils import escape

SKIP_NAMES = {".git", "node_modules", "dist", ".vscode", "__pycache__", ".DS_Store", "sample-app", "test", "agent-transcripts"}
SKIP_SUFFIXES = {".vsix"}


def should_skip(path: Path, root: Path) -> bool:
    rel_parts = path.relative_to(root).parts
    if any(p in SKIP_NAMES for p in rel_parts):
        return True
    if path.suffix.lower() in SKIP_SUFFIXES:
        return True
    if path.name == "package-lock.json":
        return True
    return False


def collect_files(root: Path) -> list[Path]:
    files: list[Path] = []
    for dirpath, dirnames, filenames in os.walk(root):
        dirnames[:] = [d for d in dirnames if d not in SKIP_NAMES]
        for name in filenames:
            p = Path(dirpath) / name
            if should_skip(p, root):
                continue
            files.append(p)
    return files


def content_types_xml(exts: set[str]) -> str:
    defaults = {
        "json": "application/json",
        "vsixmanifest": "text/xml",
        "md": "text/markdown",
        "js": "application/javascript",
        "ts": "application/typescript",
        "txt": "text/plain",
        "css": "text/css",
        "html": "text/html",
        "svg": "image/svg+xml",
        "png": "image/png",
        "jpg": "image/jpeg",
        "jpeg": "image/jpeg",
        "gif": "image/gif",
        "yml": "text/yaml",
        "yaml": "text/yaml",
        "toml": "text/plain",
        "gitignore": "text/plain",
    }
    lines = [
        '<?xml version="1.0" encoding="utf-8"?>',
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">',
    ]
    for ext in sorted(exts | set(defaults)):
        ct = defaults.get(ext, "application/octet-stream")
        lines.append(f'  <Default Extension=".{ext}" ContentType="{ct}"/>')
    lines.append("</Types>")
    return "\n".join(lines) + "\n"


def vsix_manifest(pkg: dict) -> str:
    identity = pkg["name"]
    version = pkg["version"]
    publisher = pkg.get("publisher", "softrail")
    display = escape(pkg.get("displayName", identity))
    desc = escape(pkg.get("description", ""))
    categories = ",".join(pkg.get("categories") or ["Other"])
    engine = escape(str((pkg.get("engines") or {}).get("vscode", "^1.88.0")))
    return f"""<?xml version="1.0" encoding="utf-8"?>
<PackageManifest Version="2.0.0" xmlns="http://schemas.microsoft.com/developer/vsx-schema/2011" xmlns:d="http://schemas.microsoft.com/developer/vsx-schema-design/2011">
  <Metadata>
    <Identity Language="en-US" Id="{escape(identity)}" Version="{escape(version)}" Publisher="{escape(publisher)}" />
    <DisplayName>{display}</DisplayName>
    <Description xml:space="preserve">{desc}</Description>
    <Tags></Tags>
    <Categories>{escape(categories)}</Categories>
    <GalleryFlags>Public</GalleryFlags>
    <Properties>
      <Property Id="Microsoft.VisualStudio.Code.Engine" Value="{engine}" />
      <Property Id="Microsoft.VisualStudio.Code.ExtensionDependencies" Value="" />
      <Property Id="Microsoft.VisualStudio.Code.ExtensionPack" Value="" />
      <Property Id="Microsoft.VisualStudio.Services.GitHubFlavoredMarkdown" Value="true" />
      <Property Id="Microsoft.VisualStudio.Code.ExecutesCode" Value="true" />
    </Properties>
  </Metadata>
  <Installation>
    <InstallationTarget Id="Microsoft.VisualStudio.Code"/>
  </Installation>
  <Dependencies/>
  <Assets>
    <Asset Type="Microsoft.VisualStudio.Code.Manifest" Path="extension/package.json" Addressable="true" />
  </Assets>
</PackageManifest>
"""


def build_vsix(root: Path) -> Path:
    pkg = json.loads((root / "package.json").read_text(encoding="utf-8"))
    out_dir = root / "dist"
    out_dir.mkdir(parents=True, exist_ok=True)
    out = out_dir / f"{pkg['name']}-{pkg['version']}.vsix"

    files = collect_files(root)
    exts: set[str] = set()
    for f in files:
        if f.suffix:
            exts.add(f.suffix.lstrip(".").lower())

    if out.exists():
        out.unlink()

    with zipfile.ZipFile(out, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("[Content_Types].xml", content_types_xml(exts))
        zf.writestr("extension.vsixmanifest", vsix_manifest(pkg))
        for f in files:
            arc = "extension/" + f.relative_to(root).as_posix()
            zf.write(f, arcname=arc)
    return out


def main() -> int:
    root = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else Path.cwd()
    out = build_vsix(root)
    print(out)
    print(f"size={out.stat().st_size}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

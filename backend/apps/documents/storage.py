"""Private file storage. Files live outside any web root under PRIVATE_STORAGE_ROOT with random
names; they are only reachable through the authenticated download view."""
import hashlib
import os
import socket
import struct
import uuid
from pathlib import Path

from django.conf import settings
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from apps.core.models import DivisionSettings

DEFAULT_EXTENSIONS = [
    "pdf", "doc", "docx", "xls", "xlsx", "ppt", "pptx", "odt", "ods", "odp", "rtf", "txt", "csv", "md",
    "png", "jpg", "jpeg", "gif", "webp",
]

MIME = {
    "pdf": "application/pdf",
    "doc": "application/msword",
    "docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "xls": "application/vnd.ms-excel",
    "xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "ppt": "application/vnd.ms-powerpoint",
    "pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    "odt": "application/vnd.oasis.opendocument.text",
    "ods": "application/vnd.oasis.opendocument.spreadsheet",
    "odp": "application/vnd.oasis.opendocument.presentation",
    "rtf": "application/rtf",
    "txt": "text/plain",
    "csv": "text/csv",
    "md": "text/markdown",
    "png": "image/png",
    "jpg": "image/jpeg",
    "jpeg": "image/jpeg",
    "gif": "image/gif",
    "webp": "image/webp",
}

ZIP = b"PK\x03\x04"
OLE = b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1"
SIGNATURES = {
    "pdf": [b"%PDF"],
    "docx": [ZIP], "xlsx": [ZIP], "pptx": [ZIP], "odt": [ZIP], "ods": [ZIP], "odp": [ZIP],
    "doc": [OLE], "xls": [OLE], "ppt": [OLE],
    "png": [b"\x89PNG"],
    "jpg": [b"\xff\xd8\xff"], "jpeg": [b"\xff\xd8\xff"],
    "gif": [b"GIF87a", b"GIF89a"],
    "rtf": [b"{\\rtf"],
}
TEXT_TYPES = {"txt", "csv", "md"}
INLINE_TYPES = {"pdf", "png", "jpg", "jpeg", "gif", "webp", "txt", "csv", "md"}


def root() -> Path:
    path = Path(settings.PRIVATE_STORAGE_ROOT)
    path.mkdir(parents=True, exist_ok=True)
    return path


def extension(name: str) -> str:
    return name.rsplit(".", 1)[-1].lower() if "." in name else ""


def _check_signature(ext, head: bytes):
    if ext in TEXT_TYPES:
        if b"\x00" in head:
            raise ValidationError({"file": "The file does not look like a text document."})
        return
    if ext == "webp":
        if not (head[:4] == b"RIFF" and head[8:12] == b"WEBP"):
            raise ValidationError({"file": "The file content does not match its extension."})
        return
    sigs = SIGNATURES.get(ext)
    if sigs and not any(head.startswith(s) for s in sigs):
        raise ValidationError({"file": "The file content does not match its extension."})


def _clamav_scan(path: Path):
    """Scan with ClamAV (clamd INSTREAM) when CLAMAV_HOST is configured. Returns scan status."""
    if not settings.CLAMAV_HOST:
        return "not_scanned"
    try:
        with socket.create_connection((settings.CLAMAV_HOST, settings.CLAMAV_PORT), timeout=30) as s:
            s.sendall(b"zINSTREAM\0")
            with open(path, "rb") as fh:
                while chunk := fh.read(64 * 1024):
                    s.sendall(struct.pack("!L", len(chunk)) + chunk)
            s.sendall(struct.pack("!L", 0))
            reply = s.recv(4096).decode(errors="ignore")
    except OSError:
        raise ValidationError({"file": "The malware scanner is unavailable. Try again later."})
    if "FOUND" in reply:
        path.unlink(missing_ok=True)
        raise ValidationError({"file": "The file was rejected by the malware scanner."})
    return "clean"


def save_upload(uploaded):
    """Validate and store an uploaded file. Returns dict of DocumentVersion file fields."""
    division = DivisionSettings.load()
    name = os.path.basename(uploaded.name or "file")[:255]
    ext = extension(name)
    allowed = division.allowed_extensions or DEFAULT_EXTENSIONS
    if ext not in allowed:
        raise ValidationError({"file": f"File type .{ext or '?'} is not allowed. Allowed: {', '.join(allowed)}"})
    limit = min(division.max_upload_mb, settings.MAX_UPLOAD_MB_HARD) * 1024 * 1024
    if uploaded.size > limit:
        raise ValidationError({"file": f"File is larger than {limit // (1024 * 1024)} MB."})
    if uploaded.size == 0:
        raise ValidationError({"file": "The file is empty."})
    head = uploaded.read(16)
    uploaded.seek(0)
    _check_signature(ext, head)

    now = timezone.now()
    rel = Path(f"{now:%Y}") / f"{now:%m}" / uuid.uuid4().hex
    dest = root() / rel
    dest.parent.mkdir(parents=True, exist_ok=True)
    digest = hashlib.sha256()
    size = 0
    with open(dest, "wb") as out:
        for chunk in uploaded.chunks():
            digest.update(chunk)
            size += len(chunk)
            out.write(chunk)
    scan = _clamav_scan(dest)
    return {
        "storage_path": rel.as_posix(),
        "original_name": name,
        "size": size,
        "mime_type": MIME.get(ext, "application/octet-stream"),
        "sha256": digest.hexdigest(),
        "scan_status": scan,
    }


def absolute(storage_path: str) -> Path:
    path = (root() / storage_path).resolve()
    if root().resolve() not in path.parents:
        raise ValidationError("Invalid path")
    return path

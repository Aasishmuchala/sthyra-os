"""The Windows credential store, through ctypes (no dependency): where the workstation's Guard keeps the studio's keys.

Each key is a generic credential named `Sthyra OS/<keyId>`, kept for this Windows account on this workstation. The
module imports on any system; the credential store is opened only when a `WindowsCredentialStore` is made, on
Windows. Nothing here runs on the Mac: every call below waits for the workstation.
"""

from __future__ import annotations

import sys
import threading
from typing import Any

from ..errors import GuardError

TARGET_PREFIX = "Sthyra OS/"
USER_NAME = "Sthyra OS"
CRED_TYPE_GENERIC = 1
CRED_PERSIST_LOCAL_MACHINE = 2
ERROR_NOT_FOUND = 1168
# CRED_MAX_CREDENTIAL_BLOB_SIZE: 5 * 512 bytes.
MAX_BLOB_BYTES = 2560


class KeyStoreUnavailable(RuntimeError):
    """The Windows credential store cannot be reached from here."""


def target_name(key_id: str) -> str:
    """The credential's name for a key id."""
    if not isinstance(key_id, str) or not key_id or "/" in key_id or "\x00" in key_id:
        raise ValueError("a key id is plain text without a slash")
    return TARGET_PREFIX + key_id


def _bind() -> Any:
    """The four advapi32 calls with their argument types. Windows only."""
    # [box][win] architecture 11: advapi32's CredWriteW, CredReadW, CredDeleteW and CredFree load and bind with these CREDENTIALW and FILETIME layouts.
    import ctypes
    from ctypes import wintypes

    class FILETIME(ctypes.Structure):
        _fields_ = [("dwLowDateTime", wintypes.DWORD), ("dwHighDateTime", wintypes.DWORD)]

    class CREDENTIALW(ctypes.Structure):
        _fields_ = [
            ("Flags", wintypes.DWORD),
            ("Type", wintypes.DWORD),
            ("TargetName", wintypes.LPWSTR),
            ("Comment", wintypes.LPWSTR),
            ("LastWritten", FILETIME),
            ("CredentialBlobSize", wintypes.DWORD),
            ("CredentialBlob", ctypes.POINTER(ctypes.c_ubyte)),
            ("Persist", wintypes.DWORD),
            ("AttributeCount", wintypes.DWORD),
            ("Attributes", ctypes.c_void_p),
            ("TargetAlias", wintypes.LPWSTR),
            ("UserName", wintypes.LPWSTR),
        ]

    advapi32 = ctypes.WinDLL("advapi32", use_last_error=True)
    pcred = ctypes.POINTER(CREDENTIALW)
    advapi32.CredWriteW.argtypes = [pcred, wintypes.DWORD]
    advapi32.CredWriteW.restype = wintypes.BOOL
    advapi32.CredReadW.argtypes = [wintypes.LPCWSTR, wintypes.DWORD, wintypes.DWORD, ctypes.POINTER(pcred)]
    advapi32.CredReadW.restype = wintypes.BOOL
    advapi32.CredDeleteW.argtypes = [wintypes.LPCWSTR, wintypes.DWORD, wintypes.DWORD]
    advapi32.CredDeleteW.restype = wintypes.BOOL
    advapi32.CredFree.argtypes = [ctypes.c_void_p]
    advapi32.CredFree.restype = None
    return ctypes, CREDENTIALW, pcred, advapi32


class WindowsCredentialStore:
    """The studio's keys in the Windows credential store, one generic credential per key."""

    def __init__(self) -> None:
        if sys.platform != "win32":
            raise KeyStoreUnavailable("The Windows credential store is only on Windows.")
        self._ctypes, self._credential, self._pcred, self._api = _bind()
        self._lock = threading.Lock()

    def store(self, key_id: str, value: str) -> None:
        # [box][win] architecture 11: CredWriteW keeps the key under "Sthyra OS/<keyId>" for this account, across restarts.
        if not isinstance(value, str):
            raise TypeError("a key is text")
        blob = value.encode("utf-8")
        if len(blob) > MAX_BLOB_BYTES:
            raise GuardError("invalid-input", "This key is longer than the Windows credential store holds.")
        ctypes = self._ctypes
        buffer = (ctypes.c_ubyte * max(len(blob), 1)).from_buffer_copy(blob or b"\x00")
        credential = self._credential()
        credential.Type = CRED_TYPE_GENERIC
        credential.TargetName = target_name(key_id)
        credential.CredentialBlobSize = len(blob)
        credential.CredentialBlob = ctypes.cast(buffer, ctypes.POINTER(ctypes.c_ubyte))
        credential.Persist = CRED_PERSIST_LOCAL_MACHINE
        credential.UserName = USER_NAME
        with self._lock:
            if not self._api.CredWriteW(ctypes.byref(credential), 0):
                raise GuardError("invalid-state", f"The Windows credential store did not keep the key (error {ctypes.get_last_error()}).")

    def remove(self, key_id: str) -> None:
        # [box][win] architecture 11: CredDeleteW forgets the key; a key that is not there is not an error.
        ctypes = self._ctypes
        with self._lock:
            if not self._api.CredDeleteW(target_name(key_id), CRED_TYPE_GENERIC, 0):
                error = ctypes.get_last_error()
                if error != ERROR_NOT_FOUND:
                    raise GuardError("invalid-state", f"The Windows credential store did not forget the key (error {error}).")

    def present(self, key_id: str) -> bool:
        return self._read(key_id) is not None

    def read_for_use(self, key_id: str) -> str | None:
        return self._read(key_id)

    def _read(self, key_id: str) -> str | None:
        # [box][win] architecture 11: CredReadW finds the key stored, it reads back byte for byte, and CredFree frees it at once.
        ctypes = self._ctypes
        pointer = self._pcred()
        with self._lock:
            if not self._api.CredReadW(target_name(key_id), CRED_TYPE_GENERIC, 0, ctypes.byref(pointer)):
                error = ctypes.get_last_error()
                if error == ERROR_NOT_FOUND:
                    return None
                raise GuardError("invalid-state", f"The Windows credential store could not be read (error {error}).")
            try:
                credential = pointer.contents
                size = int(credential.CredentialBlobSize)
                blob = ctypes.string_at(credential.CredentialBlob, size) if size else b""
            finally:
                self._api.CredFree(pointer)
        return blob.decode("utf-8")

    def __repr__(self) -> str:
        return "WindowsCredentialStore()"

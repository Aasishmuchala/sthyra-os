"""The key stores (keys/): the protocol, the store in memory, which store a Guard uses, and the Windows credential
store's names. The Windows credential store itself is never opened here: it waits for the workstation."""

from __future__ import annotations

import copy
import pickle
import sys
import threading
from pathlib import Path

import pytest

from sthyra_guard.config import GuardConfig
from sthyra_guard.keys import KeyStore, MemoryKeyStore, default_key_store
from sthyra_guard.keys import windows

# A made-up value, never a real key.
TEST_KEY = "zz-TEST-KEY-not-real-91c4"


def test_the_memory_store_keeps_and_forgets() -> None:
    store = MemoryKeyStore()
    assert isinstance(store, KeyStore)
    assert store.present("key-anthropic") is False
    assert store.read_for_use("key-anthropic") is None
    store.store("key-anthropic", TEST_KEY)
    assert store.present("key-anthropic") is True
    assert store.read_for_use("key-anthropic") == TEST_KEY
    store.store("key-anthropic", "zz-other-not-real")
    assert store.read_for_use("key-anthropic") == "zz-other-not-real"
    store.remove("key-anthropic")
    store.remove("key-anthropic")
    assert store.present("key-anthropic") is False


def test_the_memory_store_takes_text_only() -> None:
    store = MemoryKeyStore()
    with pytest.raises(TypeError):
        store.store("key-anthropic", 123)  # type: ignore[arg-type]
    with pytest.raises(TypeError):
        store.store(None, TEST_KEY)  # type: ignore[arg-type]


def test_the_memory_store_never_shows_a_key() -> None:
    store = MemoryKeyStore()
    store.store("key-anthropic", TEST_KEY)
    assert TEST_KEY not in repr(store) and TEST_KEY not in str(store) and TEST_KEY not in f"{store}"
    assert repr(store) == "MemoryKeyStore(1 stored)"
    # A copy or a pickle carries no key.
    assert copy.deepcopy(store).present("key-anthropic") is False
    assert TEST_KEY.encode() not in pickle.dumps(store)


def test_the_memory_store_is_safe_across_threads() -> None:
    store = MemoryKeyStore()

    def work(n: int) -> None:
        for i in range(200):
            store.store(f"key-{n}-{i}", TEST_KEY)
            assert store.present(f"key-{n}-{i}")
            store.remove(f"key-{n}-{i}")

    threads = [threading.Thread(target=work, args=(n,)) for n in range(4)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()
    assert repr(store) == "MemoryKeyStore(0 stored)"


@pytest.mark.parametrize("mode", ["stand-in", "test", "carrier"])
def test_the_mac_uses_the_memory_store_in_every_mode(tmp_path: Path, contract_dir: Path, mode: str) -> None:
    assert sys.platform != "win32"
    config = GuardConfig(data_dir=tmp_path, mode=mode, contract_dir=contract_dir)  # type: ignore[arg-type]
    assert isinstance(default_key_store(config), MemoryKeyStore)


def test_the_windows_credential_names() -> None:
    assert windows.target_name("key-anthropic") == "Sthyra OS/key-anthropic"
    for bad in ("", "a/b", "a\x00b", None):
        with pytest.raises(ValueError):
            windows.target_name(bad)  # type: ignore[arg-type]


def test_the_windows_credential_store_is_not_opened_off_windows() -> None:
    assert sys.platform != "win32"
    with pytest.raises(windows.KeyStoreUnavailable):
        windows.WindowsCredentialStore()

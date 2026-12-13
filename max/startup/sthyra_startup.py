"""Runs when 3ds Max starts: puts the Sthyra package on Python's path, names the installed Extensions folder, and binds
the Max-side entry points to the open scene."""

import os
import sys

PACKAGE_FOLDER = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
# Installed as in the repository: extensions/ beside max/ (the Guard bundle keeps the same layout).
EXTENSIONS_FOLDER = os.path.join(os.path.dirname(PACKAGE_FOLDER), "extensions")


def start():
    if PACKAGE_FOLDER not in sys.path:
        sys.path.insert(0, PACKAGE_FOLDER)
    from sthyra_max import entry, extension_host
    from sthyra_max.pymxs_scene import PymxsSceneApi

    # [box] Appendix A: the installed Extensions folder is where the workstation's Extensions are, and Max can read it.
    extension_host.configure([EXTENSIONS_FOLDER])

    # [box] 4.4: Max runs this file at startup (from its startup scripts folder) on the installed Max's Python.
    scene = PymxsSceneApi()
    # [box] 6: real Max has no table of known Free Scripts; the Guard sends the code and Max runs it. Until that
    # path is built and proven, the table is empty.
    return entry.bind(scene, {})


start()

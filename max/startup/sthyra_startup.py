"""Runs when 3ds Max starts: puts the Sthyra package on Python's path and binds the Max-side entry points to the open scene."""

import os
import sys

PACKAGE_FOLDER = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def start():
    if PACKAGE_FOLDER not in sys.path:
        sys.path.insert(0, PACKAGE_FOLDER)
    from sthyra_max import entry
    from sthyra_max.pymxs_scene import PymxsSceneApi

    # [box] 4.4: Max runs this file at startup (a startup folder or a macro) on the installed Max's Python.
    scene = PymxsSceneApi()
    # [box] 6: real Max has no table of known Free Scripts; the Guard sends the code and Max runs it. Until that
    # path is built and proven, the table is empty.
    return entry.bind(scene, {})


start()

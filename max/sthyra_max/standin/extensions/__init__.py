"""Stand-ins for the world's six Extensions: MatForge, MaxSlim, MaxOptimizer, MaxRescue, MaxGaffer and MaxDirector.

Each folder holds an extension.json that mirrors the sample Hub's entry and a module with the effects the sample gives
its commands (see _effects.py), so the Guard runs every Extension Command through one path: extension.run in Max.
The Extension host offers these only on the in-memory stand-in scene.
"""

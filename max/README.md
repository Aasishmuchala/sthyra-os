# sthyra-max

The Max-side package of Sthyra OS, and the stand-in for 3ds Max that the Guard drives on the Mac.

- `sthyra_max/entry.py`: the two entry points, `run_action` and `run_free_script`. JSON text in, JSON text out.
- `sthyra_max/actions/`: the Typed Actions. Each registers itself with `@action(name, level)`; nothing else to edit.
- `sthyra_max/scene_api.py`: the `SceneApi` every action works through. `memory_scene.py` is the in-memory scene; the pymxs adapter (T15) is the real one.
- `sthyra_max/standin/`: `StandInMaxLink`, which stands in for the carrier, and `faults` to make it misbehave on purpose.

No dependencies. Runs on Python 3.11 and later (Max embeds its own Python). Run the tests with `uv run --python 3.11 pytest -q`.

The package never imports the Guard.

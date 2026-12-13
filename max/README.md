# sthyra-max

The Max-side package of Sthyra OS, and the stand-in for 3ds Max that the Guard drives on the Mac.

- `sthyra_max/entry.py`: the two entry points, `run_action` and `run_free_script`. JSON text in, JSON text out.
- `sthyra_max/actions/`: the Typed Actions. Each registers itself with `@action(name, level)`; nothing else to edit.
- `sthyra_max/scene_api.py`: the `SceneApi` every action works through. `memory_scene.py` is the in-memory scene;
  `pymxs_scene.py` is the real one, over pymxs inside 3ds Max, tested here against `tests/fake_pymxs`.
- `sthyra_max/extension_host.py`: runs an Extension Command inside 3ds Max with the Extension's manifest, acting on
  the objects the Guard names (it sets the selection to exactly them and puts the artist's selection back after).
- `sthyra_max/standin/`: `StandInMaxLink`, which stands in for the carrier, `faults` to make it misbehave on purpose,
  and `extensions/`, the stand-in's own Extensions (the sample's six).
- `startup/sthyra_startup.py`: the file 3ds Max runs when it starts: it puts this package on Max's Python path,
  points the Extension host at the installed `extensions/` folder (beside `max/`), and binds the entry points to the
  real scene.

No dependencies. Runs on Python 3.11 and later (Max embeds its own Python; 3.11 is assumed until Stage 0 reads the
installed version). The package never imports the Guard.

## Run

```sh
uv run --python 3.11 pytest -q
uv run --python 3.13 pytest -q
```

The stand-in is not started on its own: the Guard runs it in `serve --mode stand-in` and in its tests (see
`guard/README.md`). On the workstation the Guard reaches the real 3ds Max through the carrier instead, and this package
runs inside Max, loaded by `startup/sthyra_startup.py`. What only the workstation can prove (every pymxs call, the
startup file, the undo step) is marked in the code and listed with its line in `docs/stage-0/box-items.md`.

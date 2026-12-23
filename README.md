# frame.world

Play at [legitminh.com/frame.world](https://legitminh.com/frame.world/).

Draw a world, put worlds inside it, and play in it together. The interface is [Keyflow](https://github.com/legitminh/keyflow); every drawing feature lives in the visual.editor engine.

## Run it

```bash
pnpm install && pnpm --dir worker install
```

```bash
pnpm worker:dev
```

```bash
pnpm dev
```

Keyflow and visual.editor are pinned to commits in `package.json` and, by the same commit, in `pnpm-workspace.yaml`. The worker uses the app's copy of the engine, so install the app first. Without the world server the app still works, alone in your own world.

## Check it

`pnpm check` checks types and `pnpm test` the dice and, when it runs, the world server. `pnpm test:browser` plays through the app with several visitors; it needs Playwright's Chromium, or another one named in `CHROMIUM`.

## Playing

| | |
| --- | --- |
| move | `w` `a` `s` `d`, or drag with the right button or two fingers. Hold to speed up |
| forward and back | `q` and `e`, or the wheel. In 2d this zooms |
| select an object | click it, or pick it in the setting pane |
| go into an object | click it again. Escape goes back out |
| move an object | drag it. Anyone who may edit the object can. Everyone sees an arrow from where it was, for at least a second, with the manhattan distance, the true distance and the displacement (right, down) in units |
| put an object behind some art | it shows above the art of its own layer and below the layers over it. Choose its layer in the setting pane |
| snap to the grid | on by default for moved objects, lines and shapes. A square is always one unit, whatever the zoom; inside an object, which is one unit across, it is a tenth. A globe is tiled like a wrapped cube (equal-angle squares), so its squares are about a unit everywhere, poles included. Tap ⌘ (Ctrl elsewhere) or click the magnet to switch it; hold ⌘ for the opposite until you let go |
| lasso | draw around strokes and objects of the layer in use; it takes what is entirely inside. Drag the selection to move it, pull a handle to resize it, or clear it |
| transform | moves, turns and resizes the lasso's selection, or else everything on the layer in use of what you are inside. Click an object to take only that one, and beside it for the whole layer again. Everything goes around the pivot (the orange cross): moving takes it to a grid intersection, turning goes by 45° and resizing makes the upright box around the selection a whole number of squares, however it is turned; without snapping all of them are smooth. The pivot of a selection can be dragged. Strokes alone can also be stretched, by their edges or with ↔ and ↕, which are the selection's own directions from before it was turned. Its actions replace the toolbar: ⎋ puts the tool away and keeps the result, reset goes back to how things were, `h` and `l` turn, round and round, `k` `i` `o` make larger and `j` `u` `y` smaller (all, ↔, ↕), and `w` `a` `s` `d` move. A tap is one step, and the longer a key is held the faster it goes. The movement keys among them are the tool's meanwhile |
| undo and redo | ⌘Z and ⌘⇧Z (Ctrl elsewhere), or their icons. Hold ⌘ to see the shortcuts |
| change an object's parent | select it, then move out or move into in the setting pane, which lists what is directly in the open object |
| draw | pick a tool. Pick it again for its settings, in place of the toolbar. Escape goes back, then puts it away |
| brushes | the four circles. Each has its own color, size, opacity and type (pencil, ink, marker, airbrush and others), the same types as Notework's |
| chat | click the chat line in the toolbar, which shows the latest messages. Enter sends, up and down bring back what you sent before, Escape closes, `@name` pings |
| dice | `/d20`, `/2d6+3`, `/r4.0`, `/r4.1`, `/r6.0`, `/r8.0`, `/r100`. The server rolls; the numbers flicker for a second before they settle |

Keys, theme, name and sign-in are on the home screen, which exiting a world leads to. The gear in a world is its setting pane: it edits the selected object, or the open one, and goes up to its parent or into its children. The world is the outermost object, so its link, file, geometry and background are there too. The world's owner is its god: they decide who may edit the world or one object, export it, or set its geometry.

## How it fits together

- **A world is a flat list of small records** (objects, layers, strokes) and an edit is a list of `put` and `del`. The same edits serve undo, the network and storage. The engine's `docs/architecture.md` describes them.
- **An object is a world.** It never mentions its parent; the record's place in its parent is all that ties them.
- **`worker/`** has one Durable Object per world. It checks permission, orders edits, rolls dice and stores the records; another lists public worlds. Each world is separate, so many worlds do not slow each other down.
- **`src/lib/world/protocol.ts`** is shared by the app and the server: messages, ids and permission rules.
- **`src/lib/world/session.svelte.ts`** is the connection. Edits show at once; the server corrects those it refuses, and edits made while offline are sent on reconnecting.

A world's text file (`.world`) is what export writes and load reads.

Limits: 50 people and 50,000 records in a world. A guest's world is deleted ten minutes after everyone has left. Export permission only hides the button: everyone in a world receives its drawing in order to see it.

See [docs/deploy.md](docs/deploy.md) to put it online and turn on sign-in.

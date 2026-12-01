# Herdr Projects

A [Herdr](https://herdr.app) layout that organizes spaces into projects and shows
only the agents of the projects you selected.

Each new space starts as a separate project, even when multiple spaces share the same working directory. Group related spaces manually, including spaces from different directories or Git worktrees.

## What's inside

| File | What it is |
| --- | --- |
| `layouts/projects.json` | the layout: sidebar with projects, agents and a chrome footer; tabs, pane and status on the right |
| `mods/project-spaces/` | the spaces list grouped into projects |
| `mods/project-agents/` | the agents list, filtered to the spaces of the selected projects |
| `keys.json` | the keys the layout expects |

`project-agents` reads the selection `project-spaces` writes, so the two go together.

## Features

- Drag a space onto a project to move it into that project.
- Shift-click projects to select several at once.
- Right-click a project to merge, rename, manage its spaces, or ungroup it.
- Drag spaces within the list to reorder them.
- See Git branches and repository status alongside spaces.
- The agents list shows only the agents of the selected projects.

## Installation

Clone it anywhere and link the pieces into your Herdr home, so `git pull` updates
them in place:

```sh
git clone https://github.com/poloskov-k/herdr-projects.git ~/dev/herdr-projects

cd ~/.config/herdr-app
ln -s ~/dev/herdr-projects/mods/project-spaces  mods/project-spaces
ln -s ~/dev/herdr-projects/mods/project-agents  mods/project-agents
ln -s ~/dev/herdr-projects/layouts/projects.json layouts/projects.json
ln -s ~/dev/herdr-projects/layouts/projects.svg  layouts/projects.svg
```

Copying the folders instead of linking works as well; then re-copy them after a pull.

Merge `keys.json` into `~/.config/herdr-app/keys.json`, then switch to the layout
with `cmd-shift-l` (`ctrl-shift-l` outside macOS) and pick **projects**.

If any of those names is already taken, back the existing one up first.

## Updating

```sh
git -C ~/dev/herdr-projects pull
```

## Keyboard navigation

`keys.json` binds cycling through the spaces of the selected projects:

```json
"cmd-alt-]": "project-spaces.next",
"cmd-alt-[": "project-spaces.prev"
```

Both commands need the `project-spaces` mod shown in the current layout.

`cmd-\`` is free in a single-window app and makes a handy second binding for
`project-spaces.next`, but macOS keeps it for "Move focus to next window"; turn
that one off in System Settings → Keyboard → Keyboard Shortcuts → Keyboard if the
key never reaches Herdr.

## License

See [LICENSE](LICENSE).

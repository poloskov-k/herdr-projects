# Herdr Projects

A [Herdr](https://herdr.app) mod for organizing spaces into projects.

Each new space starts as a separate project, even when multiple spaces share the same working directory. Group related spaces manually, including spaces from different directories or Git worktrees.

## Features

- Drag a space onto a project to move it into that project.
- Shift-click projects to select several at once.
- Right-click a project to merge, rename, manage its spaces, or ungroup it.
- Drag spaces within the list to reorder them.
- See Git branches and repository status alongside spaces.

## Installation

Clone into your Herdr mods directory:

```sh
git clone https://github.com/poloskov-k/herdr-projects.git \
  ~/.config/herdr-app/mods/project-spaces
```

If that directory already exists, back it up before cloning.

## Updating

```sh
git -C ~/.config/herdr-app/mods/project-spaces pull
```

## License

See [LICENSE](LICENSE).

## Keyboard navigation

To cycle through spaces in the selected projects, set these bindings in
`~/.config/herdr-app/keys.json` under `global`:

```json
"cmd-alt-]": "project-spaces.next",
"cmd-alt-[": "project-spaces.prev"
```

These commands require the project-spaces mod to be shown in the current layout.

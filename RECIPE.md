# Herdr Projects

A window whose sidebar is split in two: your spaces grouped into projects on top,
the agents of the projects you picked below. Selecting a project narrows both
lists, so a window with thirty spaces across five repos shows only the handful you
are working in right now.

![Herdr Projects](preview.png)

## What you see

**Sidebar**, 268px wide, `chrome` background, not resizable by drag below 44px:

- **Brand**, 46px, the shipped `workspace-chrome` mod, draggable window area.
- **Projects + Spaces** (`project-spaces`), weight 1, min 90px:
  - a `Projects` header row, 27px, 11px `dim` text, with a chevron that folds the
    list; folded it reads `Projects · <selected names>`;
  - one 27px row per project, 12px text, name on the left and its space count in
    11px `dim` on the right; the first row is always `All projects`; the selected
    rows carry the `selected` background;
  - a `Spaces` header, 31px, 11.5px `dim`, with a 26px `+` button (`space.new`);
  - the spaces themselves, 30px per row (28px for a worktree under its repo),
    grouped by machine when more than one is known: a colored avatar (the space's
    leading emoji, else its first letter), the name, and after it the repo,
    branch and ahead/behind only where they are not obvious. A space that needs
    you shows `●`, otherwise `·`.
  - Avatar colors come from `shared("space.colors")`, one of
    `ansi6 #22a99a`, `ansi3 #e3814f`, `ansi4 #5b8def`, `ansi5 #8b7cf6`,
    `ansi2 #3fae6a`, `ansi1 #d9649a`, handed out so the least-used color wins.
- **Agents** (`project-agents`), weight 1, min 90px, 1px top border in `border`:
  a 41px `Agents` header with a sort icon on the right, then the agent rows.
- **Footer**, 69px, `workspace-chrome` with `props: { footer: true }`.

**Work area**: a 42px tab strip (`tabs`, draggable window area), the panes with
8px padding and 8px gaps, each pane 10px rounded with a 1px `border` frame that
turns `accent` when focused and a 30px always-visible header (`pane`), and a 28px
status bar (`workspace-status`). A 368px right panel (`files` / `changes`) is in
the layout but starts hidden.

Narrower than 160px the sidebar draws its rail: projects become numbers, spaces
become 32px avatar cells, and a `»` at the bottom of the agents list expands it
back.

## How it behaves

**Projects**

- Click a project to select it; shift-click adds or removes one. An empty
  selection means `All projects`.
- Selecting a project whose spaces are all off-screen selects its first space.
- Opening a new space adds its project to the selection instead of hiding it.
- Drag a space onto a project row to move it there; the row takes an `accent`
  border while hovered.
- Right-click a project for its menu: rename, manage its spaces, merge into
  another project, or ungroup it. The menu and dialogs are the same mod reopened
  with `props: { projectAction: … }` (popup 270px, dialogs 620px).
- A project's tooltip lists every space in it, one `machine · folder · id` per line.
- The selection lives in `shared("project-filter.selected")`, the groups in
  `shared("project-filter.groups")`, the resulting space ids in
  `shared("project-filter.visible")`, and the fold in `shared("project-filter.folded")`.

**Spaces**

- Click to switch, drag to reorder, right-click for the shipped space menu.
- Git for the places on screen is refreshed when it could have changed: a new
  space, a `cd`, a finished command or agent turn, a machine coming back, a watched
  folder changing, and at most once a minute per place while the window is in front;
  six places at a time, so a few hundred spaces do not exhaust open files.
- The active space is always scrolled into view, including when the list shrinks.
- `project-spaces.next` / `project-spaces.prev` move to the next or previous space
  **within the selected projects**, in `spaces()` order, wrapping at both ends.

**Agents**

- The list shows only agents whose space is in `shared("project-filter.visible")`;
  an empty selection shows everything.
- Status: working is a 12px spinner in `working` turning once per 900ms; blocked
  is a `Needs you` pill, 18px tall, 5px rounded, `blocked` text on `blocked+26`
  background (a 14px `!` square on the rail); done is a 7px dot in the space's
  color; idle is a 7px ring, 1.5px border in `idle`.
- Two sorts, through the icon in the header (popup 200x140): **Priority** ranks
  blocked > done > working > idle, then by how long that state has held;
  **Grouped by space** keeps the spaces' order with `Needs you` / `Done` /
  `Working` / `Idle` section headers that fold.
- A sub-agent without a pane borrows its parent's row: its `error` counts as
  blocked and its `done` as idle, so only the parent's `done` is news.
- Click a row to focus its pane; a sub-agent without a pane is peeked
  (`terminal.peek`) instead. Click the pin to keep one at the top.

## Built from

`layouts/projects.json`: `root` is a row of `sidebar` (column: `brand` 46px block,
`sidebar-lists` column of the `spaces` and `agents` blocks, `sidebar-footer` 69px
block) and `work` (column: `tabs` 42px block, `work-body` row of `main` and the
hidden `panel`, `status` 28px block). `titlebar: "none"`, traffic lights at
`[12, 16]`, `background: "canvas"`, `terminal_padding: [14, 12]`,
`preview: "layouts/projects.svg"`.

Shipped mods used as they are: `workspace-chrome` (twice: brand and footer),
`tabs`, `pane`, `files`, `changes`, `workspace-status`, plus `menu` (the space
popup) and `machine-add`. Their art is reused by path, e.g.
`mods/workspace-chrome/chevron-down.svg`, `plus.svg`, `spinner.svg`,
`clock.svg`, `layers.svg`.

`mods/project-spaces/` is the shipped `spaces` mod with projects added:
`projects.js` holds the pure part (`collectProjects`, `migrateGroups`,
`saveGroup`, `selectedKeys`, `toggleProject`, `projectSpaces`, `adjacentSpace`,
`spaceName`), `main.js` the view, the project chooser, the drag targets and the
`ProjectEditor` overlay. It calls `spaces`, `machines`, `panes`, `run`,
`openOverlay`, `closeOverlay`, `props`, `exec`, `hc`, `theme`, `shared`,
`setShared`, `watchFolder`, `window`, `layout`, `checking`, `nextCommand`, and the
commands `space.select`, `space.new`, `space.move`, `app.settings`,
`layout.resize`. It runs `git` through `exec` for branch and ahead/behind, and
`hc machine ls --json` for the machine list.

`mods/project-agents/` is the shipped `agents` mod with one change that matters:
the list is filtered by `shared("project-filter.visible")`. It calls `agents`,
`terminals`, `panes`, `focused`, `spaces`, `run`, `theme`, `shared`, `setShared`,
`setAgentOrder`, `openOverlay`, `closeOverlay`, `props`, `window`, `layout`,
`readTextFile`, `appHome`, and the commands `pane.focus`, `terminal.pin`,
`terminal.peek`, `layout.resize`. Timestamps live in `localStorage`, migrated once
from `data/agents/store.json`.

`keys.json` binds `cmd-alt-]` and `cmd-alt-[` to `project-spaces.next` / `.prev`.

## Watch out

- The two mods are one piece: `project-agents` only filters because
  `project-spaces` writes `project-filter.visible`. Installing one alone leaves
  the other at its shipped behavior.
- Both mods carry their own copy of `gpui-kit.d.ts`; it is only there for the
  editor, the runtime does not read it.
- Membership follows space ids, not folders. An old `folders`-based group is
  migrated on read (`migrateGroups`) and written back; a group whose spaces are
  all closed disappears.
- A project name is derived from the space's current folder, so a project with no
  custom group renames itself when its terminal changes directory.
- `cmd-\`` as a second binding for `project-spaces.next` collides with the macOS
  "Move focus to next window" shortcut; it works because Herdr has one window, but
  the system may swallow it.
- The agents list stays empty for agents that do not report status, including
  older versions and agents inside tmux. It says so in place of the list.
- `herdr-app check` of `project-agents` warns that a reload strands background
  tasks (`cx.timer.every`); it is the shipped mod's own warning, not a build error.

## Done when

- `herdr-app check mods/project-spaces` and `herdr-app check mods/project-agents`
  both pass.
- `herdr-app do layout.switch --name projects` leaves `herdr-app status` with
  `"layout": "projects"` and `"errors": []`.
- `herdr-app do project-spaces.next` changes `"space"` in `herdr-app status`, and
  repeating it as many times as the selection has spaces comes back to where it
  started.
- Selecting one project in the sidebar leaves the agents list showing only that
  project's agents, and `shared("project-filter.visible")` holds exactly its space ids.
- Dragging a space onto another project row moves it, and the move survives a
  restart of the window.

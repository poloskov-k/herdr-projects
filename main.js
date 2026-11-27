// Workspace spaces: stable colored avatars, one project per space,
// grouped by machine when more than one is known. After a space's name, the repo
// its first terminal is in now, only where unusual: branch, ahead/behind. Agent state lives in the agents list, not here. Click to
// switch, right-click for its menu, drag to reorder.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, ScrollHandle, InputState, Input } from "gpui-base";
import { spaces, machines, panes, run, openOverlay, exec, hc, theme, shared, setShared, watchFolder, window, layout, props, closeOverlay, checking, nextCommand } from "herdr";

import { spaceKey, spaceName, migrateGroups, collectProjects, saveGroup, selectedKeys, toggleProject, projectSpaces, adjacentSpace } from "./projects.js";

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

// The sidebar's rail goes by its width, not a flag: dragging its edge narrows it too.
const narrow = () => (find(layout(), "sidebar")?.size?.px ?? Infinity) < 160;

// Where a space is now: its first terminal's live folder, else where it was made.
// `ps`: panes(), read once by the caller (each read copies every pane).
function place(s, ps) {
  const tabs = new Set((s.tabs ?? []).map((c) => c.id));
  return ps.find((p) => tabs.has(p.tab) && p.cwd)?.cwd || s.folder;
}
const rowHeight = ({ tree }) => (tree ? 28 : 30);
const RAIL_CELL = 32;
// A space's name and its git tail never shrink below this, so a short one ("api")
// stays readable instead of turning into an ellipsis next to a long branch.
const SIDE_MIN = 48;
const railCell = (el) => h_flex().flex_none().justify_center().child(el);
const where = (s, ps) => JSON.stringify([s.machine ?? null, place(s, ps)]);
const base = (path) => path.replace(/\/+$/, "").split("/").pop();
// A repo's name from its git folder: the folder holding .git, a bare repo's own
// name, or the folder holding a hidden bare repo (<project>/.bare).
const repoName = (common) => {
  if (common.endsWith("/.git")) return base(common.slice(0, -5));
  const own = base(common);
  return own === ".bare" ? base(common.slice(0, -own.length - 1)) : own.replace(/\.git$/, "");
};
// Changes made outside Herdr (an editor's save, a commit in another app): looked
// for this often, in repos the list shows, while the window is in front.
const FALLBACK = 60000;
// Places looked at together (two git runs each). All at once, a few hundred spaces
// run out of the app's open files (256 when started from the Dock on macOS) or
// past a machine core's 16 running execs, and those spaces wait for FALLBACK.
const AT_ONCE = 6;

// Both runs, finished: a place isn't done while one of its runs still holds a slot.
async function both(a, b) {
  const done = await Promise.allSettled([a, b]);
  const failed = done.find((d) => d.status === "rejected");
  if (failed) throw failed.reason;
  return done.map((d) => d.value);
}

// What a stored color name looks like on an avatar (the same in every mod
// that draws space avatars): one strong color per hue, light and dark alike.
const MARK = { ansi6: "#22a99a", ansi3: "#e3814f", ansi4: "#5b8def", ansi5: "#8b7cf6", ansi2: "#3fae6a", ansi1: "#d9649a" };

// Keep the whole leading emoji in the avatar (same rule in spaces and picker).
// Newer pictographs such as 🖥 may be drawn as emoji without VS16. A trailing
// selector, modifier or joiner can signal that we matched only part of a glyph.
const EMOJI = /^(?:[#*0-9]\uFE0F?\u20E3|\p{Regional_Indicator}{2}|(?:\p{Emoji_Presentation}|(?=[\u{1F000}-\u{1FFFF}])\p{Extended_Pictographic}|\p{Extended_Pictographic}(?=\uFE0F)|\p{Emoji_Modifier_Base}(?=\p{Emoji_Modifier}))\uFE0F?[\p{Emoji_Modifier}\u{E0020}-\u{E007F}]*(?:\u200D\p{Extended_Pictographic}\uFE0F?\p{Emoji_Modifier}?)*)(?![\p{Grapheme_Extend}\p{Emoji_Modifier}\u200D])/u;
function spaceAvatar(name) {
  return EMOJI.exec(name)?.[0] ?? ([...name][0]?.toUpperCase() ?? "?");
}

// A space speaks up only when something in it needs you.
export function glyph(status) {
  return status === "blocked" || status === "done" ? "●" : "·";
}

export function tone(t, status) {
  return t[status] ?? t.unknown;
}

export default class Spaces extends View {
  init(_props, cx) {
    _props ??= props() ?? {};
    if (_props?.projectAction) {
      this.editor = new ProjectEditor(_props);
      return;
    }
    this.knownSpaces = new Set(spaces().map(s => s.id));
    this.git = {}; // where() -> { name, branch, ahead, behind, repo, linked }, null: not a repo
    this.checked = {}; // where() -> when it was last looked at
    this.unsure = new Set(); // where()s git couldn't answer for (a machine away)
    this.pending = new Set(); // where()s to look at next
    this.busy = {}; // pane -> an agent working or a program in front of its shell
    this.ready = {}; // machine -> its layout was readable at the last look
    this.at = {}; // space -> its where() at the last look
    this.watching = new Map(); // local repos' pending folder watches
    // Spaces made while this runs wait (at most a moment) for their git, so a
    // worktree appears under its repo instead of jumping there.
    this.shown = new Set(spaces().map((s) => s.id));
    this.born = {};
    this.pressed = null;
    this.over = null;
    this.dragging = false;
    this.dropTarget = null;
    this.scroll = ScrollHandle.new(); // the list's position: the active space is brought into view through it
    this.activeAt = -1; // the active space's place among the list's children (headers and rows), -1 when not drawn
    this.machines = [];
    try {
      this.reconnecting = JSON.parse(localStorage.getItem("machines.reconnecting") ?? "{}");
      if (!this.reconnecting || typeof this.reconnecting !== "object" || Array.isArray(this.reconnecting)) this.reconnecting = {};
      for (const state of Object.values(this.reconnecting)) state.busy = false;
    } catch { this.reconnecting = {}; }
    try { this.folded = new Set(JSON.parse(localStorage.getItem("machines.folded") ?? "[]")); } catch { this.folded = new Set(); }
    if (checking()) return;
    cx.spawn(async cx => {
      for (;;) {
        const command = await nextCommand();
        if (command === "next" || command === "prev") {
          const sp = spaces();
          const projects = collectProjects(sp, migrateGroups(shared("project-filter.groups") ?? [], sp));
          const selected = selectedKeys(shared("project-filter.selected")).filter(key => projects.has(key));
          const id = adjacentSpace(sp, projectSpaces(projects, selected), command === "next" ? 1 : -1);
          if (id !== null) run("space.select", { id });
        }
        cx.notify();
      }
    });
    this.refreshMachines(cx);
    cx.timer.every(15000, cx => this.refreshMachines(cx));
    // Refresh only when the refs could have changed (see `due`).
    cx.timer.every(250, (cx) => this.checkNew(cx));
  }

  checkNew(cx) {
    const now = Date.now();
    const sp = spaces();
    for (const s of sp) if (!this.shown.has(s.id)) this.born[s.id] ??= now;
    const due = this.due(now, sp, panes());
    if (due.size) this.refreshGit(due, cx);
    if (sp.some((s) => !this.shown.has(s.id)) || this.orderingDue(now)) cx.notify();
  }

  // Places whose git could have changed: new ones (a new space, a cd), where a
  // command or an agent's turn just ended (a checkout, a commit, edits), those on
  // a machine that is back, and repos in view whose fallback is due.
  due(now, sp, ps) {
    // Moved there: what it knew of that place may be old.
    const at = {};
    for (const s of sp) at[s.id] = where(s, ps);
    const keys = new Set(Object.values(at).filter((k) => JSON.parse(k)[1]));
    for (const k of Object.keys(this.git)) if (!keys.has(k)) {
      delete this.git[k];
      delete this.checked[k];
      this.unsure.delete(k);
    }
    const repos = new Set(Object.values(this.git).filter(Boolean).map((g) => g.repo));
    for (const [repo, pending] of this.watching) if (!repos.has(JSON.stringify([null, repo]))) {
      this.watching.delete(repo);
      pending.cancel();
    }
    const due = new Set([...keys].filter((k) => !(k in this.git)));
    for (const [id, k] of Object.entries(at)) if (this.at[id] && this.at[id] !== k && keys.has(k)) due.add(k);
    this.at = at;
    const spaceOf = {};
    for (const s of sp) for (const t of s.tabs ?? []) spaceOf[t.id] = s;
    const busy = {};
    for (const p of ps) {
      if (!p.terminal || !spaceOf[p.tab]) continue;
      busy[p.pane] = p.status === "working" || !(p.program?.shell || p.program?.agent);
      if (this.busy[p.pane] && !busy[p.pane]) this.sameRepo(at[spaceOf[p.tab].id], keys).forEach((k) => due.add(k));
    }
    this.busy = busy;
    for (const m of machines()) {
      const ready = m.layout === "ready";
      if (ready && this.ready[m.name] === false) for (const k of keys) if (JSON.parse(k)[0] === m.name) due.add(k);
      this.ready[m.name] = ready;
    }
    if (window().active) {
      for (const k of keys) {
        const asks = this.git[k] || this.unsure.has(k);
        if (asks && !this.folded.has(JSON.parse(k)[0]) && now - (this.checked[k] ?? 0) > FALLBACK) due.add(k);
      }
    }
    return due;
  }

  // `key` and the other places in its repo (a commit there moves their ahead/behind).
  sameRepo(key, keys) {
    const repo = this.git[key]?.repo;
    return [key, ...(repo ? [...keys].filter((k) => this.git[k]?.repo === repo) : [])];
  }

  refreshMachines(cx) {
    cx.spawn(async cx => {
      try { const r = await hc(["machine", "ls", "--json"]); if (r.code === 0) this.machines = (JSON.parse(r.stdout).machines ?? []).filter((m) => !m.temporary); } catch {}
      cx.notify();
    });
  }

  rebuilt(machine) {
    return machine?.state === "unreachable" && /^a different core answers there \("[^"]+"\)$/.test(machine.why ?? "");
  }

  reconnect(machine, cx) {
    const name = machine.name;
    if (this.reconnecting[name]?.busy) return;
    const state = this.reconnecting[name] ??= { machine, removed: false };
    state.busy = true;
    state.error = null;
    localStorage.setItem("machines.reconnecting", JSON.stringify(this.reconnecting));
    cx.notify();
    cx.spawn(async cx => {
      try {
        const ask = async args => {
          const r = await hc([...args, "--json"]);
          if (r.code !== 0) {
            let error;
            try { error = JSON.parse(r.stdout || r.stderr).error?.message; } catch {}
            throw new Error(error || r.stderr || r.stdout || "Couldn't connect.");
          }
        };
        if (!state.removed) {
          await ask(["machine", "rm", name]);
          state.removed = true;
          localStorage.setItem("machines.reconnecting", JSON.stringify(this.reconnecting));
        }
        const args = ["machine", "add"];
        if (machine.via) args.push("--via", machine.target);
        else args.push(machine.target);
        args.push("--name", name);
        if (machine.session) args.push("--session", machine.session);
        if (machine.temporary) args.push("--temp");
        await ask(args);
        this.folded.delete(name);
        localStorage.setItem("machines.folded", JSON.stringify([...this.folded]));
        delete this.reconnecting[name];
      } catch (e) {
        state.error = String(e.message ?? e);
        state.busy = false;
      }
      localStorage.setItem("machines.reconnecting", JSON.stringify(this.reconnecting));
      this.refreshMachines(cx);
      cx.notify();
    });
  }

  // One look at a time, each place once however often it was asked for meanwhile.
  refreshGit(keys, cx) {
    for (const k of keys) this.pending.add(k);
    if (this.refreshing) return;
    this.refreshing = true;
    cx.spawn(async (cx) => {
      while (this.pending.size) {
        const keys = [...this.pending];
        this.pending.clear();
        let next = 0;
        await Promise.all(Array.from({ length: Math.min(AT_ONCE, keys.length) }, async () => {
          while (next < keys.length) await this.check(keys[next++], cx);
        }));
      }
      this.refreshing = false;
      cx.notify();
    });
  }

  // One place's git: branch, ahead/behind, its repo.
  async check(key, cx) {
    const [on, cwd] = JSON.parse(key);
    this.checked[key] = Date.now();
    this.unsure.delete(key);
    try {
      // Ref-only reads avoid scanning the worktree or waking its index watch.
      // Two reads: a folder name may itself contain a newline.
      const [r, common] = await both(
        exec("git", ["rev-parse", "--path-format=absolute", "--show-toplevel"], { cwd, on }),
        exec("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd, on }),
      );
      if (r.code !== 0 || common.code !== 0) {
        // Only git's own "no" is remembered as no repo; anything else is asked again.
        if (!/not a git repository/i.test(r.code !== 0 ? r.stderr : common.stderr)) {
          this.unsure.add(key);
          this.git[key] ??= null;
        } else this.git[key] = null;
        return;
      }
      // The repo's own .git folder names it; a worktree's top differs from it.
      const top = r.stdout.replace(/\n$/, ""), repo = common.stdout.replace(/\n$/, "");
      const [branch, counts] = await both(
        exec("git", ["symbolic-ref", "-q", "HEAD"], { cwd, on }),
        exec("git", ["rev-list", "--left-right", "--count", "HEAD...@{upstream}"], { cwd, on }),
      );
      const name = repoName(repo);
      const [ahead, behind] = counts.code === 0 ? counts.stdout.trim().split(/\s+/).map(Number) : [0, 0];
      const info = { name, branch: branch.code === 0 ? branch.stdout.trim().replace(/^refs\/heads\//, "") : "(detached)", ahead, behind, repo: JSON.stringify([on, repo]), linked: repo !== `${top}/.git` };
      this.git[key] = info;
      if (!on) this.watch(repo, cx);
    } catch {
      // Couldn't ask (the machine is away): keep what it showed, look again later.
      this.git[key] ??= null;
      this.unsure.add(key);
    }
  }

  watch(repo, cx) {
    if (this.watching.has(repo)) return;
    const pending = watchFolder(repo);
    this.watching.set(repo, pending);
    cx.spawn(async (cx) => {
      let current = pending;
      try {
        for (;;) {
          await current;
          if (this.watching.get(repo) !== current) return;
          const mine = JSON.stringify([null, repo]);
          const keys = Object.keys(this.git).filter((k) => this.git[k]?.repo === mine);
          if (!keys.length) break;
          this.refreshGit(keys, cx);
          current = watchFolder(repo);
          this.watching.set(repo, current);
        }
      } catch {}
      if (this.watching.get(repo) === current) this.watching.delete(repo);
    });
  }

  menu(w) {
    // A popup is as tall as its items; height is only the most.
    openOverlay({ mod: "menu", kind: "popup", width: 200, height: 260, props: { tab: "space", target: { id: w.id } } });
  }

  // Keep the user's ordering; project membership does not rearrange spaces.
  ordered() {
    const ps = panes();
    return spaces().map((w, i) => ({ w, i, g: this.git[where(w, ps)] ?? null, tree: null }));
  }

  grouped(t, collapsed) {
    const rows = this.ordered().filter(r => !this.visibleProjects || this.visibleProjects.has(r.w.id));
    const draw = (r) => (collapsed ? this.compact(r, t) : this.row(r, t));
    // Where the active space's row lands among the children this returns: the list scrolls by its direct
    // children, and machine headers, login notes and loading rows count too.
    this.activeAt = -1;
    let before = 0;
    const remote = [...new Set([...rows.map(r => r.w.machine).filter(Boolean), ...this.machines.map(m => m.name), ...Object.keys(this.reconnecting)])].sort();
    const loading = m => {
      const layout = machines().find(k => k.name === m)?.layout;
      return layout === "loading" || (!layout && this.machines.some(k => k.name === m && k.state === "connected"))
        || spaces().some(s => (s.machine ?? null) === m && !this.shown.has(s.id));
    };
    const loadingRow = m => h_flex().id(`machine-loading-${m ?? "local"}`).h(28).flex_none().px(collapsed ? 0 : 8).items_center().when(collapsed, el => el.justify_center()).text_size(12).text_color(t.dim).child(collapsed ? "…" : "Loading…");
    if (!remote.length) {
      if (loading(null) && !rows.length) return [loadingRow(null)];
      this.activeAt = rows.findIndex(r => r.w.active);
      return rows.map(draw);
    }
    const machineNames = [null, ...remote];
    return machineNames.flatMap((m) => {
      const mine = rows.filter((r) => (r.w.machine ?? null) === m);
      const repair = this.reconnecting[m];
      const machine = this.machines.find(k => k.name === m) ?? repair?.machine;
      const connected = !m || machine?.state === "connected";
      const rebuilt = this.rebuilt(machine) || !!repair;
      const login = machine?.state === "needs_login" ? `hc machine login ${m}` : null;
      const folded = this.folded.has(m);
      const icon = svg(`mods/workspace-chrome/${m ? "server" : "monitor"}.svg`).size(13).flex_none();
      const badge = div().absolute().right(-3).bottom(-2).size(6).rounded(3).border_1().border_color(t.chrome).bg(connected ? t.ansi2 : t.dim);
      const head = h_flex().id(`machine-${m ?? "local"}`).h(26).flex_none().px(collapsed ? 0 : 8).gap(7).items_center().text_size(11).text_color(t.dim)
        .when(collapsed, el => el.mt(4).w(RAIL_CELL).justify_center().rounded(6).tooltip(login ? `${m} needs a login: run ${login}. Click for Copy.` : m ? `${m} · ${connected ? "connected" : (machine?.state ?? "asleep").replace(/_/g, " ")}` : "This computer"))
        .cursor_pointer().hover(s => s.bg(t.hover))
        .on_click((_e, cx) => {
          if (collapsed && login) { run("app.settings", { section: "machines" }); return; }
          folded ? this.folded.delete(m) : this.folded.add(m);
          localStorage.setItem("machines.folded", JSON.stringify([...this.folded]));
          cx.notify();
        })
        .when(machine?.keeps_running_after_logout === false, el => el.child(div().id(`machine-logout-${m}`)
          .flex_none().text_color(t.blocked).tooltip("Agents stop when you disconnect. Click for the fix.")
          .on_click((_e, cx) => { cx.stop_propagation(); openOverlay({ mod: "machine-add", kind: "dialog", width: 560 }); }).child("⚠")))
        .when(!collapsed, el => el.child(icon))
        .when(collapsed, el => el.child(div().relative().flex_none().child(icon).when(Boolean(m), el => el.child(badge))))
        .when(!collapsed, el => el.child(div().flex_1().truncate().child(m ?? "This computer"))
          .when(!connected && !rebuilt && !login, el => el.child(div().flex_none().child((machine?.state ?? "asleep").replace(/_/g, " "))))
          .when(rebuilt, el => el.child(h_flex().flex_none().gap(3).items_center()
            .child(div().max_w(140).truncate().child(repair?.error || "rebuilt ·"))
            .child(div().id(`machine-connect-${m}`).text_color(repair?.error ? t.blocked : t.muted)
              .hover(s => s.text_color(t.foreground))
              .tooltip(repair?.error || "This machine was rebuilt or replaced. Click to connect to the new one.")
              .on_click((_e, cx) => { cx.stop_propagation(); this.reconnect(machine, cx); })
              .child(repair?.busy ? "Connecting…" : "Connect"))))
          .when(connected, el => el.child(div().id(`machine-add-${m ?? "local"}`).flex_none().px(4).rounded(4).hover(s => s.bg(t.hover).text_color(t.foreground))
            .on_click((_e, cx) => { cx.stop_propagation(); run("space.new", { machine: m ?? "" }); }).child("+")))
          .child(div().size(6).rounded(3).flex_none().bg(connected ? t.ansi2 : t.dim))
          .child(svg(`mods/workspace-chrome/chevron-${folded ? "right" : "down"}.svg`).size(11).flex_none()));
      const empty = h_flex().id(`machine-new-${m ?? "local"}`).h(28).flex_none().px(collapsed ? 0 : 8).gap(7).items_center().rounded(7)
        .text_size(12).text_color(t.dim).hover(s => s.bg(t.hover).text_color(t.foreground))
        .on_click(() => run("space.new", { machine: m ?? "" }))
        .when(collapsed, el => el.w(RAIL_CELL).rounded(6).justify_center().tooltip(`New space on ${m ?? "this computer"}`)
          .child(h_flex().size(18).rounded(5).border_1().border_color(t.dim).items_center().justify_center()
            .child(svg("mods/workspace-chrome/plus.svg").size(10))))
        .when(!collapsed, el => el.child(svg("mods/workspace-chrome/plus.svg").size(12)).child("New space there"));
      if (!collapsed && rebuilt) { before += 1; return [head]; }
      const cell = collapsed ? railCell : (el) => el;
      const guidance = !collapsed && login ? [v_flex().px(8).pb(6).gap(3).flex_none()
        .child(div().text_size(11).text_color(t.blocked).child("needs a login: run"))
        .child(h_flex().gap(5).items_center()
          .child(div().flex_1().min_w(0).truncate().tooltip(login).text_size(11).text_color(t.muted).child(login))
          .child(div().id(`machine-login-copy-${m}`).flex_none().px(5).py(2).rounded(4)
            .text_size(11).text_color(t.foreground).bg(t.raised).cursor_pointer().hover(s => s.bg(t.hover))
            .on_click((_e, cx) => { cx.stop_propagation(); cx.write_to_clipboard(login); this.copiedLogin = login; cx.notify(); })
            .child(this.copiedLogin === login ? "Copied" : "Copy")))] : [];
      const items = [cell(head), ...guidance, ...(folded ? [] : mine.length ? mine.map(draw) : [loading(m) ? loadingRow(m) : cell(empty)])];
      const first = folded ? -1 : mine.findIndex(r => r.w.active);
      if (first >= 0) this.activeAt = before + 1 + guidance.length + first;
      before += items.length;
      return items;
    });
  }

  // Only what's unusual, after the name: "herdr \u00b7 spike \u21912 \u21931". The repo or
  // branch goes when the name already says it (a worktree is named after its branch),
  // and master/main go: nearly every space is on one. When the row is full, it
  // and the name both start from their text's width and give way in proportion.
  gitTail(g, tree, name, t) {
    const raw = g.branch ?? "detached";
    const fullName = name.toLowerCase();
    const emoji = EMOJI.exec(name)?.[0];
    const label = emoji ? name.slice(emoji.length).trim().toLowerCase() : fullName;
    const same = (a) => {
      const text = a.toLowerCase();
      return text === fullName || text === label;
    };
    const branch = same(raw) || raw === "master" || raw === "main" ? "" : raw;
    const repo = tree || same(g.name) ? "" : g.name;
    const where = [repo, branch].filter(Boolean).join(" \u00b7 ");
    return h_flex()
      .flex_auto()
      .min_w(where ? SIDE_MIN : 0)
      .gap(5)
      .justify_end()
      .items_center()
      .text_size(11.5)
      .text_color(t.dim)
      .when(Boolean(where), (el) => el.child(div().min_w(0).truncate().child(where)))
      .when(g.ahead > 0, (el) => el.child(div().flex_none().text_color(t.ansi2).child(`\u2191${g.ahead}`)))
      .when(g.behind > 0, (el) => el.child(div().flex_none().text_color(t.ansi1).child(`\u2193${g.behind}`)));
  }

  startDrag(w, e, cx) {
    this.pressed = w.id;
    this.over = w.id;
    this.dragStart = e.position;
    this.dragging = false;
    this.dropTarget = { kind: "space", id: w.id, machine: w.machine, bounds: e.bounds };
    cx.notify();
  }

  contains(bounds, point) {
    return bounds && point.x >= bounds.x && point.x <= bounds.x + bounds.width
      && point.y >= bounds.y && point.y <= bounds.y + bounds.height;
  }

  dragMove(e, cx) {
    if (this.pressed === null) return;
    if (e.pressed_button !== "left") { this.resetDrag(cx); return; }
    let changed = false;
    if (!this.dragging && Math.hypot(e.position.x - this.dragStart.x, e.position.y - this.dragStart.y) >= 5) {
      this.dragging = true;
      changed = true;
    }
    if (this.dropTarget && !this.contains(this.dropTarget.bounds, e.position)) {
      this.dropTarget = null;
      this.over = null;
      changed = true;
    }
    if (changed) cx.notify();
  }

  dragOver(target, e, cx) {
    if (this.pressed === null || e.pressed_button !== "left") return;
    const source = spaces().find(s => s.id === this.pressed);
    if (target.kind === "space" && (source?.machine ?? null) !== (target.machine ?? null)) return;
    const changed = this.dropTarget?.id !== target.id || this.dropTarget?.kind !== target.kind;
    this.dropTarget = target;
    this.over = target.kind === "space" ? target.id : null;
    if (changed) cx.notify();
  }

  resetDrag(cx) {
    this.pressed = null;
    this.over = null;
    this.dragging = false;
    this.dropTarget = null;
    cx.notify();
  }

  finishDrag(e, cx) {
    if (this.pressed === null) return;
    const from = this.pressed, target = this.dropTarget, dragged = this.dragging;
    this.suppressProjectClick = dragged;
    this.resetDrag(cx);
    if (!target || !this.contains(target.bounds, e.position)) return;
    if (dragged && target.kind === "project") {
      const sp = spaces(), groups = migrateGroups(shared("project-filter.groups") ?? [], sp);
      const projects = collectProjects(sp, groups, s => place(s, panes()));
      const into = projects.get(target.id);
      if (!into || into.spaces.includes(from) || !sp.some(s => s.id === from)) return;
      const key = into.custom ? into.key : `project:${Date.now()}:${Math.random().toString(36).slice(2)}`;
      setShared("project-filter.groups", saveGroup(groups, { key, name: into.name, spaces: [...into.spaces, from] }));
      setShared("project-filter.selected", [key]);
    } else if (target.kind === "space") {
      if (!dragged && target.id === from) run("space.select", { id: from });
      else if (dragged && target.id !== from) {
        const index = spaces().findIndex(s => s.id === target.id);
        if (index !== -1) run("space.move", { id: from, index: index + 1 });
      }
    }
  }

  row({ w, i, g, tree }, t) {
    const on = w.active;
    const fromIndex = this.pressed === null ? -1 : spaces().findIndex(s => s.id === this.pressed);
    const colors = shared("space.colors") ?? {};
    const color = colors[w.id] ?? "ansi6";
    const fill = color.startsWith("#") ? color : (MARK[color] ?? t[color]);
    return v_flex()
      .relative()
      .id(`space-${w.id}`)
      .px(8)
      .h(rowHeight({ tree }))
      .flex_none()
      .justify_center()
      .rounded(8)
      .when(on, (el) => el.bg(t.selected))
      .when(!on, (el) => el.hover((s) => s.bg(t.hover)))
      .when(this.dragging && this.pressed === w.id && this.over !== w.id, (el) => el.opacity(0.5))
      .when(this.dragging && this.pressed !== null && this.over === w.id && this.pressed !== w.id, (el) => el.child(
        div().absolute().left(0).right(0).h(2).bg(t.accent)
          .when(fromIndex < i, line => line.bottom(0))
          .when(fromIndex > i, line => line.top(0)),
      ))
      .on_mouse_down("left", (e, cx) => this.startDrag(w, e, cx))
      .on_mouse_move((e, cx) => this.dragOver({ kind: "space", id: w.id, machine: w.machine, bounds: e.bounds }, e, cx))
      .on_mouse_down("right", () => this.menu(w))
      .child(
        h_flex()
          .gap(9)
          .items_center()
          .when(Boolean(tree), el => el.pl(22).child(svg("mods/workspace-chrome/branch.svg").size(13).flex_none().text_color(t.dim)))
          .when(!tree, el => el.child(h_flex().size(18).flex_none().rounded(5).bg(fill).items_center().justify_center().text_size(10.5).font_bold().text_color("#ffffff").child(spaceAvatar(w.name))))
          .child(div().flex_initial().min_w(SIDE_MIN).truncate().text_color(t.foreground).child(w.name))
          .child(g ? this.gitTail(g, tree, w.name, t) : div().flex_1()),
      );
  }

  compact({ w, i }, t) {
    return railCell(h_flex()
      .id(`space-${w.id}`)
      .relative()
      .w(RAIL_CELL)
      .h(26)
      .rounded(6)
      .justify_center()
      .items_center()
      .when(this.dragging && this.pressed === w.id, el => el.opacity(0.5))
      .when(w.active, (el) => el.bg(t.selected))
      .when(!w.active, (el) => el.hover((s) => s.bg(t.hover)))
      .on_mouse_down("left", (e, cx) => this.startDrag(w, e, cx))
      .on_mouse_move((e, cx) => this.dragOver({ kind: "space", id: w.id, machine: w.machine, bounds: e.bounds }, e, cx))
      .child(div().text_color(w.active ? t.foreground : t.muted).child(String(i + 1)))
      .child(div().absolute().right(5).text_color(tone(t, w.status)).child(glyph(w.status))));
  }

  close() {
    this.editor?.input?.release();
  }

  render() {
    if (this.editor) return this.editor.render();
    const t = theme();
    const collapsed = narrow();
    const palette = ["ansi6", "ansi3", "ansi4", "ansi5", "ansi2", "ansi1"];
    const sp = spaces();
    const ids = new Set(sp.map(p => p.id));
    const kept = Object.fromEntries(Object.entries(shared("space.colors") ?? {}).filter(([id]) => ids.has(id)));
    let changed = Object.keys(kept).length !== Object.keys(shared("space.colors") ?? {}).length;
    for (const p of sp) {
      if (kept[p.id] || p.name === "~") continue;
      const uses = c => Object.values(kept).filter(v => v === c).length;
      kept[p.id] = palette.reduce((best, c) => uses(c) < uses(best) ? c : best);
      changed = true;
    }
    if (changed) setShared("space.colors", kept);
    const ps = panes();
    const storedGroups = shared("project-filter.groups") ?? [];
    const groups = migrateGroups(storedGroups, sp);
    if (JSON.stringify(groups) !== JSON.stringify(storedGroups)) setShared("project-filter.groups", groups);
    const projects = collectProjects(sp, groups, s => place(s, ps));
    const storedSelected = shared("project-filter.selected");
    let selected = selectedKeys(storedSelected).filter(key => projects.has(key));
    const newActive = sp.find(s => s.active && !this.knownSpaces.has(s.id));
    this.knownSpaces = new Set(sp.map(s => s.id));
    if (newActive && selected.length) {
      const key = [...projects.values()].find(p => p.ids.includes(newActive.id))?.key;
      if (key) selected = selected.length > 1 ? [...new Set([...selected, key])] : [key];
    }
    if (JSON.stringify(storedSelected) !== JSON.stringify(selected)) setShared("project-filter.selected", selected);
    const visible = projectSpaces(projects, selected);
    this.visibleProjects = visible ? new Set(visible) : null;
    if (JSON.stringify(shared("project-filter.visible")) !== JSON.stringify(visible)) setShared("project-filter.visible", visible);
    const selectProject = (key, additive) => {
      const next = toggleProject(selected, key, additive);
      setShared("project-filter.selected", next);
      const ids = projectSpaces(projects, next);
      setShared("project-filter.visible", ids);
      if (ids?.length && !sp.some(s => s.active && ids.includes(s.id))) run("space.select", { id: ids[0] });
    };
    const projectRows = [{ key: null, name: "All projects", ids: sp.map(s => s.id) }, ...projects.values()];
    const folded = shared("project-filter.folded") === true;
    const projectName = selected.length ? selected.map(key => projects.get(key).name).join(", ") : "All projects";
    const chooser = v_flex().flex_none().px(collapsed ? 2 : 10).py(6).gap(3)
      .child(h_flex().id("project-filter-toggle").h(27).px(7).gap(6).items_center().rounded(6)
        .cursor_pointer().text_size(11).text_color(t.dim).hover(el => el.bg(t.hover))
        .tooltip(folded ? `Expand projects: ${projectName}` : "Collapse projects")
        .on_click(() => setShared("project-filter.folded", !folded))
        .child(svg(`mods/workspace-chrome/chevron-${folded ? "right" : "down"}.svg`).size(12).flex_none())
        .when(!collapsed, el => el.child(div().flex_1().truncate().child(folded ? `Projects · ${projectName}` : "Projects"))))
      .children((folded ? [] : projectRows).map((p, i) => h_flex().id(`project-filter-${i}`).h(27).px(7).gap(6).items_center().rounded(6)
        .text_size(12).cursor_pointer().tooltip(p.key ? `${p.name} · Drop a space here · Shift-click to select multiple · Right-click to manage project\n${p.ids.map(id => spaceName(id, sp, s => place(s, ps))).join("\n")}` : p.name)
        .when(p.key === null ? !selected.length : selected.includes(p.key), el => el.bg(t.selected))
        .when(this.dragging && this.dropTarget?.kind === "project" && this.dropTarget.id === p.key, el => el.bg(t.selected).border_1().border_color(t.accent))
        .on_mouse_move((e, cx) => {
          if (p.key !== null) this.dragOver({ kind: "project", id: p.key, bounds: e.bounds }, e, cx);
        })
        .on_mouse_down("left", () => { this.suppressProjectClick = false; })
        .hover(el => el.bg(t.hover)).on_click(e => {
          if (!this.dragging && !this.suppressProjectClick) selectProject(p.key, e.modifiers?.shift === true);
        })
        .when(p.key !== null, el => el.on_mouse_down("right", () => openOverlay({
          mod: "project-spaces", kind: "popup", width: 270,
          props: { projectAction: "menu", project: p },
        })))
        .child(div().flex_1().truncate().text_color(t.foreground).child(collapsed ? (p.key ? String(i) : "All") : p.name))
        .when(!collapsed, el => el.child(div().text_size(11).text_color(t.dim).child(String(p.ids.length))))));
    const list = this.grouped(t, collapsed);
    // Bring the active space into view when it, or its place in the list, changes; a row already in view stays put.
    const active = sp.find(p => p.active)?.id;
    if (active !== this.revealed || this.activeAt !== this.revealedAt) {
      this.revealed = active;
      this.revealedAt = this.activeAt;
      if (this.activeAt >= 0) this.scroll.scroll_to_item(this.activeAt);
    }
    return v_flex().size_full().min_h(0).bg(t.chrome).text_size(13)
      .on_window_mouse_move((e, cx) => this.dragMove(e, cx))
      .on_window_mouse_up("left", (e, cx) => this.finishDrag(e, cx))
      .child(chooser)
      .child(h_flex().h(31).pl(16).pr(10).items_center().justify_between().text_size(11.5).text_color(t.dim)
        .when(collapsed, el => el.pl(0).pr(0).justify_center())
        .when(!collapsed, el => el.child("Spaces"))
        .child(div().id("space-new").size(26).flex_none().flex().items_center().justify_center().rounded(6).hover(s => s.bg(t.hover).text_color(t.foreground))
          .on_click(() => run("space.new")).child(svg("mods/workspace-chrome/plus.svg").size(14))))
      .child(v_flex().flex_1().min_h(0).px(collapsed ? 0 : 8).pb(14).overflow_y_scrollbar().mode("always").track_scroll(this.scroll)
        // A block above (another mod's) growing, or the window resizing, shrinks this list and can push the active space out.
        .on_size_change((_size, cx) => { if (this.activeAt >= 0) { this.scroll.scroll_to_item(this.activeAt); cx.notify(); } })
        .children(list));
  }
}

class ProjectEditor {
  constructor(options) {
    this.options = options;
    this.project = options.project;
    this.selected = new Set(this.project.spaces);
    if (options.projectAction !== "menu") {
      this.input = InputState.new({ value: this.project.name, placeholder: "Project name" });
      this.input.on("submit", () => this.save());
      this.input.focus();
    }
  }

  groups() { return migrateGroups(shared("project-filter.groups") ?? [], spaces()); }

  open(action) {
    closeOverlay(props().overlay);
    openOverlay({ mod: "project-spaces", kind: "dialog", width: 620,
      props: { projectAction: action, project: this.project } });
  }

  commit(groups, selected) {
    setShared("project-filter.groups", groups);
    const keys = selectedKeys(shared("project-filter.selected"));
    if (keys.includes(this.project.key)) setShared("project-filter.selected",
      [...new Set(keys.map(key => key === this.project.key ? selected : key).filter(Boolean))]);
    closeOverlay(props().overlay);
  }

  save() {
    const name = this.input.value().trim();
    if (!name || !this.selected.size) return;
    const key = this.project.custom ? this.project.key : `project:${Date.now()}:${Math.random().toString(36).slice(2)}`;
    this.commit(saveGroup(this.groups(), { key, name, spaces: [...this.selected] }), key);
  }

  merge(target) {
    const groups = this.groups();
    const current = groups.find(g => g.key === this.project.key) ?? this.project;
    const into = groups.find(g => g.key === target.key) ?? target;
    const key = into.custom || groups.some(g => g.key === into.key) ? into.key : `project:${Date.now()}:${Math.random().toString(36).slice(2)}`;
    this.commit(saveGroup(groups, { key, name: into.name, spaces: [...into.spaces, ...current.spaces] }), key);
  }

  button(id, label, action) {
    const t = theme();
    return div().id(id).px(10).py(7).rounded(6).cursor_pointer()
      .hover(el => el.bg(t.hover)).on_click(action).child(label);
  }

  render() {
    const t = theme(), p = this.project;
    const root = v_flex().p(12).gap(6).bg(t.popover).text_color(t.foreground).text_size(13);
    if (this.options.projectAction === "menu") return root
      .child(div().px(10).py(5).text_color(t.dim).truncate().child(p.name))
      .child(this.button("merge", "Merge with…", () => this.open("merge")))
      .child(this.button("rename", "Rename…", () => this.open("rename")))
      .child(this.button("folders", "Manage spaces…", () => this.open("folders")))
      .when(p.custom, el => el.child(this.button("ungroup", "Ungroup", () =>
        this.commit(this.groups().filter(g => g.key !== p.key), `space:${p.spaces[0]}`))));
    const action = this.options.projectAction;
    if (action === "merge") {
      const candidates = new Map(this.groups().map(g => [g.key, g]));
      for (const [key, project] of collectProjects(spaces(), this.groups(), s => place(s, panes()))) candidates.set(key, project);
      candidates.delete(p.key);
      return root.child(div().font_semibold().child(`Merge ${p.name} with`))
        .child(div().text_size(12).text_color(t.dim).child("All spaces will belong to the selected project."))
        .child(v_flex().id("merge-project-list").max_h(360).overflow_y_scrollbar().children(
          [...candidates.values()].map((g, i) => this.button(`target-${i}`, `${g.name} · ${g.spaces.map(id => id.slice(-6)).join(", ")}`, () => this.merge(g)))))
        .child(this.button("new-group", "New project…", () => this.open("folders")));
    }
    const folders = new Set(p.spaces);
    if (action === "folders") {
      for (const s of spaces()) folders.add(s.id);
      for (const g of this.groups()) for (const f of g.spaces) folders.add(f);
    }
    return root.child(div().font_semibold().child(action === "rename" ? "Rename project" : "Project spaces"))
      .child(Input.new(this.input).h(34).px(10).rounded(6).bg(t.background).text_color(t.foreground))
      .when(action === "folders", el => el
        .child(div().text_size(12).text_color(t.dim).child("Selected spaces move here. Excluded spaces become separate projects."))
        .child(v_flex().id("project-folder-list").max_h(360).overflow_y_scrollbar().children(
          [...folders].map((folder, i) => this.button(`folder-${i}`,
            `${this.selected.has(folder) ? "☑" : "☐"} ${spaceName(folder, spaces(), s => place(s, panes()))}`, (_e, cx) => {
              if (this.selected.has(folder)) this.selected.delete(folder); else this.selected.add(folder);
              cx.notify();
            })))))
      .child(h_flex().justify_between()
        .child(this.button("cancel", "Cancel", () => closeOverlay(props().overlay)))
        .child(this.button("save", "Save", () => this.save())));
  }
}

// Membership follows space IDs; cwd only supplies an automatic display name.
export const spaceKey = space => `space:${space.id}`;
export function spaceName(id, spaces, cwd = s => s.folder) {
  const space = spaces.find(s => s.id === id);
  return space ? `${space.machine ?? 'Local'} · ${cwd(space) || space.name} · ${id.slice(-6)}` : `Closed space · ${id.slice(-6)}`;
}
export function migrateGroups(groups, spaces) {
  return groups.map(group => {
    if (group.spaces) return group;
    const members = spaces.filter(space => (group.folders ?? []).includes(JSON.stringify([space.machine ?? null, space.folder || null, ...(space.folder ? [] : [space.id])])));
    return { key: group.key, name: group.name, spaces: members.map(s => s.id) };
  }).filter(group => group.spaces.length);
}
export function collectProjects(spaces, groups = [], cwd = s => s.folder) {
  const owners = new Map();
  for (const group of groups) for (const id of group.spaces) owners.set(id, group);
  const projects = new Map();
  for (const space of spaces) {
    const group = owners.get(space.id), key = group?.key ?? spaceKey(space);
    const path = cwd(space);
    if (!projects.has(key)) projects.set(key, {
      key, name: group?.name ?? (path?.replace(/\/+$/, '').split('/').pop() || space.name),
      spaces: group?.spaces ?? [space.id], ids: [], custom: !!group,
    });
    projects.get(key).ids.push(space.id);
  }
  return projects;
}
export function saveGroup(groups, project) {
  const members = [...new Set(project.spaces)];
  return [...groups.filter(g => g.key !== project.key)
    .map(g => ({ ...g, spaces: g.spaces.filter(id => !members.includes(id)) }))
    .filter(g => g.spaces.length), { key: project.key, name: project.name, spaces: members }];
}

// An empty selection means All projects. Accept the old single-project value.
export const selectedKeys = value => [...new Set(Array.isArray(value) ? value : value ? [value] : [])];
export function toggleProject(selected, key, additive = false) {
  if (key === null) return [];
  if (!additive) return [key];
  return selected.includes(key) ? selected.filter(k => k !== key) : [...selected, key];
}
export function projectSpaces(projects, selected) {
  if (!selected.length) return null;
  return [...new Set(selected.flatMap(key => projects.get(key)?.ids ?? []))];
}

// Keep keyboard navigation in the same order as spaces(), wrapping at either end.
export function adjacentSpace(spaces, visible, direction) {
  const allowed = visible === null ? spaces : spaces.filter(s => visible.includes(s.id));
  if (!allowed.length) return null;
  const index = allowed.findIndex(s => s.active);
  if (index === -1) return allowed[direction > 0 ? 0 : allowed.length - 1].id;
  return allowed[(index + direction + allowed.length) % allowed.length].id;
}

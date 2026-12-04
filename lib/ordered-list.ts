/** Orders items by a saved id list, moves one entry within it, and adds or removes a member: the pure part of the role and provider order editors. */

/** Items named in `order` come first, in that order; the others keep their own order after them. */
export function orderByList<T extends string>(items: readonly T[], order: readonly string[]): T[] {
  const present = new Set<string>(items);
  const listed = [...new Set(order)].filter((id): id is T => present.has(id));
  const listedIds = new Set<string>(listed);
  return [...listed, ...items.filter((item) => !listedIds.has(item))];
}

/**
 * `list` with `item` swapped past its nearest neighbour in `delta`'s direction.
 * Only entries in `shown` count as neighbours, so entries the editor does not
 * display (a hidden role) keep their place. Null when `item` is not in the list
 * or has no such neighbour.
 */
export function moveInOrder(
  list: readonly string[],
  item: string,
  delta: -1 | 1,
  shown?: ReadonlySet<string>,
): string[] | null {
  const from = list.indexOf(item);
  if (from < 0) return null;
  let to = from + delta;
  while (to >= 0 && to < list.length && shown && !shown.has(list[to])) to += delta;
  if (to < 0 || to >= list.length) return null;
  const moved = [...list];
  [moved[from], moved[to]] = [moved[to], moved[from]];
  return moved;
}

/** `list` with `id` present or absent; a present id keeps its place, a new one goes last. */
export function withMember(list: readonly string[], id: string, present: boolean): string[] {
  if (present) return list.includes(id) ? [...list] : [...list, id];
  return list.filter((entry) => entry !== id);
}

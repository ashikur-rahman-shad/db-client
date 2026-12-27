import type { TableInfo } from "./types";

export interface TableGroup { /** Lower-case prefix, unique in the tree. */ key: string; label: string; tables: TableInfo[]; children: TableNode[] }
export type TableNode = TableGroup | TableInfo;
export const isGroup = (n: TableNode): n is TableGroup => "children" in n;

/** "abc_x_1" gives "abc", "abc_x", "abc_x_1". Leading and repeated underscores do not make empty parts. */
const prefixes = (name: string) => [...name.matchAll(/[^_](?=_|$)/g)].map((m) => name.slice(0, m.index + 1));

/**
 * Groups tables that share a name part before an underscore. A part used by one table makes no group,
 * and a group that would only hold one subgroup is merged with it. `levels` limits nesting; 0 means no limit.
 */
export function groupTables(tables: TableInfo[], levels: number): TableNode[] {
  const split = (list: { table: TableInfo; parts: string[] }[], at: number, level: number): TableNode[] => {
    if (levels && level > levels) return list.map((x) => x.table);
    const byPart = new Map<string, typeof list>();
    list.forEach((x, i) => {
      const key = x.parts[at]?.toLowerCase() ?? `\0${i}`; // the table named exactly like its group
      byPart.set(key, [...(byPart.get(key) ?? []), x]);
    });
    return [...byPart.values()].map((members) => {
      if (members.length === 1) return members[0].table;
      const part = (i: number) => members[0].parts[i]?.toLowerCase();
      let end = at;
      while (part(end + 1) !== undefined && members.every((m) => m.parts[end + 1]?.toLowerCase() === part(end + 1))) end++;
      return { key: part(end)!, label: members[0].parts[end], tables: members.map((m) => m.table), children: split(members, end + 1, level + 1) };
    });
  };
  return split(tables.map((table) => ({ table, parts: prefixes(table.name) })), 0, 1);
}

export const groupKeys = (nodes: TableNode[]): string[] => nodes.flatMap((n) => (isGroup(n) ? [n.key, ...groupKeys(n.children)] : []));
/** Table names on screen, in order. */
export const visibleTables = (nodes: TableNode[], isOpen: (key: string) => boolean): string[] =>
  nodes.flatMap((n) => (!isGroup(n) ? [n.name] : isOpen(n.key) ? visibleTables(n.children, isOpen) : []));

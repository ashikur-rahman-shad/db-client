import type { DbType } from "@/lib/types";

export interface Statement { sql: string; needs: { write: boolean; update: boolean }; ddl: boolean; danger: string | null }

const isMy = (t: DbType) => t === "mysql" || t === "mariadb" || t === "doris";
const Q_CLOSE: Record<string, string> = { "[": "]", "(": ")", "{": "}", "<": ">" };

/**
 * Splits a script into statements and works out which permission each needs.
 * `bare` is the statement with strings, quoted names and comments blanked, so keywords can be trusted.
 */
export function parseSql(text: string, type: DbType): Statement[] {
  const out: Statement[] = [];
  let start = 0, bare = "", i = 0;

  const isBlock = () => type === "oracle" &&
    /^\s*(DECLARE|BEGIN|CREATE\s+(OR\s+REPLACE\s+)?((NON)?EDITIONABLE\s+)?(PROCEDURE|FUNCTION|PACKAGE|TRIGGER|TYPE)\b)/i.test(bare);
  const push = (end: number) => {
    const sql = text.slice(start, end).trim();
    if (bare.trim()) out.push({ sql, ...classify(bare, type), danger: danger(bare) });
    bare = "";
  };
  const skipTo = (end: string, from: number) => {
    const e = text.indexOf(end, from);
    return e < 0 ? text.length : e + end.length;
  };

  while (i < text.length) {
    const c = text[i], n = text[i + 1];
    if ((c === "-" && n === "-") || (c === "#" && isMy(type))) {
      const e = text.indexOf("\n", i);
      i = e < 0 ? text.length : e;
      bare += " ";
    } else if (c === "/" && n === "*") {
      if (isMy(type) && (text[i + 2] === "!" || text.slice(i + 2, i + 4) === "M!")) {
        bare += " EXECUTABLE_COMMENT "; // MySQL runs the contents of these
      }
      if (type === "postgres") {
        let depth = 1; i += 2;
        while (i < text.length && depth) {
          if (text.startsWith("/*", i)) { depth++; i += 2; }
          else if (text.startsWith("*/", i)) { depth--; i += 2; }
          else i++;
        }
      } else i = skipTo("*/", i + 2);
      bare += " ";
    } else if (type === "oracle" && /q/i.test(c) && n === "'" && !/\w/.test(text[i - 1] ?? "")) {
      const open = text[i + 2] ?? "";
      i = skipTo((Q_CLOSE[open] ?? open) + "'", i + 3);
      bare += " '' ";
    } else if (c === "'" || c === '"' || (c === "`" && isMy(type))) {
      const backslash = c !== "`" && (isMy(type) ||
        (type === "postgres" && c === "'" && /e/i.test(text[i - 1] ?? "") && !/\w/.test(text[i - 2] ?? "")));
      i++;
      while (i < text.length) {
        if (backslash && text[i] === "\\") i += 2;
        else if (text[i] === c && text[i + 1] === c) i += 2;
        else if (text[i] === c) break;
        else i++;
      }
      i++;
      bare += " '' ";
    } else if (type === "postgres" && c === "$" && !/\w/.test(text[i - 1] ?? "") && /^\$([A-Za-z_]\w*)?\$/.test(text.slice(i, i + 66))) {
      const tag = /^\$([A-Za-z_]\w*)?\$/.exec(text.slice(i, i + 66))![0];
      i = skipTo(tag, i + tag.length);
      bare += " '' ";
    } else if (c === "/" && type === "oracle" && /(^|\n)[ \t]*$/.test(text.slice(0, i)) && /^\/[ \t]*(\r?\n|$)/.test(text.slice(i))) {
      push(i); // SQL*Plus terminator on its own line
      start = ++i;
    } else if (c === ";" && !isBlock()) {
      push(i);
      start = ++i;
    } else {
      bare += c;
      i++;
    }
  }
  push(text.length);
  return out;
}

/** Why a statement needs a typed confirmation, or null. A safety net for people, not a security check. */
function danger(bare: string): string | null {
  const s = bare.toUpperCase().replace(/\bFOR\s+(NO\s+KEY\s+)?UPDATE\b/g, " ");
  const first = /[A-Z_]+/.exec(s)?.[0] ?? "";
  if (first === "DROP") return `Drops a ${/\bDROP\s+(\w+)/.exec(s)?.[1].toLowerCase() ?? "object"}`;
  if (first === "TRUNCATE") return "Deletes all rows";
  if (first === "ALTER" && /\bDROP\b/.test(s)) return "Drops part of an object";
  if (["DELETE", "UPDATE", "WITH"].includes(first) && !/\bWHERE\b/.test(s)) {
    if (/\bDELETE\b/.test(s)) return "Deletes rows without a WHERE condition";
    if (/\bUPDATE\b/.test(s)) return "Changes rows without a WHERE condition";
  }
  return null;
}

function classify(bare: string, type: DbType): Omit<Statement, "sql" | "danger"> {
  const s = bare.toUpperCase();
  const first = /[A-Z_]+/.exec(s)?.[0] ?? "";
  const all = { write: true, update: true };
  if (s.includes("EXECUTABLE_COMMENT")) return { needs: all, ddl: false };

  const body = s.replace(/\bFOR\s+(NO\s+KEY\s+)?UPDATE\b/g, " ");
  const has = (w: string) => new RegExp(`\\b${w}\\b`).test(body);
  const reads = ["SELECT", "WITH", "SHOW", "DESCRIBE", "DESC", "EXPLAIN", "VALUES", "TABLE"];
  if (reads.includes(first)) {
    if (type === "oracle" && first === "EXPLAIN") return { needs: all, ddl: false }; // writes PLAN_TABLE
    const merge = has("MERGE");
    const into = has("INTO") && !has("INSERT") && !merge; // SELECT INTO table / OUTFILE
    if (into) return { needs: all, ddl: true };
    return { needs: { write: merge || has("INSERT") || has("DELETE"), update: merge || has("UPDATE") }, ddl: false };
  }
  if (first === "UPDATE") return { needs: { write: has("INSERT") || has("DELETE") || has("MERGE"), update: true }, ddl: false };
  if (first === "INSERT" || first === "DELETE") return { needs: { write: true, update: has("UPDATE") || has("MERGE") }, ddl: false };
  if (first === "MERGE" || first === "REPLACE") return { needs: all, ddl: false };
  return { needs: all, ddl: true };
}

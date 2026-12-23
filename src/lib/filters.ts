import type { Category, FilterOp } from "./types";

export const OP_LABELS: Record<FilterOp, string> = {
  contains: "contains", notContains: "does not contain", startsWith: "starts with", endsWith: "ends with",
  eq: "=", ne: "≠", gt: ">", gte: "≥", lt: "<", lte: "≤", isNull: "is null", notNull: "is not null",
};
export const needsValue = (op: FilterOp) => op !== "isNull" && op !== "notNull";

export function opsFor(category: Category): FilterOp[] {
  switch (category) {
    case "number": case "date": case "datetime": case "time":
      return ["contains", "eq", "ne", "gt", "gte", "lt", "lte", "isNull", "notNull"];
    case "boolean": case "enum":
      return ["contains", "eq", "ne", "isNull", "notNull"];
    case "json": case "other":
      return ["contains", "notContains", "isNull", "notNull"];
    case "binary":
      return ["isNull", "notNull"];
    default:
      return ["contains", "notContains", "eq", "ne", "startsWith", "endsWith", "isNull", "notNull"];
  }
}

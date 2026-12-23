import type { DbType } from "@/lib/types";
import { DB_TYPES } from "@/lib/db-types";

const COLOR: Record<DbType, string> = { postgres: "#336791", mysql: "#a85a00", mariadb: "#7a5230", oracle: "#b3261e", doris: "#5b4bc4" };

export const DbBadge = ({ type }: { type: DbType }) => (
  <span title={DB_TYPES[type].label} style={{ background: COLOR[type] }} className="inline-flex h-4 w-6 shrink-0 items-center justify-center rounded-sm text-[10px] font-semibold text-white">
    {DB_TYPES[type].short}
  </span>
);

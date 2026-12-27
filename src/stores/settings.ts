import { create } from "zustand";
import { persist } from "zustand/middleware";
import { saveTheme, type Theme } from "@/lib/themes";

export const PAGE_SIZES = [50, 100, 200, 500];

/** A user's defaults in this browser. Kept apart from the workspace, because every page can change them. */
export interface Settings { theme: Theme; groupByName: boolean; groupLevels: number; friendlyTables: boolean; friendlyColumns: boolean; pageSize: number }

export const useSettings = create<Settings>()(persist((): Settings => ({ theme: "system", groupByName: false, groupLevels: 0, friendlyTables: false, friendlyColumns: false, pageSize: 100 }), {
  name: "settings", skipHydration: true,
}));

export function setSettings(change: Partial<Settings>) {
  useSettings.setState(change);
  if (change.theme) saveTheme(change.theme);
}

const nameFor = (userId: number) => `settings-${userId}`;
/** Loads this user's settings. Do not change settings before this has run. */
export async function loadSettings(userId: number) {
  useSettings.persist.setOptions({ name: nameFor(userId) });
  await useSettings.persist.rehydrate();
  saveTheme(useSettings.getState().theme);
}
/** Follows changes made in other browser tabs. Returns the cleanup. */
export function followSettings(userId: number) {
  const onStorage = (e: StorageEvent) => { if (e.key === nameFor(userId)) void useSettings.persist.rehydrate(); };
  addEventListener("storage", onStorage);
  return () => removeEventListener("storage", onStorage);
}

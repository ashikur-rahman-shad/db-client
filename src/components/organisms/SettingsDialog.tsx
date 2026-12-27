"use client";
import clsx from "clsx";
import { THEMES, type Theme } from "@/lib/themes";
import { PAGE_SIZES, setSettings, useSettings } from "@/stores/settings";
import { LevelsInput } from "../atoms/LevelsInput";
import { Modal } from "../molecules/Modal";

/** A small picture of the app. `data-theme` gives everything inside that theme's colours. */
const Preview = ({ theme }: { theme: string }) => (
  <span data-theme={theme} aria-hidden className="flex h-9 min-w-0 flex-1 bg-bg">
    <span className="w-1/3 border-r border-line bg-panel" />
    <span className="flex flex-1 flex-col justify-center gap-1 px-1.5"><span className="h-1 w-3/4 rounded bg-ink" /><span className="h-1 w-1/2 rounded bg-soft" /><span className="h-1.5 w-1/3 rounded bg-accent" /></span>
  </span>
);

/** Every change applies at once and is saved in this browser. */
export function SettingsDialog({ onClose }: { onClose: () => void }) {
  const s = useSettings();
  return (
    <Modal title="Settings" onClose={onClose}>
      <div className="space-y-5">
        <fieldset>
          <legend className="mb-2 font-semibold">Theme</legend>
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
            {(Object.keys(THEMES) as Theme[]).map((t) => (
              <label key={t} className={clsx("cursor-pointer overflow-hidden rounded border has-focus-visible:outline-2 has-focus-visible:outline-accent", s.theme === t ? "border-accent ring-1 ring-accent" : "border-line hover:border-faint")}>
                <span className="flex">{t === "system" ? <><Preview theme="light" /><Preview theme="dark" /></> : <Preview theme={t} />}</span>
                <span className="flex items-center gap-1.5 border-t border-line px-2 py-1"><input type="radio" name="theme" value={t} checked={s.theme === t} onChange={() => setSettings({ theme: t })} /> {THEMES[t]}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset>
          <legend className="font-semibold">Defaults</legend>
          <p className="mb-2 text-xs text-soft">A schema or table where you chose something else keeps its own value.</p>
          <div className="space-y-2">
            <div className="flex min-h-6 items-center gap-4">
              <label className="flex items-center gap-2"><input type="checkbox" checked={s.groupByName} onChange={(e) => setSettings({ groupByName: e.target.checked })} /> Group tables by name</label>
              <LevelsInput value={s.groupLevels} onChange={(groupLevels) => setSettings({ groupLevels })} />
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <span title="Underscores are shown as spaces. The real names do not change.">Friendly names for</span>
              <label className="flex items-center gap-2"><input type="checkbox" checked={s.friendlyTables} onChange={(e) => setSettings({ friendlyTables: e.target.checked })} /> tables</label>
              <label className="flex items-center gap-2"><input type="checkbox" checked={s.friendlyColumns} onChange={(e) => setSettings({ friendlyColumns: e.target.checked })} /> columns</label>
            </div>
            <label className="flex items-center gap-2">Rows per page
              <select className="h-6 rounded border border-line bg-bg px-1 text-xs" value={s.pageSize} onChange={(e) => setSettings({ pageSize: Number(e.target.value) })}>{PAGE_SIZES.map((n) => <option key={n} value={n}>{n}</option>)}</select>
            </label>
          </div>
        </fieldset>
        <p className="text-xs text-soft">Saved for your account in this browser.</p>
      </div>
    </Modal>
  );
}

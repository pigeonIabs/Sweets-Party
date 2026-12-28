import { medalArt } from "../game/assets";
import { useLayoutEffect, useRef, useState } from "react";
import { cleared, type StageEdits, type StageProgress } from "../game/campaign";
import { SOLO_ACHIEVEMENTS, type AchievementEdits } from "../game/soloExperience";
import { STAGES, WORLDS, type Stage } from "../game/stages";
import "./SaveEditor.css";

type SaveEditorProps = {
  busy: boolean;
  stages: StageProgress;
  unlockedAchievementIds: readonly string[];
  onSaveStages: (edits: StageEdits) => boolean;
  onSaveAchievements: (edits: AchievementEdits) => boolean;
  onSetHundredPercentSave: () => boolean;
};

const groups = [
  ["service", "Service"],
  ["campaign", "Campaign"],
  ["sweets", "Sweets menu"],
  ["guests", "Guest book"],
  ["mastery", "Mastery"],
] as const;

function ProgressCount({ value, total }: { value: number; total: number }) {
  const fraction = value / total;
  const tier = fraction === 1 ? "platinum" : fraction >= 0.75 ? "gold"
    : fraction >= 0.5 ? "silver" : fraction >= 0.25 ? "bronze" : null;
  return <span className="save-progress-count">
    {tier && <img src={medalArt(tier)} width="24" height="24" alt={tier + " medal"} />}
    {value} / {total}
  </span>;
}

function AchievementEditor({ busy, unlockedAchievementIds, onSaveAchievements, close }:
  Pick<SaveEditorProps, "busy" | "unlockedAchievementIds" | "onSaveAchievements"> & { close: (saved?: boolean) => void }) {
  const [search, setSearch] = useState("");
  const [edits, setEdits] = useState<AchievementEdits>({ resetAll: false, changes: {} });
  const unlocked = new Set(unlockedAchievementIds);
  const checked = (id: string) => edits.changes[id] ?? (!edits.resetAll && unlocked.has(id));
  const count = SOLO_ACHIEVEMENTS.filter(goal => checked(goal.id)).length;
  const changed = edits.resetAll || SOLO_ACHIEVEMENTS.some(goal => checked(goal.id) !== unlocked.has(goal.id));
  const query = search.trim().toLowerCase();
  const matches = SOLO_ACHIEVEMENTS.filter(goal =>
    `${goal.title} ${goal.description} ${goal.group}`.toLowerCase().includes(query));

  function toggle(id: string, value: boolean) {
    const changes = { ...edits.changes };
    if (value === (!edits.resetAll && unlocked.has(id))) delete changes[id];
    else changes[id] = value;
    setEdits({ ...edits, changes });
  }

  return <>
    <div className="save-count">
      <strong>Achievements</strong>
      <span aria-live="polite">{count} / {SOLO_ACHIEVEMENTS.length} complete</span>
    </div>
    <small>{edits.resetAll
      ? "Saving resets all achievements, then completes the ones you check. You keep your stats, stages and rewards."
      : "Check goals to complete them or uncheck to earn them again. Your stats, stages and earned rewards stay the same."}</small>
    <div className="save-goal-tools">
      <input type="search" aria-label="Search achievements" placeholder="Search by name or goal"
        value={search} onChange={event => setSearch(event.currentTarget.value)} />
      <button className="save-secondary save-confirm" type="button" disabled={!count}
        onClick={() => setEdits({ resetAll: unlocked.size > 0, changes: {} })}>Reset all</button>
    </div>
    <div className="save-goals" key={query}>
      {groups.map(([group, title]) => {
        const goals = matches.filter(goal => goal.group === group);
        if (!goals.length) return null;
        return <fieldset className="save-world" key={group}>
          <legend>{title}</legend>
          <div>
            {goals.map(goal => (
              <label key={goal.id}>
                <input type="checkbox" checked={checked(goal.id)}
                  onChange={event => toggle(goal.id, event.currentTarget.checked)} />
                <span className="save-goal-copy"><strong>{goal.title}</strong><small>{goal.description}</small></span>
              </label>
            ))}
          </div>
        </fieldset>;
      })}
      {!matches.length && <small role="status">No matching achievements. Try another name or goal.</small>}
    </div>
    <div className="save-actions">
      <button className="save-secondary" type="button" onClick={() => close()}>Cancel</button>
      <button className="cheat-save-button" type="button" disabled={busy || !changed}
        onClick={() => close(onSaveAchievements(edits))}>Save changes</button>
    </div>
  </>;
}

export function SaveEditor({ busy, stages, unlockedAchievementIds, onSaveStages, onSaveAchievements, onSetHundredPercentSave }: SaveEditorProps) {
  const [view, setView] = useState<"summary" | "stages" | "achievements" | "complete">("summary");
  const [message, setMessage] = useState("");
  const [edits, setEdits] = useState<StageEdits>({});
  const panel = useRef<HTMLDivElement>(null);
  const previousView = useRef(view);
  const checked = (stage: Stage) => edits[stage.id] ?? cleared(stages, stage);
  const count = STAGES.filter(checked).length;
  const changed = STAGES.some(stage => checked(stage) !== cleared(stages, stage));

  useLayoutEffect(() => {
    if (previousView.current === view) return;
    const target = view === "summary" ? ".save-" + previousView.current : "input, button";
    previousView.current = view;
    panel.current?.querySelector<HTMLElement>(target)?.focus({ preventScroll: true });
    panel.current?.scrollIntoView({ block: "nearest" });
  }, [view]);

  function close(saved?: boolean) {
    setEdits({});
    setView("summary");
    setMessage(saved === undefined ? "" : !saved
      ? "Applied for this visit only. Browser storage is full or unavailable."
      : view === "complete" ? "100% completion saved in this browser."
      : view === "achievements" ? "Achievements saved in this browser." : "Stage clears saved in this browser.");
  }

  return <div className="save-editor" ref={panel}>
    {view === "summary" && <>
      <div className="starry-progress">
        <div className="starry-line">Stage clears <ProgressCount value={count} total={STAGES.length} /></div>
        <progress aria-label="Stage clears" value={count} max={STAGES.length} />
        <button className="save-stages" type="button" onClick={() => setView("stages")}>Edit stage clears ›</button>
      </div>
      <div className="starry-progress">
        <div className="starry-line">Achievements <ProgressCount value={unlockedAchievementIds.length} total={SOLO_ACHIEVEMENTS.length} /></div>
        <progress aria-label="Achievements" value={unlockedAchievementIds.length} max={SOLO_ACHIEVEMENTS.length} />
        <button className="save-achievements" type="button" onClick={() => setView("achievements")}>Edit achievements ›</button>
      </div>
      <button className="save-secondary save-complete" type="button" onClick={() => setView("complete")}>
        <img src={medalArt("platinum")} width="30" alt="" /> Set 100% save file
      </button>
      {message && <small role="status">{message}</small>}
    </>}
    {view === "achievements" && <AchievementEditor busy={busy} unlockedAchievementIds={unlockedAchievementIds}
      onSaveAchievements={onSaveAchievements} close={close} />}
    {view === "stages" && <>
      <div className="save-count">
        <strong>Campaign stages</strong>
        <span aria-live="polite">{count} / {STAGES.length} cleared</span>
      </div>
      <small>You can play checked stages and the first unchecked stage. Locking a stage removes its Continue option. Scores, attempts, achievements and rewards stay the same.</small>
      {WORLDS.map(world => (
        <fieldset className="save-world" key={world.id}>
          <legend>World {world.id} · {world.name}</legend>
          <div>
            {STAGES.filter(stage => stage.world === world.id).map(stage => (
              <label key={stage.id}>
                <input type="checkbox" checked={checked(stage)} onChange={event => {
                  const value = event.currentTarget.checked;
                  setEdits(current => {
                    const next = { ...current, [stage.id]: value };
                    if (value === cleared(stages, stage)) delete next[stage.id];
                    return next;
                  });
                }} />
                <span className="save-stage-number">{stage.number}</span> {stage.title}
              </label>
            ))}
          </div>
        </fieldset>
      ))}
      <div className="save-actions">
        <button className="save-secondary" type="button" onClick={() => close()}>Cancel</button>
        <button className="cheat-save-button" type="button" disabled={busy || !changed}
          onClick={() => close(onSaveStages(edits))}>Save changes</button>
      </div>
    </>}
    {view === "complete" && <>
      <strong>Set this save to 100%?</strong>
      <small>This clears all {STAGES.length} stages, collects every map star, raises your stats and unlocks every achievement. Editing stages later won’t undo those unlocks.</small>
      <div className="save-actions">
        <button className="save-secondary" type="button" onClick={() => close()}>Cancel</button>
        <button className="save-secondary save-confirm" type="button" disabled={busy}
          onClick={() => close(onSetHundredPercentSave())}>Unlock everything</button>
      </div>
    </>}
  </div>;
}

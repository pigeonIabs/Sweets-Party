import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { compareContinuation, continuationPosition, findCoachOption, type CoachReview } from "../game/coachComparison";
import { analyzeLearningOptionsAsync, type LearningOption } from "../game/ai";
import type { GameAction, RoomState } from "../game/types";
import "./CoachMoveCheck.css";

const verdicts = {
  best: "That’s my pick too",
  tie: "Both moves rate equally",
  close: "It’s a close call",
  alternative: "Here’s the trade-off",
  unknown: "Only a partial comparison",
};

function Plan({ title, review }: { title: string; review: CoachReview }) {
  return (
    <section className="coach-line">
      <h3>{title}</h3>
      <strong>{review.label}</strong>
      <p>{review.outcome}</p>
      {!!review.followUp?.length && (
        <details open={review.followUp.length <= 3}>
          <summary>Next steps in this plan</summary>
          <ol start={2}>{review.followUp.map((step, i) => <li key={i}>{step}</li>)}</ol>
        </details>
      )}
    </section>
  );
}

export function CoachMoveCheck({ room, action, options, onBack, onPlay }: {
  room: RoomState;
  action: GameAction;
  options: LearningOption[] | null;
  onBack: () => void;
  onPlay: (move: GameAction) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);
  const game = room.game!;
  const top = options?.[0];
  const proposed = options && findCoachOption(game, options, action)?.review;
  const [checked, setChecked] = useState<{ source: CoachReview; review: CoachReview }>();
  const mine = checked && checked.source === proposed ? checked.review : proposed;
  useEffect(() => {
    const best = top?.review;
    if (!best || proposed?.verdict !== "unknown") return;
    const after = continuationPosition(room, action);
    if (!after) return;
    let active = true;
    void analyzeLearningOptionsAsync(after).then(([next]) => {
      if (active && next?.review?.verdict === "best") {
        setChecked({ source: proposed, review: compareContinuation(game, after, proposed, next.review, best) });
      }
    });
    return () => { active = false; };
  }, [room, game, action, proposed, top]);
  const same = mine?.verdict === "best";
  const unavailable = !mine || !top?.review || top.review.verdict === "unknown";
  const title = !options ? "Checking your move…" : unavailable ? "No reliable comparison" : verdicts[mine.verdict];
  return createPortal(
    <dialog ref={dialog} className="coach-check" aria-labelledby="check-title"
      onCancel={event => { event.preventDefault(); onBack(); }}
      onKeyDown={event => event.stopPropagation()}>
      <header>
        <span className="cafe-coach" aria-hidden="true" />
        <div aria-live="polite"><strong>Café Coach</strong><h2 id="check-title">{title}</h2></div>
      </header>
      {options && (unavailable ? (
        <p>I couldn’t compare these moves on this board. You can still play yours.</p>
      ) : (
        <>
          {!same && <p className="coach-difference">{mine.verdict === "tie"
            ? "The search gave both plans the same rating. Either is a good choice." : mine.difference}</p>}
          <div className="coach-lines">
            <Plan title={same ? "Our plan" : "Your move"} review={mine} />
            {!same && <Plan title="Coach’s pick" review={top.review!} />}
          </div>
          {game.phase === "making" && <small>Only the first move will be played. New cards can change the projected results.</small>}
        </>
      ))}
      <footer>
        <button type="button" className="c8" onClick={onBack}>Back to board</button>
        {!unavailable && !same && <button type="button" className="c1" onClick={() => onPlay(top.action)}>Play coach’s pick</button>}
        <button type="button" className="c2" onClick={() => onPlay(action)}>Play my move</button>
      </footer>
    </dialog>, document.body,
  );
}

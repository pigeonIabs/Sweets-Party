export const DEFAULT_TUNING = {
  shortRoots: 4,
  longRoots: 5,
  shortOwnShare: 0.62,
  longOwnShare: 0.70,
  replyWeight: 0.62,
  partialReplyWeight: 0.34,
  uncertaintyPenalty: 0.22,
  switchThreshold: 0.22,
  reserveReadiness: 0.78,
  readinessCurve: 2,
  heartValue: 1,
  guestProjection: 1,
  shortDeadline: 0.70,
  guestDenial: 0.42,
  draftWinTolerance: 1,
};

export type PlannerTuning = Readonly<typeof DEFAULT_TUNING>;

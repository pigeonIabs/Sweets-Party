import DEFAULTS from "../framework.json";
export type FrameworkConfig = typeof DEFAULTS;
export const framework = DEFAULTS;
export function assertFrameworkConfig(config: FrameworkConfig = framework) {
  const visit = (value: unknown) => {
    if (typeof value === "number" && (!Number.isFinite(value) || value <= 0)) throw new Error("Framework budgets must be finite and positive.");
    if (value && typeof value === "object") for (const [key, item] of Object.entries(value)) {
      if (key === "minimumPairedScoreDifference" || key === "minimumFirstPlaceDifference") {
        if (typeof item !== "number" || item < -1 || item > 0) throw new Error("Generalization margin requires a value from -1 through zero.");
      } else visit(item);
    }
  };
  visit(config);
  if (config.allocation.structuralComputeShare >= 1 || config.generalization.confidenceLevel >= 1) throw new Error("Framework proportions must be less than one.");
}

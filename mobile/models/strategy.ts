import { z } from "zod";

export const StrategyPlanSchema = z.object({
  lapToBox: z.number(), // 0 = no further stop
  newTires: z.string(),
  explanation: z.string(),
  confidence: z.enum(["low", "medium", "high"]),
  generatedAtLap: z.number(),
  generatedAt: z.number(),
});
export type StrategyPlan = z.infer<typeof StrategyPlanSchema>;

export const QualiAdviceSchema = z.object({
  action: z.enum([
    "OUT_NOW",
    "WAIT",
    "FINAL_RUN",
    "STAY_IN",
    "PUSH",
    "PREP",
    "COOL_TYRES",
    "ABORT_RUN",
    "BOX_THIS_LAP",
  ]),
  inMinutes: z.number(),
  compound: z.string(),
  explanation: z.string(),
  confidence: z.enum(["low", "medium", "high"]),
});
export type QualiAdvice = z.infer<typeof QualiAdviceSchema>;

/** Advice envelope shared by manual GENERATE and backend AI triggers. */
export const AiAdviceSchema = z.object({
  kind: z.enum(["race", "quali"]),
  family: z.string(),
  sessionUID: z.string(),
  generatedAtLap: z.number(),
  generatedAt: z.number(),
  trigger: z.string().optional(),
  reason: z.string().optional(),
  strategy: StrategyPlanSchema.optional(),
  qualiAdvice: QualiAdviceSchema.optional(),
});
export type AiAdvice = z.infer<typeof AiAdviceSchema>;

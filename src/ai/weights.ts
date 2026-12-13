// 学習済みの Value(scripts/train-value.ts が書く。手で直さない)。まだ学習していない時は空
export const VALUE_WEIGHTS: { dense: number[]; lastSkill: Record<string, number>; lastSkillOpp: Record<string, number> } = { dense: [], lastSkill: {}, lastSkillOpp: {} };

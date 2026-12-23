import { MUSE_CHAT_MODEL_KEY } from "../muse-pool/muse-pool.service";

// 治理/意图分类/会话标题共用的编排模型，取号池的对话模型。
// 可用 env AGENTS_GOVERNANCE_MODEL_KEY 覆盖。
export const STORYBOARD_GOVERNANCE_MODEL_KEY = MUSE_CHAT_MODEL_KEY;

export function resolveStoryboardGovernanceModelKey(explicitModelKey?: string | null): string {
	const explicit = String(explicitModelKey || "").trim();
	if (explicit) return explicit;
	const envValue = String(process.env.AGENTS_GOVERNANCE_MODEL_KEY || "").trim();
	if (envValue) return envValue;
	return STORYBOARD_GOVERNANCE_MODEL_KEY;
}

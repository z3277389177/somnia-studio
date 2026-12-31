// 上游号池偶发在同一个用户回合里返回两条实质重复的 assistant 消息（不同 message_id），
// 网关拼接后会呈现为两段重复问候。这里在最终文本层再做一次保守去重，仅合并高度相似的
// 连续段落，不改变正常的多段回答。

function normalizeForSimilarity(text: string): string {
	return text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
}

function bigrams(value: string): Set<string> {
	const set = new Set<string>();
	for (let index = 0; index < value.length - 1; index += 1) {
		set.add(value.slice(index, index + 2));
	}
	return set;
}

function sharedPrefixLength(a: string, b: string): number {
	const limit = Math.min(a.length, b.length);
	let index = 0;
	while (index < limit && a[index] === b[index]) index += 1;
	return index;
}

export function isNearDuplicateParagraph(candidate: string, previous: string): boolean {
	const a = normalizeForSimilarity(candidate);
	const b = normalizeForSimilarity(previous);
	if (!a || !b) return false;
	if (a === b) return true;
	const shorter = Math.min(a.length, b.length);
	const longer = Math.max(a.length, b.length);
	if (shorter < 8) return false;
	if (a.includes(b) || b.includes(a)) return true;
	if (longer / shorter > 2.5) return false;
	const bigramA = bigrams(a);
	const bigramB = bigrams(b);
	if (bigramA.size === 0 || bigramB.size === 0) return false;
	let intersection = 0;
	for (const item of bigramA) {
		if (bigramB.has(item)) intersection += 1;
	}
	const containment = intersection / Math.min(bigramA.size, bigramB.size);
	const prefix = sharedPrefixLength(a, b);
	return (prefix >= 6 && containment >= 0.4) || containment >= 0.75;
}

/** 去掉后段与前段高度重复的段落块；保留首个版本与段落顺序。 */
export function dedupeDuplicateAssistantReply(text: string): string {
	if (!text.trim()) return text;
	const blocks = text.split(/\n{2,}/);
	if (blocks.length <= 1) return text;
	const kept: string[] = [];
	for (const block of blocks) {
		const trimmed = block.trim();
		if (!trimmed) continue;
		if (kept.some((previous) => isNearDuplicateParagraph(trimmed, previous))) continue;
		kept.push(trimmed);
	}
	return kept.length > 0 ? kept.join("\n\n") : text;
}

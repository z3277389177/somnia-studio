import rawSeeds from "./prompt-library.seed-data.json";
import {
	PromptLibraryEntryInputSchema,
	type PromptLibraryEntryInput,
} from "./prompt-library.admin.schemas";

function parseSeeds(): PromptLibraryEntryInput[] {
	if (!Array.isArray(rawSeeds)) throw new Error("提示词种子文件必须是数组");
	return rawSeeds.map((item, index) => {
		const parsed = PromptLibraryEntryInputSchema.safeParse(item);
		if (!parsed.success) {
			throw new Error(
				`提示词种子第 ${index + 1} 条不合法：${parsed.error.issues.map((issue) => `${issue.path.join(".")} ${issue.message}`).join("; ")}`,
			);
		}
		return parsed.data;
	});
}

export const PROMPT_LIBRARY_SEEDS: readonly PromptLibraryEntryInput[] = parseSeeds();

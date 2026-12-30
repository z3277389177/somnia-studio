import { PrismaClient } from "@prisma/client";
import { loadLocalEnvFiles } from "../src/platform/node/local-env";
import { PROMPT_LIBRARY_SEEDS } from "../src/modules/prompt-library/prompt-library.seeds";
import { syncPromptLibraryEntries } from "../src/modules/prompt-library/prompt-library.admin.repo";

async function main(): Promise<void> {
	loadLocalEnvFiles();
	const dryRun = process.argv.includes("--dry-run");
	if (dryRun) {
		console.log(`Dry run: ${PROMPT_LIBRARY_SEEDS.length} prompt seeds are ready. Re-run without --dry-run to write PostgreSQL.`);
		for (const seed of PROMPT_LIBRARY_SEEDS) {
			console.log(`${seed.key}\t${seed.mediaType}\t${seed.title}`);
		}
		return;
	}
	const prisma = new PrismaClient();
	try {
		const result = await syncPromptLibraryEntries(prisma, [...PROMPT_LIBRARY_SEEDS]);
		console.log(`Prompt library seed sync complete: total=${result.total} created=${result.created} updated=${result.updated}`);
	} finally {
		await prisma.$disconnect();
	}
}

void main();

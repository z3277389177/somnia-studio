export function normalizeBaseUrl(raw: string | null | undefined): string {
	const val = (raw || "").trim();
	if (!val) return "";
	return val.replace(/\/+$/, "");
}

export function normalizeVendorKey(vendor: string): string {
	const v = (vendor || "").trim().toLowerCase();
	// Backward/alias compatibility: treat "google" as Gemini.
	if (v === "google") return "gemini";
	return v;
}

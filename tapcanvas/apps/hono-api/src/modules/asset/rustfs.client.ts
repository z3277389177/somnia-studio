import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { S3Client } from "@aws-sdk/client-s3";
import type { WorkerEnv } from "../../types";

type ObjectStorageEnv = {
	OBJECT_STORAGE_PROVIDER?: string;
	OBJECT_STORAGE_FORCE_PATH_STYLE?: string;
	TOS_ACCESS_KEY_ID?: string;
	TOS_SECRET_ACCESS_KEY?: string;
	TOS_SESSION_TOKEN?: string;
	TOS_ENDPOINT_URL?: string;
	TOS_REGION?: string;
	TOS_BUCKET?: string;
	TOS_PUBLIC_BASE_URL?: string;
	R2_ACCESS_KEY_ID?: string;
	R2_SECRET_ACCESS_KEY?: string;
	R2_SESSION_TOKEN?: string;
	R2_ENDPOINT_URL?: string;
	R2_REGION?: string;
	R2_BUCKET?: string;
	R2_PUBLIC_BASE_URL?: string;
	S3_ACCESS_KEY_ID?: string;
	S3_SECRET_ACCESS_KEY?: string;
	S3_SESSION_TOKEN?: string;
	S3_ENDPOINT_URL?: string;
	S3_REGION?: string;
	S3_BUCKET?: string;
	S3_PUBLIC_BASE_URL?: string;
};

export type ObjectStorageProvider = "tos" | "r2" | "s3";

type StorageProviderEnvKeys = {
	prefix: string;
	required: ReadonlyArray<keyof ObjectStorageEnv>;
	accessKeyId: keyof ObjectStorageEnv;
	secretAccessKey: keyof ObjectStorageEnv;
	sessionToken: keyof ObjectStorageEnv;
	endpoint: keyof ObjectStorageEnv;
	region: keyof ObjectStorageEnv;
	bucket: keyof ObjectStorageEnv;
	publicBase: keyof ObjectStorageEnv;
};

const STORAGE_PROVIDER_ENV_KEYS = {
	tos: {
		prefix: "TOS",
		required: [
			"TOS_ACCESS_KEY_ID",
			"TOS_SECRET_ACCESS_KEY",
			"TOS_ENDPOINT_URL",
			"TOS_REGION",
			"TOS_BUCKET",
			"TOS_PUBLIC_BASE_URL",
		],
		accessKeyId: "TOS_ACCESS_KEY_ID",
		secretAccessKey: "TOS_SECRET_ACCESS_KEY",
		sessionToken: "TOS_SESSION_TOKEN",
		endpoint: "TOS_ENDPOINT_URL",
		region: "TOS_REGION",
		bucket: "TOS_BUCKET",
		publicBase: "TOS_PUBLIC_BASE_URL",
	},
	r2: {
		prefix: "R2",
		required: [
			"R2_ACCESS_KEY_ID",
			"R2_SECRET_ACCESS_KEY",
			"R2_ENDPOINT_URL",
			"R2_REGION",
			"R2_BUCKET",
			"R2_PUBLIC_BASE_URL",
		],
		accessKeyId: "R2_ACCESS_KEY_ID",
		secretAccessKey: "R2_SECRET_ACCESS_KEY",
		sessionToken: "R2_SESSION_TOKEN",
		endpoint: "R2_ENDPOINT_URL",
		region: "R2_REGION",
		bucket: "R2_BUCKET",
		publicBase: "R2_PUBLIC_BASE_URL",
	},
	// 通用 S3 兼容契约：MinIO / RustFS / 阿里云 OSS / 任意 S3。区域默认 us-east-1，
	// 公开访问前缀留空时按端点与路径风格推导。
	s3: {
		prefix: "S3",
		required: [
			"S3_ACCESS_KEY_ID",
			"S3_SECRET_ACCESS_KEY",
			"S3_ENDPOINT_URL",
			"S3_BUCKET",
		],
		accessKeyId: "S3_ACCESS_KEY_ID",
		secretAccessKey: "S3_SECRET_ACCESS_KEY",
		sessionToken: "S3_SESSION_TOKEN",
		endpoint: "S3_ENDPOINT_URL",
		region: "S3_REGION",
		bucket: "S3_BUCKET",
		publicBase: "S3_PUBLIC_BASE_URL",
	},
} as const satisfies Record<ObjectStorageProvider, StorageProviderEnvKeys>;

const ALL_STORAGE_ENV_KEYS = [
	...STORAGE_PROVIDER_ENV_KEYS.tos.required,
	STORAGE_PROVIDER_ENV_KEYS.tos.sessionToken,
	...STORAGE_PROVIDER_ENV_KEYS.r2.required,
	STORAGE_PROVIDER_ENV_KEYS.r2.sessionToken,
	...STORAGE_PROVIDER_ENV_KEYS.s3.required,
	STORAGE_PROVIDER_ENV_KEYS.s3.sessionToken,
] as const satisfies ReadonlyArray<keyof ObjectStorageEnv>;

function readEnvValue(env: ObjectStorageEnv, key: keyof ObjectStorageEnv): string | undefined {
	const direct = env[key];
	// 已显式给出字符串（包括空串）时以 env 快照为准：管理端发布 local 时用空串
	// 屏蔽残留的进程环境变量，不能再回退读 process.env。
	if (typeof direct === "string") {
		return direct.trim() || undefined;
	}
	const processRef = globalThis as typeof globalThis & {
		process?: { env?: Record<string, string | undefined> };
	};
	const fromProcess = processRef.process?.env?.[key];
	return typeof fromProcess === "string" && fromProcess.trim()
		? fromProcess.trim()
		: undefined;
}

function requireAbsoluteUrl(value: string, envKey: string, allowHttp: boolean): string {
	let parsed: URL;
	try {
		parsed = new URL(value);
	} catch {
		throw new Error(`${envKey} must be an absolute URL`);
	}
	if (parsed.username || parsed.password) {
		throw new Error(`${envKey} must not contain credentials`);
	}
	if (parsed.protocol !== "https:" && !(allowHttp && parsed.protocol === "http:")) {
		throw new Error(`${envKey} must use ${allowHttp ? "http or https" : "https"}`);
	}
	return parsed.toString().replace(/\/+$/, "");
}

function readForcePathStyle(env: ObjectStorageEnv, provider: ObjectStorageProvider): boolean {
	const raw = readEnvValue(env, "OBJECT_STORAGE_FORCE_PATH_STYLE")?.toLowerCase();
	if (raw === undefined) return provider === "s3";
	if (["true", "1", "yes", "on"].includes(raw)) return true;
	if (["false", "0", "no", "off"].includes(raw)) return false;
	throw new Error("OBJECT_STORAGE_FORCE_PATH_STYLE must be true or false");
}

function derivePublicBase(
	endpoint: string,
	bucket: string,
	forcePathStyle: boolean,
): string {
	const parsed = new URL(endpoint);
	const basePath = parsed.pathname.replace(/\/+$/, "");
	if (forcePathStyle) {
		return `${parsed.origin}${basePath}/${bucket}`;
	}
	const hostname = `${bucket}.${parsed.hostname}`;
	const port = parsed.port ? `:${parsed.port}` : "";
	return `${parsed.protocol}//${hostname}${port}${basePath}`.replace(/\/+$/, "");
}

export type ObjectStorageConfig = {
	provider: ObjectStorageProvider;
	accessKeyId: string;
	secretAccessKey: string;
	sessionToken?: string;
	endpoint: string;
	region: string;
	bucket: string;
	publicBase: string;
	forcePathStyle: boolean;
};

export type ObjectStorageConfigDiagnostics = {
	provider: ObjectStorageConfig["provider"];
	endpoint: string;
	bucket: string;
	region: string;
	forcePathStyle: boolean;
	publicBase: string;
};

type ObjectStorageErrorLike = {
	name?: unknown;
	message?: unknown;
	code?: unknown;
	Code?: unknown;
	requestId?: unknown;
	RequestId?: unknown;
	HostId?: unknown;
	$metadata?: {
		httpStatusCode?: unknown;
		requestId?: unknown;
		extendedRequestId?: unknown;
	};
};

export type ObjectStorageErrorDetails = {
	name?: string;
	message: string;
	code?: string;
	httpStatus?: number;
	requestId?: string;
	extendedRequestId?: string;
	hostId?: string;
};

function readString(value: unknown): string | undefined {
	return typeof value === "string" && value.trim() ? value : undefined;
}

function readNumber(value: unknown): number | undefined {
	return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

export function toObjectStorageConfigDiagnostics(
	config: ObjectStorageConfig,
): ObjectStorageConfigDiagnostics {
	return {
		provider: config.provider,
		endpoint: config.endpoint,
		bucket: config.bucket,
		region: config.region,
		forcePathStyle: config.forcePathStyle,
		publicBase: config.publicBase,
	};
}

export function extractObjectStorageErrorDetails(
	error: unknown,
): ObjectStorageErrorDetails {
	const typed = (error && typeof error === "object"
		? error
		: {}) as ObjectStorageErrorLike;

	return {
		name: readString(typed.name),
		message:
			readString(typed.message) ||
			(error instanceof Error ? error.message : String(error)),
		code: readString(typed.code) || readString(typed.Code),
		httpStatus: readNumber(typed.$metadata?.httpStatusCode),
		requestId:
			readString(typed.$metadata?.requestId) ||
			readString(typed.requestId) ||
			readString(typed.RequestId),
		extendedRequestId: readString(typed.$metadata?.extendedRequestId),
		hostId: readString(typed.HostId),
	};
}

export function resolveObjectStorageConfig(env: WorkerEnv): ObjectStorageConfig | null {
	const rawProvider = readEnvValue(env, "OBJECT_STORAGE_PROVIDER")?.toLowerCase();
	// 显式 local：对象存储关闭，忽略部署侧残留的 TOS_/R2_/S3_ 变量。
	if (rawProvider === "local") return null;
	const hasStorageConfig = ALL_STORAGE_ENV_KEYS.some((key) => readEnvValue(env, key));
	if (!rawProvider && !hasStorageConfig) return null;
	if (!rawProvider) {
		throw new Error("OBJECT_STORAGE_PROVIDER is required when object storage is configured");
	}
	if (rawProvider !== "tos" && rawProvider !== "r2" && rawProvider !== "s3") {
		throw new Error("OBJECT_STORAGE_PROVIDER must be tos, r2, or s3");
	}
	return resolveObjectStorageConfigForProvider(env, rawProvider);
}

export function resolveObjectStorageConfigForProvider(
	env: WorkerEnv,
	provider: ObjectStorageProvider,
): ObjectStorageConfig {
	const keys = STORAGE_PROVIDER_ENV_KEYS[provider];
	const missingKeys = keys.required.filter((key) => !readEnvValue(env, key));
	if (missingKeys.length > 0) {
		throw new Error(`${keys.prefix} object storage env is incomplete: missing ${missingKeys.join(", ")}`);
	}

	// 通用 s3 允许内网 http endpoint（MinIO / RustFS / 私有网关）；TOS / R2 维持 https。
	const allowHttp = provider === "s3";
	const accessKeyId = readEnvValue(env, keys.accessKeyId)!;
	const secretAccessKey = readEnvValue(env, keys.secretAccessKey)!;
	const sessionToken = readEnvValue(env, keys.sessionToken);
	const endpoint = requireAbsoluteUrl(readEnvValue(env, keys.endpoint)!, keys.endpoint, allowHttp);
	const region = readEnvValue(env, keys.region) ?? (provider === "s3" ? "us-east-1" : "");
	const bucket = readEnvValue(env, keys.bucket)!;
	const forcePathStyle = readForcePathStyle(env, provider);
	const configuredPublicBase = readEnvValue(env, keys.publicBase);
	const publicBase = configuredPublicBase
		? requireAbsoluteUrl(configuredPublicBase, keys.publicBase, allowHttp)
		: derivePublicBase(endpoint, bucket, forcePathStyle);

	if (provider === "r2" && region !== "auto") {
		throw new Error("R2_REGION must be auto");
	}

	return {
		provider,
		accessKeyId,
		secretAccessKey,
		...(sessionToken ? { sessionToken } : {}),
		endpoint,
		region,
		bucket,
		publicBase,
		forcePathStyle,
	};
}

export function createObjectStorageClient(
	env: WorkerEnv,
	options?: { maxAttempts?: number },
): S3Client {
	const config = resolveObjectStorageConfig(env);
	if (!config) {
		throw new Error("Object storage env is not configured");
	}
	return createObjectStorageClientFromConfig(config, options);
}

export function createObjectStorageClientFromConfig(
	config: ObjectStorageConfig,
	options?: { maxAttempts?: number },
): S3Client {
	return new S3Client({
		region: config.region,
		credentials: {
			accessKeyId: config.accessKeyId,
			secretAccessKey: config.secretAccessKey,
			...(config.sessionToken ? { sessionToken: config.sessionToken } : {}),
		},
		endpoint: config.endpoint,
		forcePathStyle: config.forcePathStyle,
		...(options?.maxAttempts !== undefined ? { maxAttempts: options.maxAttempts } : {}),
	});
}

export function extractObjectStorageObjectKey(
	config: ObjectStorageConfig,
	rawUrl: string,
): string | null {
	const value = rawUrl.trim();
	if (!value) return null;

	const publicBase = config.publicBase.replace(/\/+$/, "");
	if (value.startsWith(`${publicBase}/`)) {
		const key = value.slice(publicBase.length + 1).split(/[?#]/)[0];
		if (!key) return null;
		try {
			return decodeURIComponent(key);
		} catch {
			return null;
		}
	}

	try {
		const parsed = new URL(value);
		const endpointHost = new URL(config.endpoint).hostname;
		const path = parsed.pathname.replace(/^\/+/, "");
		const key = parsed.hostname === `${config.bucket}.${endpointHost}`
			? path
			: parsed.hostname === endpointHost && path.startsWith(`${config.bucket}/`)
				? path.slice(config.bucket.length + 1)
				: "";
		return key ? decodeURIComponent(key) : null;
	} catch {
		return null;
	}
}

export function createObjectStorageSignedUrl(
	client: S3Client,
	command: object,
	expiresIn: number,
): Promise<string> {
	const presign = getSignedUrl as unknown as (
		presignClient: S3Client,
		presignCommand: object,
		options: { expiresIn: number },
	) => Promise<string>;
	return presign(client, command, { expiresIn });
}

import { AppError } from '../../middleware/error'
import type { AppContext } from '../../types'
import {
	isSelectableMuseModel,
	listMuseModels,
	type MuseModelDto,
} from './muse-models.service'
import { VIDEO_ANALYSIS_CAPABILITY_TAG } from '../billing/video-analysis-upfront-pricing'

export { VIDEO_ANALYSIS_CAPABILITY_TAG } from '../billing/video-analysis-upfront-pricing'

const normalizeIdentifier = (value: unknown): string =>
	typeof value === 'string' ? value.trim().toLowerCase() : ''

export const supportsVideoAnalysis = (model: Pick<MuseModelDto, 'tags'>): boolean =>
	model.tags.some((rawTag) => rawTag.trim().toLowerCase() === VIDEO_ANALYSIS_CAPABILITY_TAG)

const findRequestedModel = (
	models: readonly MuseModelDto[],
	requestedModel: string,
): MuseModelDto | null => {
	const requested = normalizeIdentifier(requestedModel)
	if (!requested) return null
	return models.find((model) => {
		const identifiers = new Set([
			model.modelName,
			model.requestModelKey,
			...model.routingAliases,
		].map(normalizeIdentifier).filter(Boolean))
		return identifiers.has(requested)
	}) ?? null
}

const listSelectableVideoAnalysisModels = async (
	c: AppContext,
	fresh: boolean,
): Promise<MuseModelDto[]> => {
	const models = await listMuseModels(c.env, {
		enabled: true,
		kind: 'text',
		...(fresh ? { fresh: true } : {}),
	})
	return models.filter((model) =>
		isSelectableMuseModel(model)
		&& supportsVideoAnalysis(model)
		&& model.videoAnalysisPricing?.enabled === true
		&& model.videoAnalysisPricing?.mode === "duration_metered"
		&& Number.isFinite(model.videoAnalysisPricing?.priceCnyPerSecond)
		&& (model.videoAnalysisPricing?.priceCnyPerSecond ?? 0) > 0)
}

/**
 * Resolve only the exact model selected from the live system catalog. A fresh
 * read invalidates stale catalog state; it never substitutes a different model.
 */
export const requireSelectableVideoAnalysisModel = async (
	c: AppContext,
	requestedModelValue: unknown,
): Promise<MuseModelDto> => {
	const requestedModel = typeof requestedModelValue === 'string'
		? requestedModelValue.trim()
		: ''
	if (!requestedModel) {
		throw new AppError('视频分析必须指定系统模型目录返回的精确模型', {
			status: 400,
			code: 'video_analysis_model_required',
		})
	}

	let models = await listSelectableVideoAnalysisModels(c, false)
	let matched = findRequestedModel(models, requestedModel)
	if (!matched) {
		models = await listSelectableVideoAnalysisModels(c, true)
		matched = findRequestedModel(models, requestedModel)
	}
	if (!matched) {
			throw new AppError('视频分析模型不可用：号池目录中没有声明视频分析能力并配置按时长计费的该模型', {
			status: 400,
			code: 'video_analysis_model_unavailable',
			details: { requestedModel },
		})
	}
	return matched
}

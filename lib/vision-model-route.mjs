/**
 * Canonical DSH visual route resolution.
 * Keep this precedence aligned with the actual Headless overlay:
 * explicit visual route -> plugin-wide default -> current DSH selection.
 */
import {withDefaultModelEffort} from './model-routing.mjs'

const value = x => typeof x === 'string' ? x.trim() : ''
const selected = (selection, a, b) => value(selection?.[a]) || value(selection?.[b])

// Go local is a Host runtime property, not the client user agent. Keep a
// deliberately selected/active model; only replace the unconfigured old default.
export function defaultVisionMode(goLocal=false) {
  return goLocal ? 'independent_dsh' : 'independent_native'
}
export function applyVisionModeDefault(config,{goLocal=false,explicit=false}={}) {
  if(goLocal&&!explicit&&config.visionMode==='independent_native'&&
    config.visionEnabled!==true&&!value(config.visionLocalModel))
    config.visionMode=defaultVisionMode(true)
  return config
}

export function resolveVisionModelRoute(config = {}, selection = {}) {
  const explicitProvider = value(config.visionModelProvider)
  const explicitModel = value(config.visionModelId)
  const defaultProvider = value(config.pluginDefaultModelProvider)
  const defaultModel = value(config.pluginDefaultModelId)
  const hostProvider = selected(selection, 'provider', 'providerId')
  const hostModel = selected(selection, 'model', 'modelId')
  const provider = explicitProvider || defaultProvider || hostProvider
  const model = explicitModel || defaultModel || hostModel
  const videoProvider=value(config.videoModelProvider)||defaultProvider||hostProvider
  const videoModel=value(config.videoModelId)||defaultModel||hostModel
  const reasoningEffort = value(config.visionReasoningEffort) ||
    (provider===videoProvider&&model===videoModel?value(config.videoReasoningEffort):'') ||
    withDefaultModelEffort(config,{provider,model}).reasoningEffort || ''
  const providerSource = explicitProvider ? 'vision' : defaultProvider ? 'default' : hostProvider ? 'host' : 'missing'
  const modelSource = explicitModel ? 'vision' : defaultModel ? 'default' : hostModel ? 'host' : 'missing'
  const source = providerSource === modelSource ? providerSource :
    providerSource === 'missing' || modelSource === 'missing' ? 'incomplete' : 'mixed'
  return {
    mode: config.visionMode === 'independent_native' ? 'independent_native' : config.visionMode === 'independent_local' ? 'independent_local' : 'independent_dsh',
    provider, model, reasoningEffort, source,
    complete: Boolean(provider && model),
    explicitProvider: Boolean(explicitProvider),
    explicitModel: Boolean(explicitModel),
  }
}

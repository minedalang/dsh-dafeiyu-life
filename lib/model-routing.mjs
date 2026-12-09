/** DSH headless 模型配置：保持原始字符串，不限制各模型的思考深度写法。 */
export function effectiveModelSelection(selection={}, custom={}, yq=(s)=>JSON.stringify(String(s))) {
  const provider = String(custom.provider || selection?.provider || selection?.providerId || '').trim();
  const model = String(custom.model || selection?.model || selection?.modelId || '').trim();
  const effort = String(Object.prototype.hasOwnProperty.call(custom,'reasoningEffort')?(custom.reasoningEffort??''):(selection?.reasoningEffort||'')).trim();
  if (!provider || !model) {
    if (custom.provider || custom.model || custom.reasoningEffort) throw new Error('缺少可用的 provider/model；请填写模型提供方与模型ID，或设置 DSH 默认模型');
    return [];
  }
  if ([provider,model,effort].some(x=>/[\r\n\0]/.test(x))) throw new Error('模型字段不能包含换行');
  // 支持不同供应商的思考深度写法：普通字符串、数字、布尔值及 JSON 对象/数组。
  let effortYaml = '';
  if (effort) {
    try {
      const parsed=JSON.parse(effort);
      effortYaml=typeof parsed==='string'?yq(parsed):JSON.stringify(parsed);
    } catch {
      if (/^[\[{]/.test(effort)) throw new Error('思考深度 JSON 格式错误');
      effortYaml=yq(effort);
    }
  }
  return ['- id: agent-default-model', '  config:', '    provider: '+yq(provider), '    model: '+yq(model), ...(effortYaml?['    reasoningEffort: '+effortYaml]:[]), ''];
}

/** Inherit plugin default thinking only for the actual configured default pair. */
export function withDefaultModelEffort(config={}, route={}) {
  if(String(route.reasoningEffort??'').trim() || !config.pluginDefaultModelProvider || !config.pluginDefaultModelId ||
    route.provider!==config.pluginDefaultModelProvider || route.model!==config.pluginDefaultModelId) return route;
  return {...route,reasoningEffort:String(config.pluginDefaultModelReasoningEffort??'medium').trim()};
}

// An exact host model lookup can distinguish an unreported catalog from a model
// with no reasoning parameter. Never infer support from a provider or model name.
export async function checkModelEffort({provider, model, effort, llm, headless}) {
  if (!provider || !model || !effort) return
  let supported
  if (headless?.kind === 'custom') {
    if (headless.headlessModel?.reasoningEffortsDeclared) supported = headless.headlessModel.reasoningEfforts
  } else if (typeof llm?.resolveModelInfo === 'function') {
    let info
    try { info = await llm.resolveModelInfo(provider, model, AbortSignal.timeout(5000)) }
    catch { return } // An older/offline adapter can still be configured.
    if (info?.provider !== provider || info?.id !== model) return
    if (info.reasoning === undefined) supported = []
    else if (Array.isArray(info.reasoning?.efforts)) supported = info.reasoning.efforts.map(level => level.id)
  }
  if (!Array.isArray(supported)) return
  let requested = effort
  try { const value = JSON.parse(effort); if (typeof value === 'string') requested = value } catch {}
  if (!supported.includes(requested)) {
    const hint = supported.length ? '可用等级为 ' + supported.join('、') : '此模型不接受思考等级参数，请清空等级并检查继承的默认设置'
    throw Error(provider + ' / ' + model + ' 不支持当前思考等级。' + hint + '。')
  }
}

import {createHash} from 'node:crypto'

export const MAIN_SESSION_WORK_COMMAND = 'fishforce'
export const MAIN_SESSION_WORK_MAX_CHARS = 1999

const cleanTask = value => typeof value === 'string' ? value.trim() : ''
// Only the native command handler can establish a binding. Keep task content
// out of the retained proof and let destroyed Agent instances be collected.
const trustedWorkMessageBindings = new WeakMap()
const messageTask = message => typeof message?.content === 'string' ? message.content :
  Array.isArray(message?.content) && message.content.length === 1 &&
  message.content[0]?.type === 'text' && typeof message.content[0].text === 'string' ? message.content[0].text : null
const taskDigest = text => createHash('sha256').update(text, 'utf16le').digest('hex')

function commandRunRecorded(agent, commandId) {
  if (typeof commandId !== 'string' || !commandId || commandId.length > 180) return false
  try {
    const events = agent?.session?.snapshotEvents?.()
    return Array.isArray(events) && events.some(event =>
      event?.type === 'command/run' &&
      event?.data?.name === MAIN_SESSION_WORK_COMMAND &&
      event?.data?.commandId === commandId &&
      event?.data?.source?.kind === 'user')
  } catch { return false }
}

export function trustedMainSessionWorkCommandId(agent, message) {
  if (message?.role !== 'user' || message?.source?.kind !== 'user') return ''
  if (typeof message.id !== 'string' || !message.id) return ''
  const binding = trustedWorkMessageBindings.get(agent)?.get(message.id)
  if (!binding) return ''
  const marker = message.source.workCommandId
  if (marker !== undefined && marker !== binding.commandId) return ''
  const text = messageTask(message)
  if (text === null || taskDigest(text) !== binding.digest) return ''
  return commandRunRecorded(agent,binding.commandId)?binding.commandId:''
}

/** A work-mode user message is trusted only when it is bound to a real DSH
 * /fishforce command/run event from the human command source in this exact Agent. */
export function isTrustedMainSessionWorkMessage(agent, message) {
  return Boolean(trustedMainSessionWorkCommandId(agent,message))
}

// End the existing in-memory authorization when its owner turn ends or is replaced.
export function revokeMainSessionWorkMessage(agent, messageId) {
  if (typeof messageId === 'string' && messageId) trustedWorkMessageBindings.get(agent)?.delete(messageId)
}

function bindTrustedWorkMessage(agent,message,commandId,task){
  if(typeof message?.id!=='string'||!message.id||typeof commandId!=='string'||!commandId||
    message.role!=='user'||message.source?.kind!=='user'||messageTask(message)!==task||
    (message.source.workCommandId!==undefined&&message.source.workCommandId!==commandId))return false
  let bindings=trustedWorkMessageBindings.get(agent)
  if(!bindings){bindings=new Map();trustedWorkMessageBindings.set(agent,bindings)}
  if(bindings.has(message.id))return false
  bindings.set(message.id,{commandId,digest:taskDigest(task)})
  while(bindings.size>256)bindings.delete(bindings.keys().next().value)
  return true
}

/** Register the native DSH slash command when the interactive command service
 * exists. ACP/headless compositions without commands keep the plugin active. */
export function registerMainSessionWorkCommand({
  ctx,
  boundAgent,
  isBoundAgent = () => false,
  createUserMessage,
  isPersonaEnabled = () => false,
  logger = console,
} = {}) {
  let commands = null
  try { commands = ctx?.get?.('commands') || ctx?.commands || null } catch {}
  if (typeof commands?.register !== 'function' || typeof createUserMessage !== 'function') return null

  // Native registries can shadow global commands. Never claim an occupied name.
  try {
    if (!boundAgent || typeof commands.find !== 'function' || commands.find(boundAgent, MAIN_SESSION_WORK_COMMAND)) {
      logger.warn?.('大肥鱼 /fishforce 命令名称已占用或无法核验，未注册。')
      return null
    }
  } catch { return null }
  const dispose = commands.register({
    name: MAIN_SESSION_WORK_COMMAND,
    description: '强制执行一项当前主 Session 工作委托',
    input: {hint: '描述需要完成的工作'},
    recordInput: false,
    handler: async ({agent, rawInput, signal, commandId} = {}) => {
      const task = cleanTask(rawInput)
      if (!task) return {kind: 'error', text: '用法：/fishforce 描述需要完成的工作'}
      if (task.length > MAIN_SESSION_WORK_MAX_CHARS || /[\u0000]/.test(task))
        return {kind: 'error', text: `工作委托需为 1–${MAIN_SESSION_WORK_MAX_CHARS} 个字符。`}
      if (signal?.aborted) return {kind: 'error', text: '工作委托未排入：命令已取消。'}
      let persona = false
      try { persona = isPersonaEnabled() === true } catch {}
      if (!persona || isBoundAgent(agent) !== true)
        return {kind: 'error', text: '该命令仅能在已绑定并启用大肥鱼人格的主 Session 中使用。'}
      if (typeof agent?.steer !== 'function' || !commandRunRecorded(agent, commandId))
        return {kind: 'error', text: '当前 DSH 主 Session 未提供可验证的命令来源或任务队列，未执行。'}

      const message = createUserMessage({
        source: {kind: 'user', workCommandId: commandId},
        content: [{type: 'text', text: task}],
      })
      if(!bindTrustedWorkMessage(agent,message,commandId,task))return {kind:'error',text:'宿主未生成可验证的任务消息，未执行。'}
      try {
        await agent.steer(message)
        return {kind: 'success', text: '已接收强制工作委托，任务已排入当前主 Session。'}
      } catch (error) {
        if(typeof message?.id==='string')revokeMainSessionWorkMessage(agent,message.id)
        try { logger.warn?.('大肥鱼 /fishforce 委托入队失败：' + String(error?.message || error).slice(0, 120)) } catch {}
        return {kind: 'error', text: '工作委托未能排入当前主 Session；没有开始执行。'}
      }
    },
  })
  return typeof dispose === 'function' ? dispose : () => {}
}

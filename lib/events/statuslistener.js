const pendingStatuses = new Map()
const deletedStatuses = new Map()
const processedStatuses = new Map()
const queuedStatuses = new Set()
const statusQueue = []
const STATUS_DEBOUNCE_MS = 2000
const STATUS_ACTION_GAP_MS = 1500
const STATUS_DEDUP_TTL_MS = 60 * 60 * 1000
const STATUS_CACHE_LIMIT = 1000
let processingStatusQueue = false

function trimDeletedStatuses(now = Date.now()) {
    for (const cache of [deletedStatuses, processedStatuses]) {
        for (const [id, storedAt] of cache) {
            if (now - storedAt >= STATUS_DEDUP_TTL_MS) cache.delete(id)
        }
        while (cache.size > STATUS_CACHE_LIMIT) {
            cache.delete(cache.keys().next().value)
        }
    }
}

async function processStatus(EliteProTech, statusKey, participantJid) {
    if (global.autoViewStatus) {
        try {
            await EliteProTech.readMessages([statusKey])
        } catch (error) {
            console.warn('[STATUS] Auto-view failed:', error?.message || error)
        }
    }

    if (global.autoLikeStatus) {
        try {
            const emojis = global.autoLikeStatusEmojis?.filter(Boolean) || ['💚']
            const emoji = emojis[Math.floor(Math.random() * emojis.length)]
            await EliteProTech.sendMessage('status@broadcast', {
                react: { text: emoji, key: statusKey }
            }, { statusJidList: [participantJid] })
        } catch (error) {
            console.warn('[STATUS] Auto-like failed:', error?.message || error)
        }
    }
}

async function drainStatusQueue() {
    if (processingStatusQueue) return
    processingStatusQueue = true

    try {
        while (statusQueue.length) {
            const item = statusQueue.shift()
            queuedStatuses.delete(item.statusKey.id)
            if (deletedStatuses.has(item.statusKey.id)) continue
            if (item.socket?.ws?.isOpen === false) continue

            processedStatuses.set(item.statusKey.id, Date.now())
            trimDeletedStatuses()
            await processStatus(item.socket, item.statusKey, item.participantJid)

            if (statusQueue.length) {
                await new Promise(resolve => setTimeout(resolve, STATUS_ACTION_GAP_MS))
            }
        }
    } finally {
        processingStatusQueue = false
        if (statusQueue.length) {
            void drainStatusQueue().catch(error => console.error('[STATUS] Queue processing failed:', error?.message || error))
        }
    }
}

let handler = async (EliteProTech, data) => {
    if (Array.isArray(data)) {
        for (const update of data) {
            if (update?.key?.remoteJid !== 'status@broadcast' || !update.update?.messageStubType) continue
            const id = update.key.id
            if (!id) continue
            const pending = pendingStatuses.get(id)
            if (pending) {
                clearTimeout(pending.timer)
                pendingStatuses.delete(id)
            }
            deletedStatuses.set(id, Date.now())
            trimDeletedStatuses()
        }
        return
    }

    const { messages } = data || {}
    const statusMessages = (messages || []).filter(raw => raw.key?.remoteJid === 'status@broadcast')
    if (!global.autoViewStatus && !global.autoLikeStatus) return

    for (const raw of statusMessages) {
        if (raw.key?.remoteJid !== 'status@broadcast' || raw.key?.fromMe) continue
        const participantJid = raw.key.participantAlt || raw.key.participant
        const participantKeyJid = raw.key.participant || raw.key.participantAlt
        if (!raw.message || raw.message.protocolMessage || raw.messageStubType) continue

        const msgId = raw.key.id
        trimDeletedStatuses()
        if (!msgId || !participantJid || !participantKeyJid) continue
        if (pendingStatuses.has(msgId) || queuedStatuses.has(msgId) || deletedStatuses.has(msgId) || processedStatuses.has(msgId)) continue

        const statusKey = {
            remoteJid: 'status@broadcast',
            id: msgId,
            fromMe: false,
            participant: participantKeyJid
        }

        const timer = setTimeout(() => {
            pendingStatuses.delete(msgId)
            if (deletedStatuses.has(msgId)) return
            queuedStatuses.add(msgId)
            statusQueue.push({ socket: EliteProTech, statusKey, participantJid })
            while (statusQueue.length > STATUS_CACHE_LIMIT) {
                const dropped = statusQueue.shift()
                if (dropped) queuedStatuses.delete(dropped.statusKey.id)
            }
            void drainStatusQueue().catch(error => console.error('[STATUS] Queue processing failed:', error?.message || error))
        }, STATUS_DEBOUNCE_MS)
        pendingStatuses.set(msgId, { timer })
        while (pendingStatuses.size > STATUS_CACHE_LIMIT) {
            const oldestId = pendingStatuses.keys().next().value
            clearTimeout(pendingStatuses.get(oldestId)?.timer)
            pendingStatuses.delete(oldestId)
        }
    }
}

handler.on = ['messages.upsert', 'messages.update']

export default handler

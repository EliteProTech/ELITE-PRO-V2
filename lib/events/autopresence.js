const pendingTyping = new Map()
const lastPresenceUpdate = new Map()
const PRESENCE_COOLDOWN_MS = 700
const TYPING_DELAY_MS = 700
const PRESENCE_CACHE_LIMIT = 500

function trimPresenceCache(now) {
    for (const [chat, timestamp] of lastPresenceUpdate) {
        if (now - timestamp > 10 * 60 * 1000) lastPresenceUpdate.delete(chat)
    }
    while (lastPresenceUpdate.size > PRESENCE_CACHE_LIMIT) {
        lastPresenceUpdate.delete(lastPresenceUpdate.keys().next().value)
    }
}

async function sendPresence(EliteProTech, state, chat) {
    if (EliteProTech.ws?.isOpen === false || typeof EliteProTech.sendPresenceUpdate !== 'function') return
    try {
        await EliteProTech.sendPresenceUpdate(state, chat)
    } catch {}
}

function scheduleTyping(EliteProTech, chat) {
    const previous = pendingTyping.get(chat)
    if (previous) clearTimeout(previous)
    if (!previous && pendingTyping.size >= PRESENCE_CACHE_LIMIT) {
        const oldestChat = pendingTyping.keys().next().value
        clearTimeout(pendingTyping.get(oldestChat))
        pendingTyping.delete(oldestChat)
    }

    const timer = setTimeout(() => {
        pendingTyping.delete(chat)
        if (global.autoRecordType) void sendPresence(EliteProTech, 'composing', chat)
    }, TYPING_DELAY_MS)
    pendingTyping.set(chat, timer)
}

let handler = (EliteProTech, { messages, type }) => {
    if (type !== 'notify') return
    const sentChats = new Set()
    const now = Date.now()
    trimPresenceCache(now)

    for (const raw of messages || []) {
        const primaryChat = raw.key?.remoteJid
        const alternateChat = raw.key?.remoteJidAlt
        if (!primaryChat || primaryChat === 'status@broadcast' || primaryChat.endsWith('@newsletter')) continue
        if (alternateChat?.endsWith('@newsletter') || raw.key?.fromMe || !raw.message || raw.message.protocolMessage || raw.messageStubType) continue
        const chat = alternateChat || primaryChat
        if (sentChats.has(chat)) continue
        sentChats.add(chat)

        if (global.autoRecordType) {
            const lastSent = lastPresenceUpdate.get(chat) || 0
            if (now - lastSent >= PRESENCE_COOLDOWN_MS) {
                lastPresenceUpdate.delete(chat)
                lastPresenceUpdate.set(chat, now)
                void sendPresence(EliteProTech, 'recording', chat)
            }
            scheduleTyping(EliteProTech, chat)
            continue
        }

        const state = global.autoRecording ? 'recording' : global.autoTyping ? 'composing' : null
        if (!state || now - (lastPresenceUpdate.get(chat) || 0) < PRESENCE_COOLDOWN_MS) continue
        lastPresenceUpdate.delete(chat)
        lastPresenceUpdate.set(chat, now)
        void sendPresence(EliteProTech, state, chat)
    }
}

handler.on = 'messages.upsert'

export default handler

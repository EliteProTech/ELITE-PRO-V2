const pendingTyping = new Map()
const lastPresenceUpdate = new Map()
const PRESENCE_COOLDOWN_MS = 700
const TYPING_DELAY_MS = 700
const PRESENCE_CACHE_LIMIT = 500
const presenceDiagnostics = process.env.DIAGNOSTIC_LOG_PRESENCE === 'true'

function presenceChatKind(jid) {
    if (!jid) return 'unknown'
    if (jid.endsWith('@g.us')) return 'group'
    if (jid.endsWith('@newsletter')) return 'newsletter'
    if (jid.endsWith('@s.whatsapp.net') || jid.endsWith('@lid')) return 'dm'
    return 'other'
}

function trimPresenceCache(now) {
    for (const [chat, timestamp] of lastPresenceUpdate) {
        if (now - timestamp > 10 * 60 * 1000) lastPresenceUpdate.delete(chat)
    }
    while (lastPresenceUpdate.size > PRESENCE_CACHE_LIMIT) {
        lastPresenceUpdate.delete(lastPresenceUpdate.keys().next().value)
    }
}

async function sendPresence(EliteProTech, state, chat) {
    const target = { state, chatType: presenceChatKind(chat) }
    if (EliteProTech.ws?.isOpen === false) {
        if (presenceDiagnostics) console.info(`[DIAG:PRESENCE] skipped ${JSON.stringify({ ...target, reason: 'socket-closed' })}`)
        return
    }
    if (typeof EliteProTech.sendPresenceUpdate !== 'function') {
        if (presenceDiagnostics) console.info(`[DIAG:PRESENCE] skipped ${JSON.stringify({ ...target, reason: 'method-unavailable' })}`)
        return
    }
    try {
        await EliteProTech.sendPresenceUpdate(state, chat)
        if (presenceDiagnostics) console.info(`[DIAG:PRESENCE] sent ${JSON.stringify(target)}`)
    } catch (error) {
        if (presenceDiagnostics) console.warn(`[DIAG:PRESENCE] failed ${JSON.stringify({ ...target, reason: error?.message || String(error) })}`)
    }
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
    if (type !== 'notify') {
        if (presenceDiagnostics) console.info(`[DIAG:PRESENCE] ignored-upsert ${JSON.stringify({ type: type || 'unknown' })}`)
        return
    }
    if (presenceDiagnostics) {
        console.info(`[DIAG:PRESENCE] upsert ${JSON.stringify({
            type,
            count: messages?.length || 0,
            autoRecording: Boolean(global.autoRecording),
            autoTyping: Boolean(global.autoTyping),
            autoRecordType: Boolean(global.autoRecordType)
        })}`)
    }
    if (!global.autoRecording && !global.autoTyping && !global.autoRecordType) {
        if (presenceDiagnostics) console.info('[DIAG:PRESENCE] no-action reason=all-presence-options-off')
        return
    }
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

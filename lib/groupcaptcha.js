import { randomInt, randomUUID } from 'node:crypto'
import { readDatabaseJson, writeDatabaseJson } from './persistence.js'
import { getGroupSettings } from './groupsettings.js'
import { getGroupMetadata, smsg } from './myfunc.js'

const DATABASE_KEY = 'group-captcha-pending.json'
const DEFAULT_TIMEOUT_MS = 120000
const RETRY_KICK_MS = 60000
const JOIN_SETTLE_MS = 1500
const MAX_PENDING = 5000
const timers = new Map()
let pendingState

function getState() {
    if (!pendingState) {
        const value = readDatabaseJson(DATABASE_KEY, {})
        pendingState = value && typeof value === 'object' && !Array.isArray(value) ? value : {}
    }
    return pendingState
}

function saveState() {
    writeDatabaseJson(DATABASE_KEY, getState())
}

function makeTimerKey(group, userKey) {
    return `${group}\u0000${userKey}`
}

function formatTimeout(milliseconds) {
    const minutes = milliseconds / 60000
    return Number.isInteger(minutes) ? `${minutes} minute${minutes === 1 ? '' : 's'}` : `${milliseconds / 1000} seconds`
}

function getGroupRecords(group) {
    const state = getState()
    if (!state[group] || typeof state[group] !== 'object' || Array.isArray(state[group])) {
        state[group] = {}
    }
    return state[group]
}

function removeRecord(group, userKey) {
    const timerKey = makeTimerKey(group, userKey)
    const timer = timers.get(timerKey)
    if (timer) clearTimeout(timer)
    timers.delete(timerKey)

    const state = getState()
    if (!state[group]?.[userKey]) return
    delete state[group][userKey]
    if (!Object.keys(state[group]).length) delete state[group]
    saveState()
}

function normalizeJid(socket, jid) {
    if (!jid || typeof jid !== 'string') return null
    try {
        return socket.decodeJid(jid)
    } catch {
        return jid
    }
}

async function getParticipantIds(socket, participant) {
    const values = typeof participant === 'string'
        ? [participant]
        : [participant?.phoneNumber, participant?.id, participant?.lid]
    const ids = new Set(values.map(value => normalizeJid(socket, value)).filter(Boolean))

    for (const jid of [...ids]) {
        if (!jid.endsWith('@lid') || typeof socket.resolveLidToJid !== 'function') continue
        try {
            const resolved = normalizeJid(socket, await socket.resolveLidToJid(jid))
            if (resolved) ids.add(resolved)
        } catch {}
    }

    return [...ids]
}

function memberIsBot(socket, ids) {
    const botIds = [socket.user?.id, socket.user?.lid]
        .map(jid => normalizeJid(socket, jid))
        .filter(Boolean)
    return ids.some(id => botIds.includes(id))
}

function recordMatches(record, ids) {
    return (record.aliases || []).some(alias => ids.includes(alias))
}

function pendingRecord(group, userKey) {
    return getState()[group]?.[userKey] || null
}

function scheduleExpiry(socket, group, userKey, record, delay = null) {
    const timerKey = makeTimerKey(group, userKey)
    const previous = timers.get(timerKey)
    if (previous) clearTimeout(previous)

    const wait = delay === null ? Math.max(0, record.expiresAt - Date.now()) : delay
    const timer = setTimeout(() => {
        timers.delete(timerKey)
        void expireVerification(socket, group, userKey, record.challengeId)
    }, Math.min(wait, 2147483647))
    timers.set(timerKey, timer)
}

async function expireVerification(socket, group, userKey, challengeId) {
    const record = pendingRecord(group, userKey)
    if (!record || record.challengeId !== challengeId) return

    if (!getGroupSettings(group).captchaVerification) {
        removeRecord(group, userKey)
        return
    }

    if (record.expiresAt > Date.now()) {
        scheduleExpiry(socket, group, userKey, record)
        return
    }

    if (socket?.ws?.isOpen === false) return

    record.state = 'kicking'
    saveState()

    try {
        const result = await socket.groupParticipantsUpdate(group, [record.userJid], 'remove')
        const failed = Array.isArray(result) && result.find(item => item?.status && String(item.status) !== '200')
        if (failed) throw new Error(`WhatsApp returned status ${failed.status}.`)
        removeRecord(group, userKey)
    } catch (error) {
        record.state = 'pending'
        saveState()
        console.error('[CAPTCHA] Member removal failed:', error?.message || error)
        if (socket?.ws?.isOpen !== false) scheduleExpiry(socket, group, userKey, record, RETRY_KICK_MS)
    }
}

export async function startCaptchaForParticipant(socket, group, participant) {
    const settings = getGroupSettings(group)
    if (!settings.captchaVerification) return false

    const aliases = await getParticipantIds(socket, participant)
    if (!aliases.length || memberIsBot(socket, aliases)) return false

    await new Promise(resolve => setTimeout(resolve, JOIN_SETTLE_MS))
    const metadata = await getGroupMetadata(socket, group, true).catch(() => null)
    const groupParticipants = metadata?.participants
    if (Array.isArray(groupParticipants) && groupParticipants.length) {
        const isStillMember = groupParticipants.some(entry => {
            const ids = [entry?.id, entry?.lid, entry?.phoneNumber]
                .map(jid => normalizeJid(socket, jid))
                .filter(Boolean)
            return aliases.some(alias => ids.includes(alias))
        })
        if (!isStillMember) {
            return false
        }
    }

    const userJid = typeof participant === 'string'
        ? aliases.find(jid => jid.endsWith('@s.whatsapp.net')) || aliases[0]
        : normalizeJid(socket, participant?.phoneNumber || participant?.id || participant?.lid) || aliases[0]
    const records = getGroupRecords(group)
    const existing = Object.entries(records).find(([, record]) => recordMatches(record, aliases))
    if (existing) {
        scheduleExpiry(socket, group, existing[0], existing[1])
        return false
    }
    if (Object.values(records).length >= MAX_PENDING) return false

    const left = randomInt(2, 10)
    const right = randomInt(2, 10)
    const timeout = Number(settings.captchaTimeoutMs) || DEFAULT_TIMEOUT_MS
    const userKey = userJid
    const record = {
        userJid,
        aliases,
        answer: String(left + right),
        attempts: 0,
        expiresAt: Date.now() + timeout,
        challengeId: randomUUID(),
        state: 'pending'
    }

    records[userKey] = record
    saveState()

    try {
        const sent = await socket.sendMessage(group, {
            text: `🛡️ *Join verification*\n@${userJid.split('@')[0]}, solve *${left} + ${right}* and reply to this message with the answer within ${formatTimeout(timeout)}. You will be removed if you do not verify in time.`,
            mentions: [userJid]
        })
        record.challengeMessageId = sent?.key?.id || null
        saveState()
        scheduleExpiry(socket, group, userKey, record)
        return true
    } catch (error) {
        removeRecord(group, userKey)
        console.error('[CAPTCHA] Challenge send failed:', error?.message || error)
        return false
    }
}

export function cancelGroupCaptcha(group) {
    const records = getState()[group] || {}
    for (const userKey of Object.keys(records)) {
        const timerKey = makeTimerKey(group, userKey)
        const timer = timers.get(timerKey)
        if (timer) clearTimeout(timer)
        timers.delete(timerKey)
    }
    if (getState()[group]) {
        delete getState()[group]
        saveState()
    }
}

export function cancelParticipantCaptcha(socket, group, participant) {
    return getParticipantIds(socket, participant).then(aliases => {
        const records = getGroupRecords(group)
        for (const [userKey, record] of Object.entries(records)) {
            if (recordMatches(record, aliases)) removeRecord(group, userKey)
        }
    })
}

export function resumeGroupCaptchas(socket) {
    for (const [group, records] of Object.entries(getState())) {
        if (!getGroupSettings(group).captchaVerification) {
            cancelGroupCaptcha(group)
            continue
        }
        for (const [userKey, record] of Object.entries(records || {})) {
            if (!record?.challengeId || !record?.challengeMessageId || !record?.userJid || !Array.isArray(record.aliases)) {
                removeRecord(group, userKey)
                continue
            }
            scheduleExpiry(socket, group, userKey, record)
        }
    }
}

export function shouldHandleCaptchaEvent(eventName, update) {
    if (eventName === 'group-participants.update') {
        const group = update?.id
        if (!group) return false
        if (update.action === 'add') return getGroupSettings(group).captchaVerification === true
        return ['remove', 'leave'].includes(update.action) && Object.keys(getState()[group] || {}).length > 0
    }

    if (eventName === 'connection.update') {
        return update?.connection === 'open' && Object.values(getState()).some(records => Object.keys(records || {}).length > 0)
    }

    if (eventName === 'messages.upsert') {
        if (update?.type !== 'notify') return false
        return (update.messages || []).some(raw => {
            const group = raw?.key?.remoteJid
            return Boolean(
                raw?.message &&
                !raw.key?.fromMe &&
                group?.endsWith('@g.us') &&
                Object.keys(getState()[group] || {}).length > 0 &&
                getGroupSettings(group).captchaVerification
            )
        })
    }

    return false
}

export async function verifyCaptcha(socket, message, answer, replyToMessageId) {
    const group = message.chat
    const aliases = [message.sender, message.senderLid, message.key?.participant, message.key?.participantAlt]
        .map(jid => normalizeJid(socket, jid))
        .filter(Boolean)
    const records = getGroupRecords(group)
    const match = Object.entries(records).find(([, record]) => recordMatches(record, aliases))
    if (!match) return { status: 'not-pending' }

    const [userKey, record] = match
    if (!replyToMessageId || replyToMessageId !== record.challengeMessageId) return { status: 'wrong-prompt' }
    if (record.state === 'kicking' || Date.now() >= record.expiresAt) {
        scheduleExpiry(socket, group, userKey, record, 0)
        return { status: 'expired' }
    }

    if (String(answer || '').trim() !== record.answer) {
        record.attempts = (Number(record.attempts) || 0) + 1
        saveState()
        return { status: 'wrong', attempts: record.attempts }
    }

    removeRecord(group, userKey)
    return { status: 'verified' }
}

export async function processCaptchaEvent(socket, update) {
    if (Array.isArray(update?.messages)) {
        if (update.type !== 'notify') return
        for (const raw of update.messages) {
            if (!raw?.message || raw.key?.fromMe) continue
            const group = raw.key?.remoteJid
            if (!group?.endsWith('@g.us')) continue
            const records = getState()[group]
            if (!records || !Object.keys(records).length || !getGroupSettings(group).captchaVerification) continue
            let message
            try {
                message = await smsg(socket, raw)
            } catch {
                continue
            }
            if (!message.isGroup || !/^\d{1,4}$/.test(String(message.text || '').trim())) continue
            const result = await verifyCaptcha(socket, message, message.text, message.quoted?.id)
            if (result.status === 'verified') {
                await socket.sendMessage(message.chat, { text: '✅ Verification complete. You can stay in the group.' }, { quoted: message }).catch(() => {})
            } else if (result.status === 'wrong') {
                await socket.sendMessage(message.chat, { text: '❌ That answer is incorrect. Reply to the captcha with the correct answer before your timer expires.' }, { quoted: message }).catch(() => {})
            } else if (result.status === 'expired') {
                await socket.sendMessage(message.chat, { text: '⌛ Your verification time expired. Removal is underway.' }, { quoted: message }).catch(() => {})
            }
        }
        return
    }

    if (update?.connection === 'open') {
        resumeGroupCaptchas(socket)
        return
    }

    const { id, participants, action } = update || {}
    if (!id || !Array.isArray(participants)) return

    if (action === 'add') {
        for (const participant of participants) {
            await startCaptchaForParticipant(socket, id, participant)
        }
        return
    }

    if (['remove', 'leave'].includes(action)) {
        for (const participant of participants) {
            await cancelParticipantCaptcha(socket, id, participant)
        }
    }
}

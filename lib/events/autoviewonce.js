import { downloadContentFromMessage } from '@whiskeysockets/baileys'
import { getGroupMetadata } from '../myfunc.js'

const MESSAGE_WRAPPERS = [
    'ephemeralMessage',
    'viewOnceMessage',
    'viewOnceMessageV2',
    'viewOnceMessageV2Extension',
    'documentWithCaptionMessage',
    'editedMessage',
    'deviceSentMessage'
]
const VIEW_ONCE_CONTENT_TYPES = [
    'conversation',
    'extendedTextMessage',
    'imageMessage',
    'videoMessage',
    'audioMessage',
    'documentMessage',
    'stickerMessage'
]
const processed = new Set()
const inFlight = new Set()
const PROCESSED_LIMIT = 1000

function getViewOnceContentType(message) {
    return VIEW_ONCE_CONTENT_TYPES.find(type => Object.hasOwn(message || {}, type)) || null
}

function unwrapViewOnce(message) {
    let current = message
    let isViewOnce = false

    for (let depth = 0; current && depth < 10; depth++) {
        const wrapper = MESSAGE_WRAPPERS.find(key => current[key]?.message)
        if (!wrapper) {
            const mediaMarkedViewOnce = ['imageMessage', 'videoMessage', 'audioMessage', 'documentMessage', 'stickerMessage', 'extendedTextMessage']
                .some(type => current[type]?.viewOnce === true)
            return { message: current, isViewOnce: isViewOnce || current.viewOnce === true || mediaMarkedViewOnce }
        }
        if (wrapper.startsWith('viewOnceMessage')) isViewOnce = true
        current = current[wrapper].message
    }

    return { message: current, isViewOnce }
}

async function downloadMedia(content, type) {
    const mediaType = type.replace(/Message$/, '').toLowerCase()
    let lastError
    for (let attempt = 0; attempt < 2; attempt++) {
        try {
            const stream = await downloadContentFromMessage(content, mediaType)
            const chunks = []
            for await (const chunk of stream) chunks.push(chunk)
            const buffer = Buffer.concat(chunks)
            if (!buffer.length) throw new Error('Media download returned an empty file.')
            return buffer
        } catch (error) {
            lastError = error
            if (attempt === 0 && (content?.url || content?.directPath)) {
                await new Promise(resolve => setTimeout(resolve, 400))
            } else {
                break
            }
        }
    }
    throw lastError || new Error('Media download failed.')
}

function getContactName(EliteProTech, jid, fallback) {
    const contact = EliteProTech.contacts?.[jid] || {}
    return contact.name || contact.notify || contact.verifiedName || fallback || jid
}

async function sendCaptureNotice(EliteProTech, destination, notice, captured) {
    try {
        await EliteProTech.sendMessage(destination, { text: notice }, { quoted: captured })
    } catch {}
}

async function sendAutoViewOnce(EliteProTech, entry) {
    const message = entry.message
    const { message: content, isViewOnce } = unwrapViewOnce(message)
    if (!isViewOnce || !content || typeof content !== 'object') return false

    const type = getViewOnceContentType(content)
    if (!type) return false
    const body = content[type]
    const sourceChat = EliteProTech.decodeJid(entry.key.remoteJid)
    const isGroup = sourceChat.endsWith('@g.us')
    const senderJid = EliteProTech.decodeJid(entry.key.participantAlt || entry.key.participant || sourceChat)
    const isSameChat = global.autoViewOnceDestination === 'chat'
    const destination = isSameChat ? sourceChat : EliteProTech.decodeJid(EliteProTech.user?.id)
    if (!destination) return false

    let sourceName = isGroup
        ? EliteProTech.chats?.[sourceChat]?.subject
        : getContactName(EliteProTech, senderJid, entry.pushName)
    if (isGroup && !sourceName) {
        try {
            sourceName = (await getGroupMetadata(EliteProTech, sourceChat))?.subject
        } catch {}
    }
    sourceName ||= sourceChat
    const senderName = getContactName(EliteProTech, senderJid, entry.pushName)
    const notice = isGroup
        ? `📸 *View-once captured*\nGroup: *${sourceName}*\nFrom: ${senderName}`
        : `📸 *View-once captured*\nChat: *${sourceName}*`

    if (type === 'conversation' || type === 'extendedTextMessage') {
        const text = typeof body === 'string' ? body : body?.text
        if (!text) return false
        const captured = await EliteProTech.sendMessage(destination, { text })
        await sendCaptureNotice(EliteProTech, destination, notice, captured)
        return true
    }

    if (!['imageMessage', 'videoMessage', 'audioMessage', 'documentMessage', 'stickerMessage'].includes(type)) return false
    const media = await downloadMedia(body, type)
    if (!media.length) return false

    const caption = body.caption || ''
    let captured
    if (type === 'imageMessage') {
        captured = await EliteProTech.sendMessage(destination, { image: media, mimetype: body.mimetype || 'image/jpeg', caption })
    } else if (type === 'videoMessage') {
        captured = await EliteProTech.sendMessage(destination, { video: media, mimetype: body.mimetype || 'video/mp4', caption })
    } else if (type === 'audioMessage') {
        captured = await EliteProTech.sendMessage(destination, { audio: media, mimetype: body.mimetype || 'audio/mpeg', ptt: Boolean(body.ptt) })
    } else if (type === 'documentMessage') {
        captured = await EliteProTech.sendMessage(destination, {
            document: media,
            mimetype: body.mimetype || 'application/octet-stream',
            fileName: body.fileName || 'view-once-file',
            caption
        })
    } else {
        captured = await EliteProTech.sendMessage(destination, { sticker: media })
    }
    await sendCaptureNotice(EliteProTech, destination, notice, captured)
    return true
}

let handler = async (EliteProTech, { messages, type }) => {
    if (type !== 'notify') return
    if (!global.autoViewOnce) return

    for (const entry of messages || []) {
        const key = entry?.key
        if (!key?.id || key.fromMe || key.remoteJid === 'status@broadcast' || !entry.message) continue

        const id = `${key.remoteJid}:${key.participant || key.participantAlt || ''}:${key.id}`
        if (processed.has(id) || inFlight.has(id)) continue

        const { isViewOnce } = unwrapViewOnce(entry.message)
        if (!isViewOnce) continue

        inFlight.add(id)
        void sendAutoViewOnce(EliteProTech, entry)
            .then(success => {
                if (!success) return
                processed.add(id)
                if (processed.size > PROCESSED_LIMIT) processed.delete(processed.values().next().value)
            })
            .catch(error => console.error('[AUTOVIEWONCE] Capture failed:', error?.message || error))
            .finally(() => inFlight.delete(id))
    }
}

handler.on = 'messages.upsert'

export default handler

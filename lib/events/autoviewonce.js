import { downloadContentFromMessage } from '@whiskeysockets/baileys'

const MESSAGE_WRAPPERS = [
    'ephemeralMessage',
    'viewOnceMessage',
    'viewOnceMessageV2',
    'viewOnceMessageV2Extension',
    'documentWithCaptionMessage',
    'editedMessage',
    'deviceSentMessage'
]
const processed = new Set()
const PROCESSED_LIMIT = 1000

function unwrapViewOnce(message) {
    let current = message
    let isViewOnce = false

    for (let depth = 0; current && depth < 10; depth++) {
        const wrapper = MESSAGE_WRAPPERS.find(key => current[key]?.message)
        if (!wrapper) return { message: current, isViewOnce: isViewOnce || current.viewOnce === true }
        if (wrapper.startsWith('viewOnceMessage')) isViewOnce = true
        current = current[wrapper].message
    }

    return { message: current, isViewOnce }
}

async function downloadMedia(content, type) {
    const mediaType = type.replace(/Message$/, '').toLowerCase()
    const stream = await downloadContentFromMessage(content, mediaType)
    const chunks = []
    for await (const chunk of stream) chunks.push(chunk)
    return Buffer.concat(chunks)
}

async function sendToOwner(EliteProTech, message) {
    const { message: content, isViewOnce } = unwrapViewOnce(message)
    if (!isViewOnce || !content || typeof content !== 'object') return false

    const type = Object.keys(content).find(key => key !== 'messageContextInfo')
    if (!type) return false
    const body = content[type]
    const destination = EliteProTech.decodeJid(EliteProTech.user?.id)
    if (!destination) return false

    if (type === 'conversation' || type === 'extendedTextMessage') {
        const text = typeof body === 'string' ? body : body?.text
        if (!text) return false
        await EliteProTech.sendMessage(destination, { text })
        return true
    }

    if (!['imageMessage', 'videoMessage', 'audioMessage', 'documentMessage', 'stickerMessage'].includes(type)) return false
    const media = await downloadMedia(body, type)
    if (!media.length) return false

    const caption = body.caption || ''
    if (type === 'imageMessage') {
        await EliteProTech.sendMessage(destination, { image: media, mimetype: body.mimetype || 'image/jpeg', caption })
    } else if (type === 'videoMessage') {
        await EliteProTech.sendMessage(destination, { video: media, mimetype: body.mimetype || 'video/mp4', caption })
    } else if (type === 'audioMessage') {
        await EliteProTech.sendMessage(destination, { audio: media, mimetype: body.mimetype || 'audio/mpeg', ptt: Boolean(body.ptt) })
    } else if (type === 'documentMessage') {
        await EliteProTech.sendMessage(destination, {
            document: media,
            mimetype: body.mimetype || 'application/octet-stream',
            fileName: body.fileName || 'view-once-file',
            caption
        })
    } else {
        await EliteProTech.sendMessage(destination, { sticker: media })
    }
    return true
}

let handler = async (EliteProTech, { messages, type }) => {
    if (!global.autoViewOnce || type !== 'notify') return

    for (const entry of messages || []) {
        const key = entry?.key
        if (!key?.id || key.fromMe || key.remoteJid === 'status@broadcast' || !entry.message) continue

        const id = `${key.remoteJid}:${key.participant || key.participantAlt || ''}:${key.id}`
        if (processed.has(id)) continue

        const { isViewOnce } = unwrapViewOnce(entry.message)
        if (!isViewOnce) continue

        processed.add(id)
        if (processed.size > PROCESSED_LIMIT) processed.delete(processed.values().next().value)
        void sendToOwner(EliteProTech, entry.message).catch(() => {})
    }
}

handler.on = 'messages.upsert'

export default handler

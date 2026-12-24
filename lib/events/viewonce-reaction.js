import { downloadContentFromMessage } from '@whiskeysockets/baileys'

const WRAPPERS = [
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

function getViewOnceContentType(message) {
    return VIEW_ONCE_CONTENT_TYPES.find(type => Object.hasOwn(message || {}, type)) || null
}

function unwrapMessage(message) {
    let current = message
    let isViewOnce = false

    for (let depth = 0; current && depth < 10; depth++) {
        const wrapper = WRAPPERS.find(key => current[key]?.message)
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

async function downloadMedia(media, type) {
    const stream = await downloadContentFromMessage(media, type.replace(/Message$/, '').toLowerCase())
    const chunks = []
    for await (const chunk of stream) chunks.push(chunk)
    return Buffer.concat(chunks)
}

async function sendViewOnceToSelf(EliteProTech, storedMessage) {
    const { message, isViewOnce } = unwrapMessage(storedMessage)
    if (!isViewOnce || !message || typeof message !== 'object') return false

    const type = getViewOnceContentType(message)
    if (!type) return false

    const content = message[type]
    const destination = EliteProTech.decodeJid(EliteProTech.user.id)

    if (type === 'conversation' || type === 'extendedTextMessage') {
        const text = typeof content === 'string' ? content : content?.text
        if (text) await EliteProTech.sendMessage(destination, { text })
        return Boolean(text)
    }

    if (!['imageMessage', 'videoMessage', 'audioMessage', 'documentMessage', 'stickerMessage'].includes(type)) return false
    const buffer = await downloadMedia(content, type)
    if (!buffer.length) return false

    if (type === 'imageMessage') {
        await EliteProTech.sendMessage(destination, {
            image: buffer,
            mimetype: content.mimetype || 'image/jpeg',
            caption: content.caption || ''
        })
    } else if (type === 'videoMessage') {
        await EliteProTech.sendMessage(destination, {
            video: buffer,
            mimetype: content.mimetype || 'video/mp4',
            caption: content.caption || ''
        })
    } else if (type === 'audioMessage') {
        await EliteProTech.sendMessage(destination, {
            audio: buffer,
            mimetype: content.mimetype || 'audio/mpeg',
            ptt: Boolean(content.ptt)
        })
    } else if (type === 'documentMessage') {
        await EliteProTech.sendMessage(destination, {
            document: buffer,
            mimetype: content.mimetype || 'application/octet-stream',
            fileName: content.fileName || 'view-once-file',
            caption: content.caption || ''
        })
    } else {
        await EliteProTech.sendMessage(destination, { sticker: buffer })
    }
    return true
}

let handler = async (EliteProTech, { messages, type }) => {
    if (type !== 'notify') return

    const triggerEmoji = global.viewOnceReactionEmoji || '👀'
    const ownIds = new Set([
        EliteProTech.decodeJid(EliteProTech.user?.id),
        EliteProTech.decodeJid(EliteProTech.user?.lid)
    ].filter(Boolean))

    for (const message of messages || []) {
        if (!message?.key || !message.message) continue

        const { message: reactionContainer } = unwrapMessage(message.message)
        const reaction = reactionContainer?.reactionMessage
        if (!reaction) continue
        if (reaction.text !== triggerEmoji || !reaction.key?.id) continue

        const reactor = EliteProTech.decodeJid(
            message.key.participantAlt || message.key.participant || message.key.remoteJid
        )
        if (!message.key.fromMe && !ownIds.has(reactor)) continue

        const originalKey = reaction.key
        const lookupKeys = [
            originalKey,
            { ...originalKey, fromMe: undefined, participant: undefined, participantAlt: undefined },
            {
                ...originalKey,
                remoteJid: originalKey.remoteJidAlt || message.key.remoteJid,
                fromMe: undefined,
                participant: undefined,
                participantAlt: undefined
            }
        ]
        let originalMessage = null
        for (const key of lookupKeys) {
            originalMessage = EliteProTech.getStoredMessage?.(key)
            if (originalMessage) break
        }
        if (!originalMessage && reaction.key.remoteJid) {
            originalMessage = EliteProTech.getStoredMessage?.({
                ...originalKey,
                remoteJidAlt: reaction.key.remoteJid,
                fromMe: undefined,
                participant: undefined,
                participantAlt: undefined
            })
        }
        if (!originalMessage) continue

        try {
            await sendViewOnceToSelf(EliteProTech, originalMessage)
        } catch (error) {
            console.error('[VIEWONCE] Reaction capture failed:', error?.message || error)
        }
    }
}

handler.on = 'messages.upsert'

export default handler

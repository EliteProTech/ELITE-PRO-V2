import { downloadContentFromMessage, proto } from '@whiskeysockets/baileys'

const MEDIA_TYPES = new Set([
    'imageMessage',
    'videoMessage',
    'audioMessage',
    'documentMessage',
    'stickerMessage'
])
const TEXT_TYPES = new Set(['conversation', 'extendedTextMessage'])

function hasDownloadData(content) {
    return Boolean(content && (content.url || content.directPath))
}

function extractText(content, depth = 0) {
    if (depth > 10 || content == null) return ''
    if (typeof content === 'string') return content
    if (typeof content !== 'object') return ''
    if (typeof content.text === 'string' && content.text.length) return content.text
    if (typeof content.conversation === 'string' && content.conversation.length) return content.conversation

    for (const key of ['ephemeralMessage', 'viewOnceMessage', 'viewOnceMessageV2', 'viewOnceMessageV2Extension', 'documentWithCaptionMessage', 'editedMessage', 'deviceSentMessage']) {
        const nested = content[key]?.message
        if (nested) {
            const text = extractText(nested, depth + 1)
            if (text.length) return text
        }
    }

    for (const key of ['extendedTextMessage', 'conversation']) {
        if (content[key] !== undefined) {
            const text = extractText(content[key], depth + 1)
            if (text.length) return text
        }
    }

    return ''
}

function normalizeMessage(value) {
    if (!value || typeof value !== 'object') return value
    try {
        return proto.Message.toObject(proto.Message.fromObject(value), {
            enums: Number,
            longs: String,
            bytes: String,
            defaults: false,
            arrays: true,
            objects: true,
            oneofs: true
        })
    } catch {
        return value
    }
}

function getQuotedText(EliteProTech, quoted) {
    const key = quoted.fakeObj?.key
    const cached = key ? EliteProTech.getStoredMessage?.(key) : null
    const cachedWithoutSenderFlags = !cached && key
        ? EliteProTech.getStoredMessage?.({
            ...key,
            fromMe: undefined,
            participant: undefined,
            participantAlt: undefined
        })
        : null

    for (const candidate of [cached, cachedWithoutSenderFlags, quoted.rawMessage, quoted.message, quoted.msg, quoted.text]) {
        for (const payload of [normalizeMessage(candidate), candidate]) {
            const text = extractText(payload)
            if (text.length) return text
        }
    }
    return ''
}

function findCachedMedia(message, type) {
    let content = message
    const wrappers = [
        'ephemeralMessage',
        'viewOnceMessage',
        'viewOnceMessageV2',
        'viewOnceMessageV2Extension',
        'documentWithCaptionMessage',
        'editedMessage',
        'deviceSentMessage'
    ]

    for (let depth = 0; content && depth < 10; depth++) {
        if (content[type] && hasDownloadData(content[type])) return content[type]
        const wrapper = wrappers.find(key => content[key]?.message)
        if (!wrapper) break
        content = content[wrapper].message
    }

    return null
}

async function downloadMedia(EliteProTech, quoted) {
    try {
        const media = await quoted.download()
        if (media?.length) return media
    } catch {}

    const directMedia = findCachedMedia(quoted.rawMessage, quoted.mtype)
    if (directMedia) {
        const mediaType = quoted.mtype.replace(/Message$/, '').toLowerCase()
        const stream = await downloadContentFromMessage(directMedia, mediaType)
        const chunks = []
        for await (const chunk of stream) chunks.push(chunk)
        const media = Buffer.concat(chunks)
        if (media.length) return media
    }

    const lookupKey = quoted.fakeObj?.key || {
        remoteJid: quoted.chat,
        participant: quoted.participant || quoted.sender,
        id: quoted.id
    }
    let cachedMessage = EliteProTech.getStoredMessage?.(lookupKey)
    if (!cachedMessage) {
        cachedMessage = EliteProTech.getStoredMessage?.({
            ...lookupKey,
            fromMe: undefined,
            participant: undefined,
            participantAlt: undefined
        })
    }
    const cachedMedia = findCachedMedia(cachedMessage, quoted.mtype)
    if (cachedMedia) {
        const mediaType = quoted.mtype.replace(/Message$/, '').toLowerCase()
        const stream = await downloadContentFromMessage(cachedMedia, mediaType)
        const chunks = []
        for await (const chunk of stream) chunks.push(chunk)
        const media = Buffer.concat(chunks)
        if (media.length) return media
    }

    throw new Error('No media found — not in the quote, and not cached (bot must have been online when it arrived).')
}

async function sendMedia(EliteProTech, quoted, destination, quotedMessage) {
    const media = await downloadMedia(EliteProTech, quoted)
    const caption = quoted.text || quoted.caption || ''

    if (quoted.mtype === 'imageMessage') {
        return EliteProTech.sendMessage(destination, { image: media, mimetype: quoted.mimetype || 'image/jpeg', caption }, { quoted: quotedMessage })
    }
    if (quoted.mtype === 'videoMessage') {
        return EliteProTech.sendMessage(destination, { video: media, mimetype: quoted.mimetype || 'video/mp4', caption }, { quoted: quotedMessage })
    }
    if (quoted.mtype === 'audioMessage') {
        return EliteProTech.sendMessage(destination, { audio: media, mimetype: quoted.mimetype || 'audio/mpeg', ptt: Boolean(quoted.msg?.ptt) }, { quoted: quotedMessage })
    }
    if (quoted.mtype === 'documentMessage') {
        return EliteProTech.sendMessage(destination, {
            document: media,
            mimetype: quoted.mimetype || 'application/octet-stream',
            fileName: quoted.msg?.fileName || 'document',
            caption
        }, { quoted: quotedMessage })
    }
    return EliteProTech.sendMessage(destination, { sticker: media }, { quoted: quotedMessage })
}

let handler = async (m, { command, EliteProTech }) => {
    if (!m.quoted) {
        return await m.reply(command === 'save'
            ? 'Reply to a WhatsApp status to save it.'
            : 'Reply to a view-once image, video, audio, document, or sticker.')
    }

    const isViewOnceCommand = command === 'vv' || command === 'vvdm' || command === 'viewonce'
    const wrapperKeys = ['viewOnceMessage', 'viewOnceMessageV2', 'viewOnceMessageV2Extension']
    const isViewOnce = Boolean(
        m.quoted.viewOnce ||
        m.quoted.msg?.viewOnce ||
        wrapperKeys.some(key => m.quoted.rawMessage?.[key])
    )
    if (isViewOnceCommand && (!(MEDIA_TYPES.has(m.quoted.mtype) || TEXT_TYPES.has(m.quoted.mtype)) || !isViewOnce)) {
        return await m.reply('Reply to a view-once image, video, audio, document, sticker, or text message.')
    }

    try {
        await EliteProTech.sendMessage(m.chat, { react: { text: command === 'save' ? '💾' : '⏳', key: m.key } })

        if (MEDIA_TYPES.has(m.quoted.mtype)) {
            await sendMedia(EliteProTech, m.quoted, command === 'save' || command === 'vvdm' ? m.sender : m.chat, m)
        } else if (isViewOnceCommand && TEXT_TYPES.has(m.quoted.mtype)) {
            const text = getQuotedText(EliteProTech, m.quoted)
            if (!text) return await m.reply('The quoted view-once text is not present in the message data.')
            await EliteProTech.sendMessage(command === 'vvdm' ? m.sender : m.chat, { text }, { quoted: m })
        } else if (command === 'save' && m.quoted.text) {
            await EliteProTech.sendMessage(m.sender, { text: m.quoted.text }, { quoted: m })
        } else {
            return await m.reply(`Unsupported message type: ${m.quoted.mtype || 'unknown'}`)
        }

        await EliteProTech.sendMessage(m.chat, { react: { text: '✅', key: m.key } })
    } catch (error) {
        await EliteProTech.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {})
        await m.reply(`Unable to process that message: ${error.message || String(error)}`)
    }
}

handler.command = ['save', 'vv', 'vvdm', 'viewonce']
handler.owner = true

export default handler

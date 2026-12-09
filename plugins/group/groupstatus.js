import { toPTT } from '../../lib/converter.js'

const COLORS = {
    green: '#25D366',
    red: '#FF0000',
    blue: '#0000FF',
    yellow: '#FFFF00',
    purple: '#800080',
    black: '#000000',
    white: '#FFFFFF',
    orange: '#FFA500',
    pink: '#FF69B4',
    cyan: '#00FFFF',
    lime: '#00FF00',
    gold: '#FFD700',
    brown: '#A52A2A',
    gray: '#808080',
    silver: '#C0C0C0',
    navy: '#000080',
    teal: '#008080',
    violet: '#EE82EE',
    indigo: '#4B0082'
}

const MEDIA_TYPES = new Set([
    'imageMessage',
    'videoMessage',
    'audioMessage'
])

const hexToColor = hex => {
    if (!hex) return undefined

    hex = hex.replace('#', '').trim()

    if (hex.length === 3) {
        hex = hex.split('').map(c => c + c).join('')
    }

    if (!/^[0-9a-fA-F]{6}$/.test(hex)) {
        return undefined
    }

    return `#${hex}`
}

const parseTextAndColor = input => {
    const value = String(input || '').trim()

    const parts = value.split(',')

    const text = parts.shift()?.trim() || ''

    const colorName = parts.join(',').trim().toLowerCase()

    const color =
        COLORS[colorName] ??
        hexToColor(colorName)

    return {
        text,
        color
    }
}

const groupStatus = (EliteProTech, jid, content, options = {}) =>
    EliteProTech.sendMessage(jid, content, {
        ...options,
        groupStatus: true
    })

let handler = async (m, { text, EliteProTech }) => {
    const quoted = m.quoted

    const hasMedia = MEDIA_TYPES.has(
        quoted?.mtype
    )

    const {
        text: statusText,
        color
    } = parseTextAndColor(text)

    if (!hasMedia && !statusText) {
        return await m.reply(
            `Send text or reply to an image, video, or audio.\n\n` +
            `Examples:\n` +
            `${global.prefix || ''}groupstatus Hello everyone\n` +
            `${global.prefix || ''}groupstatus Hello everyone,blue\n` +
            `${global.prefix || ''}groupstatus Hello everyone,#FF1493\n\n` +
            `Colors:\n` +
            `${Object.keys(COLORS).join(', ')}\n\n` +
            `You can also use HEX colors:\n` +
            `#FF1493`
        )
    }

    try {
        if (hasMedia) {
            const downloadedMedia = await quoted.download()

            if (!downloadedMedia) {
                throw new Error(
                    'Unable to download the quoted media.'
                )
            }

            const media = Buffer.isBuffer(downloadedMedia)
                ? downloadedMedia
                : Buffer.from(downloadedMedia)

            const caption = quoted.text || quoted.caption || ''

            if (quoted.mtype === 'imageMessage') {
                await groupStatus(
                    EliteProTech,
                    m.chat,
                    {
                        image: media,
                        caption
                    }
                )
            }

            else if (quoted.mtype === 'videoMessage') {
                await groupStatus(
                    EliteProTech,
                    m.chat,
                    {
                        video: media,
                        caption
                    }
                )
            }

            else if (quoted.mtype === 'audioMessage') {
                const audio = await toPTT(media)
                await groupStatus(
                    EliteProTech,
                    m.chat,
                    {
                        audio,
                        mimetype: 'audio/ogg; codecs=opus',
                        ptt: true
                    }
                )
            }

            return
        }

        const backgroundColor = color ??
            `#${Math.floor(Math.random() * 0xFFFFFF).toString(16).padStart(6, '0')}`

        await groupStatus(
            EliteProTech,
            m.chat,
            {
                text: statusText
            },
            {
                backgroundColor,
                font: 5
            }
        )
    } catch (error) {
        console.error(
            '[GROUPSTATUS]',
            error
        )

        await m.reply(
            `Unable to send group status: ${
                error.message || String(error)
            }`
        )
    }
}

handler.command = [
    'groupstatus',
    'gcstatus'
]

handler.group = true
handler.owner = true

export default handler

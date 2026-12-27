import { generateWAMessageFromContent } from '@whiskeysockets/baileys'
import { resolveNewsletterInvite } from '../../lib/newsletter.js'

function parseChannelTarget(value) {
    const input = String(value || '').trim()
    if (/^\d{10,}@newsletter$/.test(input)) return { jid: input }

    const match = input.match(/(?:https?:\/\/)?(?:www\.)?whatsapp\.com\/channel\/([A-Za-z0-9_-]+)/i)
    return match ? { inviteCode: match[1] } : null
}

function normalizeAnswer(value) {
    return String(value || '').trim().toLocaleLowerCase()
}

const handler = async (m, { EliteProTech, text = '' }) => {
    const prefix = global.prefix || '.'
    const parts = String(text).split('|').map(part => part.trim())
    if (parts.length < 5) {
        return m.reply(
            `Usage: ${prefix}channelquiz <channel JID or invite link> | <question> | <correct option> | <option 1> | <option 2> [| option 3 ...]`
        )
    }

    const target = parseChannelTarget(parts.shift())
    const question = parts.shift()
    const correctAnswer = parts.shift()
    const options = parts.filter(Boolean)
    if (!target) return m.reply('Provide a channel JID ending in @newsletter or a WhatsApp channel invite link.')
    if (!question || !correctAnswer) return m.reply('The quiz question and correct option are required.')
    if (options.length < 2 || options.length > 12) return m.reply('A channel quiz needs 2 to 12 non-empty options.')

    const unique = new Set(options.map(normalizeAnswer))
    if (unique.size !== options.length) return m.reply('Quiz options must be unique.')
    const correctOption = options.find(option => normalizeAnswer(option) === normalizeAnswer(correctAnswer))
    if (!correctOption) return m.reply('The correct option must exactly match one of the listed options.')

    try {
        const channelJid = target.jid || await resolveNewsletterInvite(EliteProTech, target.inviteCode)
        const message = generateWAMessageFromContent(channelJid, {
            pollCreationMessageV5: {
                name: question,
                options: options.map(optionName => ({ optionName })),
                selectableOptionsCount: 1,
                pollType: 1,
                correctAnswer: { optionName: correctOption },
                shuffleOptions: false
            }
        }, { userJid: EliteProTech.user.id })

        await EliteProTech.relayMessage(channelJid, message.message, {
            messageId: message.key.id
        })
        return m.reply(`Channel quiz sent.\nChannel: ${channelJid}\nMessage ID: ${message.key.id}`)
    } catch (error) {
        return m.reply(`Could not send the channel quiz: ${error?.message || String(error)}`)
    }
}

handler.command = ['channelquiz', 'quizchannel']
handler.category = 'tools'
handler.owner = true

export default handler

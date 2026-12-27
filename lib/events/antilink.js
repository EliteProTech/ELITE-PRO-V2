import { smsg } from '../myfunc.js'
import { getGroupSettings, updateGroupSettings } from '../groupsettings.js'
import { isNewsletterForward } from '../channelmessage.js'

const anyLink = /(?:https?:\/\/|www\.)[^\s<>()]+|(?<![\w@])(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}(?::\d+)?(?:\/[^\s<>()]*)?/i

function getMessageEntry(item, eventName) {
    if (eventName === 'messages.upsert') return item

    const update = item?.update || {}
    const message = update.message || item?.message
    const editedMessage = message?.protocolMessage?.editedMessage || message?.editedMessage
    const content = editedMessage?.message || editedMessage || (message && !message.protocolMessage ? message : null)
    if (!content) return null

    return { key: item.key, message: content }
}

let handler = async (EliteProTech, data, eventName) => {
    const isUpsert = eventName === 'messages.upsert' || (!eventName && Array.isArray(data?.messages))
    if (isUpsert && data.type !== 'notify') return
    const items = Array.isArray(data?.messages) ? data.messages : Array.isArray(data) ? data : [data]

    for (const item of items) {
        const raw = getMessageEntry(item, isUpsert ? 'messages.upsert' : 'messages.update')
        if (!raw?.message) {
            continue
        }
        if (raw.key?.fromMe) continue

        let m
        try {
            m = await smsg(EliteProTech, raw)
        } catch {
            continue
        }

        if (!m.isGroup || m.isAdmin || m.isOwner) {
            continue
        }
        const settings = getGroupSettings(m.chat)
        if (settings.antiChannel !== 'off' && isNewsletterForward(raw.message)) continue
        const hasLink = anyLink.test(m.text || '')
        if (settings.antiLink === 'off' || !hasLink) continue

        const mode = settings.antiLink
        const shouldDelete = mode.includes('delete')
        const shouldWarn = mode.includes('warn')
        const shouldKick = mode.includes('kick')
        if (shouldDelete && m.isBotAdmin) {
            try {
                await EliteProTech.sendMessage(m.chat, { delete: m.key })
            } catch {}
        }

        let warnings = 0
        if (shouldWarn) {
            const users = { ...settings.antiLinkUsers }
            warnings = (users[m.sender] || 0) + 1
            users[m.sender] = warnings
            updateGroupSettings(m.chat, { antiLinkUsers: users })
            try {
                await EliteProTech.sendMessage(m.chat, {
                text: `⚠️ @${m.sender.split('@')[0]}, links are not allowed here.${mode.includes('kick') ? ` Warning ${warnings}/${settings.antiLinkLimit}.` : ''}`,
                mentions: [m.sender]
                }, { quoted: m })
            } catch {}
        }

        const canKick = shouldKick && (!shouldWarn || warnings >= settings.antiLinkLimit)
        if (canKick && m.isBotAdmin) {
            try {
                await EliteProTech.groupParticipantsUpdate(m.chat, [m.sender], 'remove')
            } catch {}
            const users = { ...getGroupSettings(m.chat).antiLinkUsers }
            delete users[m.sender]
            updateGroupSettings(m.chat, { antiLinkUsers: users })
        }
    }
}

handler.on = ['messages.upsert', 'messages.update']

export default handler

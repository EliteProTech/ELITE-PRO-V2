import { smsg } from '../myfunc.js'
import { getGroupSettings } from '../groupsettings.js'
import { isNewsletterForward } from '../channelmessage.js'
import { enforceGroupRule } from '../groupmoderation.js'

const channelInvite = /(?:https?:\/\/)?(?:www\.)?whatsapp\.com\/channel\/[a-z0-9]+/i

let handler = async (EliteProTech, { messages, type }) => {
    if (type !== 'notify') return

    for (const raw of messages || []) {
        if (!raw?.message || raw.key?.fromMe) continue

        let m
        try {
            m = await smsg(EliteProTech, raw)
        } catch {
            continue
        }

        if (!m.isGroup || m.isAdmin || m.isOwner) continue

        const settings = getGroupSettings(m.chat)
        if (!settings.antiChannel || settings.antiChannel === 'off') continue

        const forwardedFromChannel = isNewsletterForward(raw.message)
        const channelInviteLink = channelInvite.test(m.text || '')
        if (!forwardedFromChannel && !channelInviteLink) continue

        await enforceGroupRule(EliteProTech, m, {
            mode: settings.antiChannel,
            limit: settings.antiChannelLimit,
            usersKey: 'antiChannelUsers',
            label: 'channel forward',
            detail: 'forwarding channel posts is not allowed here'
        })
    }
}

handler.on = 'messages.upsert'

export default handler

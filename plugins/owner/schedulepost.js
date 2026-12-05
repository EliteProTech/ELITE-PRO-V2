import { addScheduledTask, cancelScheduledTask, listScheduledTasks } from '../../lib/scheduler.js'

function parseDuration(value) {
    const input = String(value || '').trim().toLowerCase()
    const parts = [...input.matchAll(/(\d+)(m|h|d)/g)]
    if (!parts.length || parts.map(part => part[0]).join('') !== input) return null

    const factors = { m: 60_000, h: 3_600_000, d: 86_400_000 }
    const duration = parts.reduce((total, part) => total + Number(part[1]) * factors[part[2]], 0)
    return Number.isSafeInteger(duration) && duration >= 60_000 && duration <= 30 * 86_400_000
        ? duration
        : null
}

function formatDuration(milliseconds) {
    let minutes = Math.max(1, Math.ceil(milliseconds / 60_000))
    const units = [['day', 1440], ['hour', 60], ['minute', 1]]
    const parts = []
    for (const [unit, size] of units) {
        const count = Math.floor(minutes / size)
        if (count) {
            parts.push(`${count} ${unit}${count === 1 ? '' : 's'}`)
            minutes %= size
        }
    }
    return parts.join(' ')
}

async function resolveChannel(EliteProTech, value) {
    if (/^\d+@newsletter$/.test(value)) return value

    let inviteCode = value
    if (/^https?:\/\//i.test(value) || value.includes('whatsapp.com/')) {
        let url
        try {
            url = new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`)
        } catch {
            throw new Error('That channel link is invalid.')
        }
        if (url.hostname.toLowerCase().replace(/^www\./, '') !== 'whatsapp.com') {
            throw new Error('Use a whatsapp.com/channel link or a channel ID.')
        }
        const match = url.pathname.match(/^\/channel\/([A-Za-z0-9_-]+)\/?$/)
        if (!match) throw new Error('Use a channel invite link without a post number.')
        inviteCode = match[1]
    }

    if (!/^[A-Za-z0-9_-]{8,}$/.test(inviteCode)) {
        throw new Error('Provide a channel invite link, invite code, or channel ID.')
    }
    if (typeof EliteProTech.newsletterMetadata !== 'function') {
        throw new Error('This Baileys connection cannot resolve channel invite links.')
    }

    let metadata
    try {
        metadata = await EliteProTech.newsletterMetadata('invite', inviteCode)
    } catch (error) {
        const detail = String(error?.message || error)
        if (/JSON|parse|token/i.test(detail)) {
            throw new Error('Baileys could not read the channel invite response. Try again, or use the channel JID (ending in @newsletter) instead.')
        }
        throw new Error(`Could not look up that channel invite: ${detail}`)
    }
    if (!metadata?.id?.endsWith('@newsletter')) throw new Error('I could not resolve that channel.')
    return metadata.id
}

const handler = async (m, { EliteProTech, args, command }) => {
    if (command === 'scheduledposts') {
        const posts = listScheduledTasks({ type: 'channel-post', createdBy: m.sender })
        if (!posts.length) return m.reply('You have no pending channel posts.')
        const lines = posts.slice(0, 15).map(post => {
            const preview = post.message.length > 90 ? `${post.message.slice(0, 87)}…` : post.message
            const remaining = post.dueAt <= Date.now() ? 'due now' : `in ${formatDuration(post.dueAt - Date.now())}`
            return `• *${post.id}* — ${remaining}\n  ${post.target}\n  ${preview}`
        })
        return m.reply(`🗓️ *Scheduled channel posts*\n\n${lines.join('\n\n')}${posts.length > 15 ? `\n\nShowing 15 of ${posts.length}.` : ''}\n\nCancel one with *${global.prefix || '.'}cancelscheduledpost ID*.`)
    }

    if (command === 'cancelscheduledpost') {
        const id = args[0]
        if (!id) return m.reply(`Usage: ${global.prefix || '.'}cancelscheduledpost <ID>`)
        return m.reply(cancelScheduledTask({ id, type: 'channel-post', createdBy: m.sender })
            ? `Scheduled post *${id.toUpperCase()}* cancelled.`
            : 'I could not find one of your scheduled posts with that ID.')
    }

    const [channelInput, delayInput, ...messageParts] = args
    const message = messageParts.join(' ').trim() || m.quoted?.text || m.quoted?.caption || ''
    const delay = parseDuration(delayInput)
    if (!channelInput || !delay || !message) {
        return m.reply(`Usage: ${global.prefix || '.'}schedulepost <channel link or ID> <delay> <text>\nExample: ${global.prefix || '.'}schedulepost https://whatsapp.com/channel/INVITE_CODE 2h Hello from EliteProTech\nTime formats: 10m, 2h, 1d, or 1h30m. Minimum: 1 minute. Text posts only.`)
    }

    try {
        const channel = await resolveChannel(EliteProTech, channelInput)
        const task = addScheduledTask({
            type: 'channel-post',
            createdBy: m.sender,
            target: channel,
            message,
            dueAt: Date.now() + delay
        })
        await m.reply(`🗓️ Channel post scheduled for *in ${formatDuration(delay)}*.\nChannel: ${channel}\nID: *${task.id}*\nUse *${global.prefix || '.'}scheduledposts* to list or *${global.prefix || '.'}cancelscheduledpost ${task.id}* to cancel.`)
    } catch (error) {
        await m.reply(`Could not schedule the post: ${error.message || error}`)
    }
}

handler.command = ['schedulepost', 'scheduledposts', 'cancelscheduledpost']
handler.category = 'owner'
handler.owner = true

export default handler

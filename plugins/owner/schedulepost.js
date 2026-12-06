import { addScheduledTask, cancelScheduledTask, listScheduledTasks } from '../../lib/scheduler.js'
import { resolveNewsletterInvite } from '../../lib/newsletter.js'
import { toPTT } from '../../lib/converter.js'

const MEDIA_TYPES = {
    imageMessage: 'image',
    videoMessage: 'video',
    audioMessage: 'audio'
}

function audioExtension(mimetype = '') {
    const type = mimetype.toLowerCase()
    if (type.includes('ogg')) return 'ogg'
    if (type.includes('mpeg') || type.includes('mp3')) return 'mp3'
    if (type.includes('wav')) return 'wav'
    if (type.includes('webm')) return 'webm'
    if (type.includes('mp4') || type.includes('m4a') || type.includes('aac')) return 'm4a'
    return 'bin'
}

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
    try {
        return await resolveNewsletterInvite(EliteProTech, inviteCode)
    } catch (error) {
        const detail = String(error?.message || error)
        throw new Error(`Could not look up that channel invite: ${detail}`)
    }
}

const handler = async (m, { EliteProTech, args, command }) => {
    if (command === 'scheduledposts') {
        const posts = listScheduledTasks({ type: 'channel-post', createdBy: m.sender })
        if (!posts.length) return m.reply('You have no pending channel posts.')
        const lines = posts.slice(0, 15).map(post => {
            const preview = post.message
                ? post.message.length > 90 ? `${post.message.slice(0, 87)}…` : post.message
                : post.mediaType === 'image' ? '📷 Image'
                    : post.mediaType === 'video' ? '🎥 Video'
                        : post.mediaType === 'audio' ? '🎙️ Voice note' : 'Text post'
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
    const target = MEDIA_TYPES[m.quoted?.mtype] ? m.quoted : MEDIA_TYPES[m.mtype] ? m : null
    const mediaType = target ? MEDIA_TYPES[target.mtype] : null
    let message = messageParts.join(' ').trim()
    if (!message && target === m.quoted) message = m.quoted?.caption || m.quoted?.text || ''
    const delay = parseDuration(delayInput)
    if (!channelInput || !delay || (!message && !mediaType)) {
        return m.reply(`Usage: ${global.prefix || '.'}schedulepost <channel link or ID> <delay> [caption]\nExample: ${global.prefix || '.'}schedulepost https://whatsapp.com/channel/INVITE_CODE 2h Hello from EliteProTech\nReply to or send an image, video, or audio with the command. Images/videos can have a caption; audio is sent as a voice note without a caption.\nTime formats: 10m, 2h, 1d, or 1h30m. Minimum: 1 minute.`)
    }
    if (mediaType === 'audio' && message) {
        return m.reply('Voice-note posts do not support a caption. Remove the text after the delay and try again.')
    }

    try {
        const channel = await resolveChannel(EliteProTech, channelInput)
        let media
        if (target) {
            const declaredSize = Number(target.msg?.fileLength?.toString?.() || target.msg?.fileLength || 0)
            if (declaredSize > 20 * 1024 * 1024) {
                return m.reply('Scheduled media is limited to 20 MB per post.')
            }

            let buffer = await target.download()
            if (!buffer) throw new Error('Could not download the attached media.')
            if (mediaType === 'audio') buffer = await toPTT(buffer, audioExtension(target.mimetype))
            media = { type: mediaType, mimetype: mediaType === 'audio' ? 'audio/ogg; codecs=opus' : target.mimetype, buffer }
        }

        const task = await addScheduledTask({
            type: 'channel-post',
            createdBy: m.sender,
            target: channel,
            message,
            dueAt: Date.now() + delay,
            media
        })
        const postType = mediaType === 'image' ? 'Image' : mediaType === 'video' ? 'Video' : mediaType === 'audio' ? 'Voice note' : 'Text'
        await m.reply(`🗓️ ${postType} channel post scheduled for *in ${formatDuration(delay)}*.\nChannel: ${channel}\nID: *${task.id}*\nUse *${global.prefix || '.'}scheduledposts* to list or *${global.prefix || '.'}cancelscheduledpost ${task.id}* to cancel.`)
    } catch (error) {
        await m.reply(`Could not schedule the post: ${error.message || error}`)
    }
}

handler.command = ['schedulepost', 'scheduledposts', 'cancelscheduledpost']
handler.category = 'owner'
handler.owner = true

export default handler

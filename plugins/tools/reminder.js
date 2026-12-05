import { addScheduledTask, cancelScheduledTask, listScheduledTasks } from '../../lib/scheduler.js'

function parseDuration(value) {
    const input = String(value || '').trim().toLowerCase()
    const parts = [...input.matchAll(/(\d+)(m|h|d)/g)]
    if (!parts.length || parts.map(part => part[0]).join('') !== input) return null

    const factors = { m: 60_000, h: 3_600_000, d: 86_400_000 }
    const duration = parts.reduce((total, part) => total + Number(part[1]) * factors[part[2]], 0)
    return Number.isSafeInteger(duration) && duration >= 60_000 && duration <= 90 * 86_400_000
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

function formatTask(task) {
    const preview = task.message.length > 90 ? `${task.message.slice(0, 87)}…` : task.message
    const remaining = task.dueAt <= Date.now() ? 'due now' : `in ${formatDuration(task.dueAt - Date.now())}`
    return `• *${task.id}* — ${remaining}\n  ${preview}`
}

const handler = async (m, { args, command }) => {
    if (command === 'reminders') {
        const reminders = listScheduledTasks({ type: 'reminder', createdBy: m.sender })
        if (!reminders.length) return m.reply('You have no pending reminders.')
        return m.reply(`⏰ *Your reminders*\n\n${reminders.slice(0, 15).map(formatTask).join('\n\n')}${reminders.length > 15 ? `\n\nShowing 15 of ${reminders.length}.` : ''}\n\nCancel one with *${global.prefix || '.'}cancelreminder ID*.`)
    }

    if (command === 'cancelreminder') {
        const id = args[0]
        if (!id) return m.reply(`Usage: ${global.prefix || '.'}cancelreminder <ID>`)
        return m.reply(cancelScheduledTask({ id, type: 'reminder', createdBy: m.sender })
            ? `Reminder *${id.toUpperCase()}* cancelled.`
            : 'I could not find one of your reminders with that ID.')
    }

    const duration = parseDuration(args[0])
    const message = args.slice(1).join(' ').trim() || m.quoted?.text || m.quoted?.caption || ''
    if (!duration || !message) {
        return m.reply(`Usage: ${global.prefix || '.'}remind <time> <message>\nExample: ${global.prefix || '.'}remind 30m Check the oven\nTime formats: 10m, 2h, 1d, or 1h30m. Minimum: 1 minute.`)
    }

    try {
        const task = addScheduledTask({
            type: 'reminder',
            createdBy: m.sender,
            target: m.sender,
            message,
            dueAt: Date.now() + duration
        })
        await m.reply(`⏰ I'll remind you in *${formatDuration(duration)}*.\nID: *${task.id}*\nIt will be sent to your bot chat. Use *${global.prefix || '.'}reminders* to list or *${global.prefix || '.'}cancelreminder ${task.id}* to cancel.`)
    } catch (error) {
        await m.reply(`Could not set the reminder: ${error.message || error}`)
    }
}

handler.command = ['remind', 'reminders', 'cancelreminder']
handler.category = 'tools'

export default handler

import { cancelGroupCaptcha } from '../../lib/groupcaptcha.js'
import { getGroupSettings, updateGroupSettings } from '../../lib/groupsettings.js'

function parseTimeout(value) {
    if (!value) return null
    const match = String(value).trim().match(/^(\d+)(s|m)$/i)
    if (!match) return undefined
    const amount = Number.parseInt(match[1], 10)
    const milliseconds = amount * (match[2].toLowerCase() === 'm' ? 60000 : 1000)
    if (!Number.isFinite(milliseconds) || milliseconds < 30000 || milliseconds > 600000) return undefined
    return milliseconds
}

function formatTimeout(milliseconds) {
    const minutes = milliseconds / 60000
    return Number.isInteger(minutes) ? `${minutes} minute${minutes === 1 ? '' : 's'}` : `${milliseconds / 1000} seconds`
}

let handler = async (m, { args }) => {
    if (!m.isAdmin && !m.isOwner) return await m.reply(global.botMessage.admin)

    const action = args[0]?.toLowerCase()
    if (action === 'off') {
        updateGroupSettings(m.chat, { captchaVerification: false })
        cancelGroupCaptcha(m.chat)
        return await m.reply('Join captcha is now *OFF*. Pending verification timers were cancelled.')
    }

    if (action !== 'on') {
        const current = getGroupSettings(m.chat)
        return await m.reply(
            `Join captcha: *${current.captchaVerification ? `ON (${formatTimeout(current.captchaTimeoutMs)})` : 'OFF'}*\n\n` +
            `Usage: ${global.prefix || '.'}captcha on [30s–10m] | off\n` +
            `Example: ${global.prefix || '.'}captcha on 2m\n` +
            `Members reply to the captcha message with the answer.`
        )
    }

    if (!m.isBotAdmin) return await m.reply(global.botMessage.isBotAdmin)
    if (args.length > 2) return await m.reply(`Usage: ${global.prefix || '.'}captcha on [30s–10m] | off`)

    const timeout = args[1] ? parseTimeout(args[1]) : getGroupSettings(m.chat).captchaTimeoutMs || 120000
    if (timeout === undefined) return await m.reply('Choose a timeout from 30 seconds to 10 minutes, for example 2m or 90s.')
    if (!Number.isFinite(timeout) || timeout < 30000 || timeout > 600000) {
        return await m.reply('The saved timeout is invalid. Choose a value from 30 seconds to 10 minutes.')
    }

    updateGroupSettings(m.chat, { captchaVerification: true, captchaTimeoutMs: timeout })
    return await m.reply(`Join captcha is now *ON*. New members must verify within *${formatTimeout(timeout)}* or the bot will remove them.`)
}

handler.command = ['captcha']
handler.group = true
handler.ownerBypassAdmin = true
export default handler

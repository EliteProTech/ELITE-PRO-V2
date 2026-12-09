import { getAntiCallSettings, setAntiCallSettings } from '../../lib/anticall.js'

const actionLabels = {
    off: 'off',
    decline: 'decline',
    decline_and_block: 'decline and block',
    block_only: 'block'
}

const parseAction = value => ({
    decline: 'decline',
    block: 'block_only',
    blockonly: 'block_only',
    'decline-and-block': 'decline_and_block',
    declineandblock: 'decline_and_block',
    declineblock: 'decline_and_block'
}[String(value || '').toLowerCase()])

const usage = prefix => {
    const settings = getAntiCallSettings()
    return `*Anti-call Settings*\n\nCurrent: *${actionLabels[settings.action] || settings.action}* for *${settings.scope}*\n\n${prefix}anticall off\n${prefix}anticall decline|block all|dm|group\n${prefix}anticall decline and block all|dm|group\n${prefix}anticall decline|block number <number>\n${prefix}anticall decline and block number <number>\n${prefix}anticall decline|block selectedgroup\n${prefix}anticall decline and block selectedgroup\n${prefix}anticall remove number <number>\n${prefix}anticall remove group\n${prefix}anticall status`
}

const getNumber = value => String(value || '').replace(/\D/g, '')

let handler = async (m, { args }) => {
    const prefix = global.prefix || ''
    let actionInput = args[0]?.toLowerCase()
    let action = parseAction(actionInput)
    let targetIndex = 1

    if (
        actionInput === 'decline' &&
        args[1]?.toLowerCase() === 'and' &&
        args[2]?.toLowerCase() === 'block'
    ) {
        actionInput = 'decline and block'
        action = 'decline_and_block'
        targetIndex = 3
    }

    const target = args[targetIndex]?.toLowerCase()

    if (!actionInput || actionInput === 'status') {
        const settings = getAntiCallSettings()
        const numbers = settings.numbers.length ? settings.numbers.map(number => `• ${number}`).join('\n') : '• None'
        const groups = settings.groups.length ? settings.groups.map(group => `• ${group}`).join('\n') : '• None'
        return await m.reply(`${usage(prefix)}\n\n*Selected numbers*\n${numbers}\n\n*Selected groups*\n${groups}`)
    }

    if (actionInput === 'off') {
        setAntiCallSettings({ action: 'off' })
        return await m.reply('Anti-call turned *off*.')
    }

    if (actionInput === 'remove') {
        const settings = getAntiCallSettings()
        if (target === 'number') {
            const number = getNumber(args[targetIndex + 1])
            if (!number) return await m.reply(`Usage: ${prefix}anticall remove number <number>`)
            setAntiCallSettings({ numbers: settings.numbers.filter(item => item !== number) })
            return await m.reply(`Removed *${number}* from selected numbers.`)
        }
        if (target === 'group') {
            if (!m.isGroup) return await m.reply('Use this command inside the group you want to remove.')
            setAntiCallSettings({ groups: settings.groups.filter(group => group !== m.chat) })
            return await m.reply('This group was removed from selected groups.')
        }
        return await m.reply(`Usage: ${prefix}anticall remove number <number> | ${prefix}anticall remove group`)
    }

    if (!action) return await m.reply(usage(prefix))
    const actionLabel = actionLabels[action]
    if (['all', 'dm', 'group'].includes(target)) {
        setAntiCallSettings({ action, scope: target })
        return await m.reply(`Anti-call will *${actionLabel}* calls from *${target}*.`)
    }

    if (target === 'number' || target === 'selectednumber') {
        const number = getNumber(args[targetIndex + 1])
        if (!number) return await m.reply(`Usage: ${prefix}anticall ${actionInput} number <number>`)
        const settings = getAntiCallSettings()
        const numbers = [...new Set([...settings.numbers, number])]
        setAntiCallSettings({ action, scope: 'selectednumber', numbers })
        return await m.reply(`Anti-call will *${actionLabel}* calls from *${number}*.`)
    }

    if (target === 'selectedgroup') {
        if (!m.isGroup) return await m.reply('Use this command inside the group you want to select.')
        const settings = getAntiCallSettings()
        const groups = [...new Set([...settings.groups, m.chat])]
        setAntiCallSettings({ action, scope: 'selectedgroup', groups })
        return await m.reply(`Anti-call will *${actionLabel}* calls from this selected group.`)
    }

    await m.reply(usage(prefix))
}

handler.command = ['anticall']
handler.owner = true

export default handler

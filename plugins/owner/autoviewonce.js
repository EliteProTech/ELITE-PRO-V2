import { readDatabaseJson, writeDatabaseJson } from '../../lib/persistence.js'

let handler = async (m, { args }) => {
    const action = args[0]?.toLowerCase()
    const destination = args[1]?.toLowerCase()
    if (['dm', 'chat'].includes(action) && args.length === 1) {
        global.autoViewOnce = true
        global.autoViewOnceDestination = action
        const settings = readDatabaseJson('settings.json', {})
        settings.autoViewOnce = true
        settings.autoViewOnceDestination = action
        writeDatabaseJson('settings.json', settings)
        return await m.reply(`Auto-view-once is *ON*. Captures will be sent to ${action === 'dm' ? 'your DM' : 'the chat where they were received'}.`)
    }
    if (action === 'destination' && ['dm', 'chat'].includes(destination) && args.length === 2) {
        global.autoViewOnceDestination = destination
        const settings = readDatabaseJson('settings.json', {})
        settings.autoViewOnceDestination = destination
        writeDatabaseJson('settings.json', settings)
        return await m.reply(`Auto-view-once destination set to *${destination === 'dm' ? 'your DM' : 'the chat where it was received'}*.`)
    }

    if ((action !== 'on' && action !== 'off') || args.length > 2 || (destination && !['dm', 'chat'].includes(destination))) {
        return await m.reply(
            `Auto-view-once: *${global.autoViewOnce ? 'ON' : 'OFF'}*\n` +
            `Destination: *${global.autoViewOnceDestination === 'chat' ? 'same chat' : 'your DM'}*\n\n` +
            `Usage: ${global.prefix || '.'}autoviewonce on [dm|chat] | off | dm | chat\n` +
            `Change destination: ${global.prefix || '.'}autoviewonce destination dm|chat`
        )
    }

    global.autoViewOnce = action === 'on'
    if (destination) global.autoViewOnceDestination = destination
    const settings = readDatabaseJson('settings.json', {})
    settings.autoViewOnce = global.autoViewOnce
    settings.autoViewOnceDestination = global.autoViewOnceDestination
    writeDatabaseJson('settings.json', settings)
    await m.reply(`Auto-view-once turned *${action}*. Destination: *${global.autoViewOnceDestination === 'chat' ? 'same chat' : 'your DM'}*.`)
}

handler.command = ['autoviewonce', 'avv']
handler.owner = true

export default handler

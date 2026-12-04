import { readDatabaseJson, writeDatabaseJson } from '../../lib/persistence.js'

let handler = async (m, { text }) => {
    const value = text.trim()

    if (!value) {
        return await m.reply(`Current prefix: *${global.prefix || 'none'}*\n\nUsage: ${global.prefix || ''}setprefix <prefix>\nUse \`none\` for no prefix.`)
    }

    const prefix = value.toLowerCase() === 'none' ? '' : value
    if (/\s/.test(prefix) || prefix.length > 8) {
        return await m.reply('The prefix must not contain spaces and can be at most 8 characters.')
    }

    global.prefix = prefix
    const settings = readDatabaseJson('settings.json', {})
    settings.prefix = prefix
    writeDatabaseJson('settings.json', settings)

    await m.reply(`Prefix set to *${prefix || 'none'}*`)
}

handler.command = ['setprefix']
handler.owner = true

export default handler

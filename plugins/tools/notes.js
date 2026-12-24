import { readDatabaseJson, writeDatabaseJson } from '../../lib/persistence.js'

let handler = async (m, { command, text }) => {
    const data = readDatabaseJson('notes.json', {})
    const notes = data && typeof data === 'object' && !Array.isArray(data) ? data : {}
    const user = m.sender
    const own = notes[user] || {}
    const prefix = global.prefix || ''
    if (command === 'notes' || command === 'notepad') {
        const names = Object.keys(own).sort()
        return await m.reply(names.length ? `*Your notes*\n\n${names.map((name, i) => `${i + 1}. ${name}`).join('\n')}\n\nRead with ${prefix}note <name>` : `No saved notes. Use ${prefix}savenote <name> | <text>`)
    }
    if (command === 'note' || command === 'delnote') {
        const name = text.trim().toLowerCase()
        if (!name || !Object.hasOwn(own, name)) return await m.reply(`Note not found. Use ${prefix}notes to list your notes.`)
        if (command === 'note') return await m.reply(`*${name}*\n\n${own[name]}`)
        delete own[name]
        notes[user] = own
        writeDatabaseJson('notes.json', notes)
        return await m.reply('Note deleted.')
    }
    const separator = text.indexOf('|')
    const name = (separator < 0 ? text : text.slice(0, separator)).trim().toLowerCase()
    const body = (separator < 0 ? m.quoted?.text || m.quoted?.caption || '' : text.slice(separator + 1)).trim()
    if (!/^[a-z0-9_-]{1,40}$/.test(name) || !body || body.length > 4000) {
        return await m.reply(`Usage: ${prefix}savenote <name> | <text>\nYou can also reply to text with ${prefix}savenote <name>.`)
    }
    if (!Object.hasOwn(own, name) && Object.keys(own).length >= 50) return await m.reply('You can save up to 50 notes.')
    own[name] = body
    notes[user] = own
    writeDatabaseJson('notes.json', notes)
    return await m.reply(`Note *${name}* saved.`)
}

handler.command = ['notes', 'notepad', 'note', 'savenote', 'delnote']
export default handler

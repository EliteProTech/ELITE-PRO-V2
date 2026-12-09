let handler = async (m, { EliteProTech }) => {
    if (typeof EliteProTech.fetchBlocklist !== 'function') {
        return await m.reply('This Baileys build does not expose blocklist lookup.')
    }

    try {
        const result = await EliteProTech.fetchBlocklist()
        const entries = Array.isArray(result)
            ? result
            : Array.isArray(result?.blocklist)
                ? result.blocklist
                : Array.isArray(result?.jids)
                    ? result.jids
                    : []
        const users = [...new Set(entries.map(entry => {
            const jid = typeof entry === 'string' ? entry : entry?.jid || entry?.id
            return typeof jid === 'string' ? jid : ''
        }).filter(Boolean))]

        if (!users.length) return await m.reply('Your WhatsApp blocklist is empty.')

        const shown = users.slice(0, 100)
        const list = shown.map((jid, index) => `${index + 1}. ${jid}`).join('\n')
        const remainder = users.length > shown.length ? `\n\nShowing the first ${shown.length} of ${users.length} blocked users.` : ''
        return await m.reply(`*Blocked users (${users.length})*\n\n${list}${remainder}`)
    } catch (error) {
        return await m.reply(`Could not fetch the blocklist: ${error.message || String(error)}`)
    }
}

handler.command = ['blocklist', 'blockedlist']
handler.owner = true
handler.silentDeny = true

export default handler

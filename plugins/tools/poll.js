let handler = async (m, { EliteProTech, text, command }) => {
    if (['vote', 'pollvote', 'polloption'].includes(command)) {
        const quoted = m.quoted
        const content = quoted?.fakeObj?.message
        const poll = content && Object.entries(content).find(([type]) => /^pollCreationMessage(?:V\d+)?$/.test(type))
        if (!quoted?.id || !poll) return await m.reply('Reply to a poll first.')
        if (!text.trim()) return await m.reply(`Usage: ${global.prefix || ''}${command} <option${command === 'polloption' ? '' : ' name or clear'}>`)
        const key = quoted.fakeObj.key
        try {
            await EliteProTech.sendMessage(m.chat, command === 'polloption'
                ? { addPollOption: { key, optionName: text.trim() } }
                : { pollVote: { key, selectedOptions: text.trim().toLowerCase() === 'clear' ? [] : text.split('|').map(value => value.trim()).filter(Boolean) } })
            return await m.reply('Poll updated.')
        } catch (error) {
            return await m.reply(`Unable to update poll: ${error.message || String(error)}`)
        }
    }
    const values = text.split('|').map(value => value.trim()).filter(Boolean)
    const [name, ...options] = values

    if (!name || options.length < 2) {
        return await m.reply(`Usage: ${global.prefix || ''}poll Question | Option 1 | Option 2`)
    }

    try {
        await EliteProTech.sendMessage(m.chat, {
            poll: {
                name,
                values: options,
                selectableCount: 1
            }
        }, { quoted: m })
    } catch (error) {
        await m.reply(`Unable to create poll: ${error.message || String(error)}`)
    }
}

handler.command = ['poll', 'vote', 'pollvote', 'polloption']

export default handler

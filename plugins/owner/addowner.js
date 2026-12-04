import { getGroupMetadata, refreshOwnerCache } from '../../lib/myfunc.js'
import { readOwnerList, writeOwnerList } from '../../lib/persistence.js'
async function extractOwner(m, EliteProTech, args) {
    const originalJid = m.mentionedJid?.[0] || m.quoted?.sender
    if (!originalJid) {
        const value = String(args.find(arg => !arg.startsWith('@')) || '').trim()
        if (value.endsWith('@lid')) return { id: value }
        const digits = value?.replace(/[^0-9]/g, '')
        return digits ? { id: digits } : null
    }

    let jid = originalJid
    if (jid.endsWith('@lid') && m.isGroup) {
        const metadata = await getGroupMetadata(EliteProTech, m.chat, true)
        const participant = metadata?.participants?.find(p => p.id === jid || p.lid === jid)
        jid = participant?.phoneNumber || jid
    }
    if (jid.endsWith('@lid')) jid = await EliteProTech.resolveLidToJid(jid)
    if (!jid) return null
    if (jid.endsWith('@lid')) return { id: originalJid }

    return {
        id: jid.split('@')[0].replace(/\D/g, '')
    }
}

let handler = async (m, { EliteProTech, args }) => {
    const target = await extractOwner(m, EliteProTech, args)
    if (!target?.id) {
        return await m.reply(`Provide a number or LID, mention a user, or reply to their message.\nUsage: ${global.prefix || ''}addowner 234xxxxxxxxxx`)
    }
    const { id } = target
    const botNumber = EliteProTech.decodeJid(EliteProTech.user.id).split('@')[0]
    if (id === botNumber) {
        return await m.reply('That number is already the primary owner.')
    }
    const owners = readOwnerList()
    if (owners.includes(id)) {
        return await m.reply(`${id} is already an owner.`)
    }
    writeOwnerList([...new Set([...owners, id])])
    refreshOwnerCache()

    await m.reply(`Added ${id} as an owner.`)
}

handler.command = ['addowner']
handler.owner = true

export default handler

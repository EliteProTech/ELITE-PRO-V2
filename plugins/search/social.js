const platformCommands = {
    facebookstalk: { platform: 'Facebook', type: 'account|post', base: 'https://www.facebook.com/search/top/' },
    fbstalk: { platform: 'Facebook', type: 'account|post', base: 'https://www.facebook.com/search/top/' },
    fbsearch: { platform: 'Facebook', type: 'account|post', base: 'https://www.facebook.com/search/top/' },
    tiktokstalk: { platform: 'TikTok', type: 'account|post', base: 'https://www.tiktok.com/search' },
    ttstalk: { platform: 'TikTok', type: 'account|post', base: 'https://www.tiktok.com/search' },
    ttsearch: { platform: 'TikTok', type: 'account|post', base: 'https://www.tiktok.com/search' },
    instagramstalk: { platform: 'Instagram', type: 'account|post', base: 'https://www.instagram.com/explore/search/keyword/' },
    igstalk: { platform: 'Instagram', type: 'account|post', base: 'https://www.instagram.com/explore/search/keyword/' },
    igsearch: { platform: 'Instagram', type: 'account|post', base: 'https://www.instagram.com/explore/search/keyword/' },
    youtubestalk: { platform: 'YouTube', type: 'account', base: 'https://www.youtube.com/results' },
    ytstalk: { platform: 'YouTube', type: 'account', base: 'https://www.youtube.com/results' },
    ytaccount: { platform: 'YouTube', type: 'account', base: 'https://www.youtube.com/results' }
}

let handler = async (m, { command, args }) => {
    const config = platformCommands[String(command || '').toLowerCase()]
    if (!config) return

    const wantsType = config.type.includes('|')
    const requestedType = wantsType ? String(args[0] || '').toLowerCase() : 'account'
    const query = (wantsType && ['account', 'post'].includes(requestedType) ? args.slice(1) : args).join(' ').trim()

    if (!query) {
        const usage = wantsType
            ? `${global.prefix || '.'}${command} <account|post> <name, handle, or keywords>`
            : `${global.prefix || '.'}${command} <channel name or handle>`
        return await m.reply(`Usage: ${usage}`)
    }

    if (wantsType && !['account', 'post'].includes(requestedType) && args[0]) {
        return await m.reply(`Choose account or post.\nUsage: ${global.prefix || '.'}${command} <account|post> <search terms>`)
    }

    const url = new URL(config.base)
    url.searchParams.set(config.platform === 'Facebook' ? 'q' : 'q', query)
    if (config.platform === 'YouTube') url.searchParams.set('sp', 'EgIQAg==')

    return await m.reply(`🔎 *${config.platform} ${requestedType} search*\n${url.toString()}\n\nSearch results open on ${config.platform}.`)
}

handler.command = Object.keys(platformCommands)
handler.category = 'search'

export default handler

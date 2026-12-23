const API_URL = 'https://api.eliteprotech.site/tools/ssweb'

let handler = async (m, { EliteProTech, text, command }) => {
    const target = String(text || '').trim()
    if (!target) {
        return await m.reply(`Usage: ${global.prefix || '.'}${command} <website URL>`)
    }

    let parsedUrl
    try {
        parsedUrl = new URL(target)
    } catch {
        return await m.reply('Please provide a valid website URL, including https:// or http://.')
    }
    if (!['http:', 'https:'].includes(parsedUrl.protocol)) {
        return await m.reply('Please provide a valid website URL, including https:// or http://.')
    }

    try {
        const endpoint = new URL(API_URL)
        endpoint.searchParams.set('url', parsedUrl.toString())
        const response = await fetch(endpoint, {
            signal: AbortSignal.timeout(90000),
            headers: { Accept: 'image/*' }
        })

        if (!response.ok) {
            return await m.reply(`Screenshot failed: API returned HTTP ${response.status}.`)
        }

        const contentType = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase() || ''
        if (!contentType.startsWith('image/')) {
            return await m.reply(`Screenshot API returned ${contentType || 'an unknown response'} instead of an image.`)
        }

        const image = Buffer.from(await response.arrayBuffer())
        if (!image.length) return await m.reply('Screenshot API returned an empty image.')

        await EliteProTech.sendMessage(m.chat, {
            image,
            mimetype: contentType,
            caption: `📸 Screenshot of ${parsedUrl.hostname}`
        }, { quoted: m })
    } catch (error) {
        await m.reply(`Screenshot failed: ${error.message || String(error)}`)
    }
}

handler.command = ['ssweb', 'screenshot']

export default handler

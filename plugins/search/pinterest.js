function isPinterestUrl(value) {
    try {
        const url = new URL(value)
        return url.protocol === 'https:' && (url.hostname === 'pin.it' || url.hostname.endsWith('.pinterest.com') || url.hostname === 'pinterest.com')
    } catch {
        return false
    }
}

function isPinterestMediaUrl(value) {
    try {
        const url = new URL(value)
        return url.protocol === 'https:' && (url.hostname === 'pinimg.com' || url.hostname.endsWith('.pinimg.com'))
    } catch {
        return false
    }
}

let handler = async (m, { EliteProTech, text, command }) => {
    const query = text.trim()
    if (!query) {
        return await m.reply(`Usage: ${global.prefix || '.'}${command} <search term or Pinterest link>`)
    }

    try {
        if (isPinterestUrl(query)) {
            const response = await fetch(
                `https://api.eliteprotech.site/download/pinterest?url=${encodeURIComponent(query)}`,
                { signal: AbortSignal.timeout(45000), headers: { Accept: 'application/json' } }
            )
            if (!response.ok) throw new Error(`Pinterest download returned HTTP ${response.status}`)

            const data = await response.json()
            if (!data?.success) throw new Error(data?.message || 'Pinterest could not resolve that link.')

            const videos = Array.isArray(data.videos) ? data.videos.filter(isPinterestMediaUrl) : []
            const images = Array.isArray(data.images) ? data.images.filter(isPinterestMediaUrl) : []
            if (!videos.length && !images.length && isPinterestMediaUrl(data.best)) {
                if (/\.mp4(?:$|[?#])/i.test(data.best)) videos.push(data.best)
                else images.push(data.best)
            }
            if (!videos.length && !images.length) throw new Error('The Pinterest API returned no usable image or video.')

            const caption = String(data.title || 'Pinterest download').slice(0, 900)
            let sent = false
            for (const url of videos) {
                await EliteProTech.sendMessage(m.chat, { video: { url }, caption: sent ? undefined : caption }, { quoted: sent ? undefined : m })
                sent = true
            }
            for (const url of images) {
                await EliteProTech.sendMessage(m.chat, { image: { url }, caption: sent ? undefined : caption }, { quoted: sent ? undefined : m })
                sent = true
            }
            return
        }

        const response = await fetch(
            `https://api.eliteprotech.site/search/pinterestsearch?q=${encodeURIComponent(query)}`,
            { signal: AbortSignal.timeout(30000), headers: { Accept: 'application/json' } }
        )
        if (!response.ok) throw new Error(`Pinterest search returned HTTP ${response.status}`)

        const data = await response.json()
        const images = Array.isArray(data?.results)
            ? data.results.filter(url => typeof url === 'string' && /^https:\/\//i.test(url))
            : []

        if (!data?.success || !images.length) {
            return await m.reply(`No Pinterest images found for "${query}".`)
        }

        const cards = images.slice(0, 5).map((url, index) => ({
            header: { image: { url } },
            body: `Pinterest result ${index + 1}`,
            buttons: [{ type: 'cta_url', text: 'Open image', url }]
        }))

        await EliteProTech.sendMessage(m.chat, {
            interactive: {
                body: `Pinterest results for: ${data.query || query}`,
                carousel: { cards }
            }
        }, { quoted: m })
    } catch (error) {
        await m.reply(`Pinterest search failed: ${error.message || String(error)}`)
    }
}

handler.command = ['pinterest', 'pin']

export default handler

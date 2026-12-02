import axios from 'axios'

const SEARCH_URL = 'https://www.youtube.com/youtubei/v1/search?prettyPrint=false'
const CLIENT_VERSION = '2.20260708.00.00'

function textValue(value) {
    if (typeof value === 'string') return value
    if (value?.simpleText) return value.simpleText
    if (Array.isArray(value?.runs)) return value.runs.map(run => run.text || '').join('')
    return ''
}

function parseDuration(value) {
    const text = String(value || '').trim()
    if (!/^\d+(?::\d{1,2}){0,2}$/.test(text)) return 0
    return text.split(':').map(Number).reduce((total, part) => total * 60 + part, 0)
}

function parseViews(value) {
    const match = String(value || '').replace(/,/g, '').match(/([\d.]+)\s*([KMB])?/i)
    if (!match) return 0
    const scale = { K: 1e3, M: 1e6, B: 1e9 }[String(match[2] || '').toUpperCase()] || 1
    return Math.round(Number(match[1]) * scale) || 0
}

function toVideo(renderer) {
    const videoId = String(renderer?.videoId || '')
    const title = textValue(renderer?.title)
    if (!videoId || !title) return null

    const timestamp = textValue(renderer?.lengthText)
    const author = textValue(renderer?.ownerText) || textValue(renderer?.shortBylineText) || 'Unknown'
    const viewsText = textValue(renderer?.viewCountText) || textValue(renderer?.shortViewCountText)
    const thumbnails = renderer?.thumbnail?.thumbnails || []

    return {
        videoId,
        title,
        author: { name: author },
        seconds: parseDuration(timestamp),
        timestamp: timestamp || 'Live',
        views: parseViews(viewsText),
        thumbnail: thumbnails.at(-1)?.url || '',
        url: `https://www.youtube.com/watch?v=${videoId}`
    }
}

function extractVideos(data, limit) {
    const results = []
    const seen = new Set()
    const stack = [data]

    while (stack.length && results.length < limit) {
        const value = stack.pop()
        if (!value || typeof value !== 'object') continue

        if (Array.isArray(value)) {
            for (let index = value.length - 1; index >= 0; index--) stack.push(value[index])
            continue
        }

        const video = value.videoRenderer ? toVideo(value.videoRenderer) : null
        if (video && !seen.has(video.videoId)) {
            seen.add(video.videoId)
            results.push(video)
        }

        const children = Object.values(value)
        for (let index = children.length - 1; index >= 0; index--) {
            const child = children[index]
            if (child && typeof child === 'object') stack.push(child)
        }
    }

    return results
}

export async function searchYouTube(query, limit = 10) {
    const response = await axios.post(SEARCH_URL, {
        context: {
            client: {
                clientName: 'WEB',
                clientVersion: CLIENT_VERSION,
                hl: 'en',
                gl: 'US'
            }
        },
        query: String(query || '').trim()
    }, {
        timeout: 20000,
        maxHeaderSize: 65536,
        maxContentLength: 5 * 1024 * 1024,
        headers: {
            Accept: 'application/json',
            'Content-Type': 'application/json',
            'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
            'X-YouTube-Client-Name': '1',
            'X-YouTube-Client-Version': CLIENT_VERSION,
            Origin: 'https://www.youtube.com',
            Referer: 'https://www.youtube.com/'
        },
        validateStatus: () => true
    })

    if (response.status < 200 || response.status >= 300) {
        throw new Error(`YouTube search request failed (HTTP ${response.status}).`)
    }

    return extractVideos(response.data, Math.max(1, Math.min(Number(limit) || 10, 20)))
}

import axios from 'axios'
import { searchYouTube } from '../../lib/ytsearch.js'

const API_URL = 'https://api.eliteprotech.site/download/ytmp4'

function getVideoId(value) {
    try {
        const url = new URL(value)
        const host = url.hostname.toLowerCase().replace(/^(www\.|m\.)/, '')
        let videoId = ''

        if (host === 'youtu.be') {
            videoId = url.pathname.slice(1).split('/')[0]
        } else if (host === 'youtube.com' || host === 'music.youtube.com') {
            if (url.pathname === '/watch') {
                videoId = url.searchParams.get('v') || ''
            } else {
                videoId = url.pathname.match(/^\/(?:shorts|embed|live)\/([\w-]{6,})/)?.[1] || ''
            }
        }

        return url.protocol === 'https:' && /^[\w-]{6,20}$/.test(videoId) ? videoId : ''
    } catch {
        return ''
    }
}

function isSafeDownloadUrl(value) {
    try {
        const url = new URL(value)
        const host = url.hostname.toLowerCase()
        return url.protocol === 'https:' &&
            !url.username &&
            !url.password &&
            host !== 'localhost' &&
            !host.endsWith('.localhost') &&
            !/^[\d.]+$/.test(host) &&
            !host.includes(':')
    } catch {
        return false
    }
}

function apiError(data, fallback) {
    if (typeof data === 'string' && data.trim()) return data.trim().slice(0, 200)
    if (typeof data?.error === 'string') return data.error.slice(0, 200)
    if (data?.message) return String(data.message).slice(0, 200)
    if (data?.result?.message) return String(data.result.message).slice(0, 200)
    return fallback
}

let handler = async (m, { text = '', command, EliteProTech }) => {
    const input = String(text).trim()
    if (!input) return m.reply(`Usage: ${global.prefix || '.'}${command} <YouTube link or search term>`)

    let video
    let videoId = getVideoId(input)
    if (!videoId && /^https?:\/\//i.test(input)) {
        return m.reply('Send a valid HTTPS YouTube video link or search term.')
    }

    try {
        if (videoId) {
            video = {
                videoId,
                title: 'YouTube video',
                author: { name: 'Unknown' },
                seconds: 1,
                timestamp: '',
                views: 0
            }
        } else {
            video = (await searchYouTube(input, 1))[0]
            videoId = video?.videoId || ''
        }
    } catch (error) {
        const message = String(error?.message || error || 'Unknown search error')
        if (error?.code === 'HPE_HEADER_OVERFLOW' || /header overflow/i.test(message)) {
            return m.reply('YouTube search returned oversized response headers. Please retry in a moment.')
        }
        return m.reply(`Search failed: ${message.slice(0, 300)}`)
    }

    if (!videoId || !video) return m.reply(`No YouTube video found for "${input}".`)
    if (!video.seconds) return m.reply('That is a live stream, so I cannot download it as a video.')

    const watchUrl = `https://youtube.com/watch?v=${videoId}`

    try {
        const response = await axios.get(API_URL, {
            params: { url: watchUrl },
            timeout: 90000,
            validateStatus: () => true,
            headers: { Accept: 'application/json' }
        })
        const data = response.data
        const result = data?.result

        if (response.status < 200 || response.status >= 300 || data?.status !== true || !result) {
            return m.reply(`YouTube video download failed: ${apiError(data, `HTTP ${response.status}`)}`)
        }
        const downloadUrl = result.downloadUrl || result.download_url
        if (String(result.type || result.format || result.ext).toLowerCase() !== 'mp4' || !isSafeDownloadUrl(downloadUrl)) {
            return m.reply('The download service did not return a valid MP4 link.')
        }

        const title = String(result.title || video.title || '').trim().slice(0, 1000)
        const thumbnail = result.thumbnail || video.thumbnail
        const duration = typeof result.duration === 'number'
            ? `${Math.floor(result.duration / 60)}:${String(result.duration % 60).padStart(2, '0')}`
            : result.duration || video.timestamp || 'Unknown'
        const details = [
            `Channel: ${video.author?.name || 'Unknown'}`,
            `Duration: ${duration}`,
            `Views: ${Number(video.views || 0).toLocaleString()}`,
            watchUrl
        ].join('\n')
        const infoCard = `*${title || 'YouTube video'}*\n\n${details}\n\nDownloading video...`

        try {
            if (thumbnail) {
                await EliteProTech.sendMessage(m.chat, {
                    image: { url: thumbnail },
                    caption: infoCard
                }, { quoted: m })
            } else {
                await m.reply(infoCard)
            }
        } catch {
            await m.reply(infoCard)
        }

        return await EliteProTech.sendMessage(m.chat, {
            video: { url: downloadUrl },
            mimetype: 'video/mp4',
            ...(title ? { caption: title } : {})
        }, { quoted: m })
    } catch (error) {
        return m.reply(`YouTube video download failed: ${apiError(error.response?.data, error.message || 'Unable to reach the download service.')}`)
    }
}

handler.command = ['video', 'ytmp4']

export default handler

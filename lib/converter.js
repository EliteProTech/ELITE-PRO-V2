import { spawn } from 'child_process'
import fs from 'fs'
import path from 'path'
import os from 'os'
import crypto from 'crypto'
import webp from 'node-webpmux'
import sharp from 'sharp'
import { createRequire } from 'module'

const require = createRequire(import.meta.url)
let bundledFfmpegPath = null
try {
    const candidate = require('ffmpeg-static')
    if (candidate && fs.existsSync(candidate)) bundledFfmpegPath = candidate
} catch {}
const ffmpegPath = process.env.FFMPEG_PATH || bundledFfmpegPath || 'ffmpeg'

const TMP_DIR = path.join(os.tmpdir(), 'elitepro-convert')
if (!fs.existsSync(TMP_DIR)) fs.mkdirSync(TMP_DIR, { recursive: true })

function tmpFile(ext) {
    return path.join(TMP_DIR, `${Date.now()}-${crypto.randomBytes(4).toString('hex')}.${ext}`)
}

function runFfmpeg(args) {
    return new Promise((resolve, reject) => {
        const proc = spawn(ffmpegPath, ['-y', ...args])
        let stderr = ''
        proc.stderr.on('data', chunk => { stderr += chunk.toString() })
        proc.on('error', err => {
            if (err.code === 'ENOENT') {
                reject(new Error('FFmpeg is unavailable. Run npm install or npm rebuild ffmpeg-static --force, then restart the bot.'))
                return
            }
            reject(new Error(`ffmpeg failed to start: ${err.message}`))
        })
        proc.on('close', code => {
            if (code === 0) resolve()
            else reject(new Error(`ffmpeg exited with code ${code}\n${stderr.slice(-1500)}`))
        })
    })
}

async function writeInput(buffer, ext) {
    const inputPath = tmpFile(ext)
    fs.writeFileSync(inputPath, buffer)
    return inputPath
}

function cleanup(...files) {
    for (const f of files) {
        try { if (f && fs.existsSync(f)) fs.unlinkSync(f) } catch {}
    }
}

export async function toPTT(buffer, inputExt = 'bin') {
    const inputPath = await writeInput(buffer, inputExt)
    const outputPath = tmpFile('ogg')
    try {
        await runFfmpeg([
            '-i', inputPath,
            '-vn',
            '-c:a', 'libopus',
            '-ac', '1',
            '-ar', '48000',
            '-b:a', '64k',
            '-avoid_negative_ts', 'make_zero',
            outputPath
        ])
        return fs.readFileSync(outputPath)
    } finally {
        cleanup(inputPath, outputPath)
    }
}

export async function toAudio(buffer, inputExt = 'bin') {
    const inputPath = await writeInput(buffer, inputExt)
    const outputPath = tmpFile('mp3')
    try {
        await runFfmpeg([
            '-i', inputPath,
            '-vn',
            '-c:a', 'libmp3lame',
            '-b:a', '128k',
            '-ar', '44100',
            outputPath
        ])
        return fs.readFileSync(outputPath)
    } finally {
        cleanup(inputPath, outputPath)
    }
}

export async function changeAudioSpeed(buffer, inputExt = 'bin', speed = 1) {
    if (!Number.isFinite(speed) || speed < 0.5 || speed > 2) {
        throw new Error('Speed must be between 0.5 and 2.0.')
    }

    const inputPath = await writeInput(buffer, inputExt)
    const outputPath = tmpFile('ogg')
    try {
        await runFfmpeg([
            '-i', inputPath,
            '-vn',
            '-filter:a', `atempo=${speed}`,
            '-c:a', 'libopus',
            '-ac', '1',
            '-ar', '48000',
            '-b:a', '64k',
            outputPath
        ])
        return fs.readFileSync(outputPath)
    } finally {
        cleanup(inputPath, outputPath)
    }
}

async function animatedWebpToVideo(buffer) {
    const frameDir = fs.mkdtempSync(path.join(TMP_DIR, 'webp-'))
    const outputPath = tmpFile('mp4')

    try {
        const metadata = await sharp(buffer, { animated: true }).metadata()
        if (!metadata.pages || metadata.pages < 2) {
            throw new Error('This sticker is not animated.')
        }

        const entries = []
        let lastFrame
        for (let index = 0; index < metadata.pages; index++) {
            const name = `frame-${index}.png`
            await sharp(buffer, { page: index, pages: 1 })
                .flatten({ background: '#ffffff' })
                .png()
                .toFile(path.join(frameDir, name))
            const duration = Math.max(0.01, (metadata.delay?.[index] || 100) / 1000)
            entries.push(`file '${name}'`, 'option framerate 1000', `duration ${duration}`)
            lastFrame = name
        }
        entries.push(`file '${lastFrame}'`, 'option framerate 1000')
        const manifest = path.join(frameDir, 'frames.txt')
        fs.writeFileSync(manifest, entries.join('\n'))

        await runFfmpeg([
            '-f', 'concat', '-safe', '0', '-i', manifest,
            '-vf', 'fps=30,pad=ceil(iw/2)*2:ceil(ih/2)*2,setsar=1',
            '-c:v', 'libx264',
            '-preset', 'veryfast',
            '-crf', '18',
            '-pix_fmt', 'yuv420p',
            '-an',
            '-movflags', '+faststart',
            outputPath
        ])
        return fs.readFileSync(outputPath)
    } finally {
        cleanup(outputPath)
        fs.rmSync(frameDir, { recursive: true, force: true })
    }
}

export async function toVideo(buffer, inputExt = 'bin') {
    const isWebp = buffer.length >= 12 && buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP'
    if (isWebp) {
        inputExt = 'webp'
        const metadata = await sharp(buffer, { animated: true }).metadata()
        if (metadata.pages > 1) return animatedWebpToVideo(buffer)
    }
    const inputPath = await writeInput(buffer, inputExt)
    const outputPath = tmpFile('mp4')
    try {
        const isStillImage = ['webp', 'jpg', 'jpeg', 'png'].includes(inputExt)
        await runFfmpeg([
            ...(isStillImage ? ['-loop', '1'] : []),
            '-i', inputPath,
            ...(isStillImage ? ['-t', '3'] : []),
            '-c:v', 'libx264',
            '-pix_fmt', 'yuv420p',
            '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2',
            '-c:a', 'aac',
            '-b:a', '128k',
            '-movflags', '+faststart',
            outputPath
        ])
        return fs.readFileSync(outputPath)
    } finally {
        cleanup(inputPath, outputPath)
    }
}

export async function webpToMp4(buffer) {
    return toVideo(buffer, 'webp')
}

export async function toImage(buffer) {
    return sharp(buffer).rotate().png().toBuffer()
}

export async function toWebp(buffer, inputExt = 'bin', { isVideo = false } = {}) {
    if (!isVideo) {
        return sharp(buffer)
            .rotate()
            .resize({
                width: 512,
                height: 512,
                fit: 'contain',
                background: { r: 0, g: 0, b: 0, alpha: 0 }
            })
            .webp({ quality: 90, alphaQuality: 100 })
            .toBuffer()
    }

    const inputPath = await writeInput(buffer, inputExt)
    const outputPath = tmpFile('webp')
    try {
        await runFfmpeg([
            '-i', inputPath,
            '-vcodec', 'libwebp',
            '-vf', 'fps=15,scale=512:512:force_original_aspect_ratio=decrease:force_divisible_by=2,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=0x00000000,setsar=1,format=yuva420p',
            '-pix_fmt', 'yuva420p',
            '-loop', '0',
            '-preset', 'default',
            '-q:v', '70',
            '-an',
            '-fps_mode', 'cfr',
            '-t', '10',
            outputPath
        ])
        return fs.readFileSync(outputPath)
    } finally {
        cleanup(inputPath, outputPath)
    }
}

export async function addStickerExif(webpBuffer, { packname = '', author = '' } = {}) {
    const exifData = {
        'sticker-pack-id': crypto.randomBytes(16).toString('hex'),
        'sticker-pack-name': packname,
        'sticker-pack-publisher': author,
        'emojis': ['🤖']
    }

    const exifHeader = Buffer.from([
        0x49, 0x49, 0x2A, 0x00,
        0x08, 0x00, 0x00, 0x00,
        0x01, 0x00,
        0x41, 0x57, 0x07, 0x00,
        0x00, 0x00, 0x00, 0x00,
        0x16, 0x00, 0x00, 0x00
    ])

    const jsonBuffer = Buffer.from(JSON.stringify(exifData), 'utf-8')
    const exif = Buffer.concat([exifHeader, jsonBuffer])
    exif.writeUIntLE(jsonBuffer.length, 14, 4)

    const image = new webp.Image()
    await image.load(webpBuffer)
    image.exif = exif
    return image.save(null, { exif: true })
}

export async function videoThumbnail(buffer, inputExt = 'mp4', atSeconds = 0) {
    const inputPath = await writeInput(buffer, inputExt)
    const outputPath = tmpFile('jpg')
    try {
        await runFfmpeg([
            '-ss', String(atSeconds),
            '-i', inputPath,
            '-frames:v', '1',
            '-q:v', '3',
            outputPath
        ])
        return fs.readFileSync(outputPath)
    } finally {
        cleanup(inputPath, outputPath)
    }
}

import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
import { randomUUID } from 'crypto'

const projectRoot = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const defaultDatabaseDirectory = path.join(projectRoot, 'database')

export function getDatabaseDirectory() {
    const configuredDatabaseDirectory = process.env.BOT_DATA_DIR?.trim()
    return configuredDatabaseDirectory
        ? path.resolve(configuredDatabaseDirectory)
        : defaultDatabaseDirectory
}

export function getDatabasePath(name) {
    return path.join(getDatabaseDirectory(), name)
}

export function getDatabaseSourcePath(name) {
    const currentPath = getDatabasePath(name)
    if (fs.existsSync(currentPath)) return currentPath

    const legacyPath = path.join(defaultDatabaseDirectory, name)
    return fs.existsSync(legacyPath) ? legacyPath : currentPath
}

export function readDatabaseJson(name, fallback = {}) {
    const currentPath = getDatabasePath(name)
    const legacyPath = path.join(defaultDatabaseDirectory, name)
    for (const file of currentPath === legacyPath ? [currentPath] : [currentPath, legacyPath]) {
        try {
            return JSON.parse(fs.readFileSync(file, 'utf8'))
        } catch {}
    }
    return fallback
}

export function writeDatabaseJson(name, value) {
    const file = getDatabasePath(name)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    const temporary = `${file}.${process.pid}.${randomUUID()}.tmp`
    try {
        fs.writeFileSync(temporary, JSON.stringify(value, null, 2), { flag: 'wx' })
        fs.renameSync(temporary, file)
    } finally {
        try {
            if (fs.existsSync(temporary)) fs.unlinkSync(temporary)
        } catch {}
    }
}

export function readOwnerList() {
    const owners = readDatabaseJson('owner.json', [])
    return Array.isArray(owners) ? owners.map(String).filter(Boolean) : []
}

export function writeOwnerList(owners) {
    writeDatabaseJson('owner.json', [...new Set(owners.map(String).filter(Boolean))])
}

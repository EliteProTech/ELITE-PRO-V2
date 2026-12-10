import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
import { randomUUID } from 'crypto'
import { MongoClient } from 'mongodb'

const projectRoot = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const defaultDatabaseDirectory = path.join(projectRoot, 'database')
const mongoCollectionName = 'v2bot_database'
const mongoServerSelectionTimeoutMs = 10000
const mongoCache = new Map()
let mongoClient
let mongoCollection
let mongoWriteChain = Promise.resolve()

export async function initializeDatabase() {
    const databaseConfig = global.databaseConfig || {}
    const uri = String(databaseConfig.mongodbUri || '').trim()
    if (!uri) return { backend: 'local' }
    const databaseName = String(databaseConfig.mongoDatabaseName || 'eliteprov2data').trim()

    const client = new MongoClient(uri, {
        serverSelectionTimeoutMS: mongoServerSelectionTimeoutMs
    })
    try {
        await client.connect()
        const collection = client.db(databaseName).collection(mongoCollectionName)
        const documents = await collection.find({}, { projection: { _id: 0, name: 1, value: 1 } }).toArray()
        for (const document of documents) {
            if (typeof document.name === 'string') mongoCache.set(document.name, document.value)
        }

        const localFiles = fs.existsSync(getDatabaseDirectory())
            ? fs.readdirSync(getDatabaseDirectory(), { withFileTypes: true })
                .filter(entry => entry.isFile() && entry.name.endsWith('.json'))
                .map(entry => entry.name)
            : []
        for (const name of localFiles) {
            if (mongoCache.has(name)) continue
            const file = getDatabasePath(name)
            try {
                const value = JSON.parse(fs.readFileSync(file, 'utf8'))
                mongoCache.set(name, value)
                await collection.insertOne({ name, value })
            } catch {}
        }
        mongoClient = client
        mongoCollection = collection
        return { backend: 'mongodb', database: databaseName, collection: mongoCollectionName }
    } catch (error) {
        await client.close().catch(() => {})
        throw new Error(`MongoDB database initialization failed: ${error.message || error}`)
    }
}

export async function closeDatabase() {
    await mongoWriteChain.catch(() => {})
    if (mongoClient) await mongoClient.close().catch(() => {})
    mongoClient = undefined
    mongoCollection = undefined
}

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
    if (mongoCollection) return mongoCache.has(name) ? structuredClone(mongoCache.get(name)) : fallback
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
    if (mongoCollection) {
        const snapshot = structuredClone(value)
        mongoCache.set(name, snapshot)
        mongoWriteChain = mongoWriteChain
            .catch(() => {})
            .then(() => mongoCollection?.replaceOne({ name }, { name, value: snapshot }, { upsert: true }))
            .catch(error => console.error(`[DATABASE] MongoDB write failed for ${name}:`, error.message || error))
        return
    }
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

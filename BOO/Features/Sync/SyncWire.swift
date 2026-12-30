import CryptoKit
import Foundation

/// Sync with BOO on Windows over the local network: what is sent, how two copies merge, and the encrypted channel.
/// The PC side is windows/src/core/sync.ts; both files must agree, and windows/test/sync-vector.json holds them to it.
///
/// The PC always connects to the Mac. The pairing code carries this Mac's address and a one-time secret; after that
/// both keep a random 32-byte key. Every connection adds a fresh X25519 exchange, so a recorded session can't be
/// opened later, even by someone who learns the key.
enum SyncWire {
    static let port: UInt16 = 47_816
    static let version = 1
    static let maxFrame = 32 * 1024 * 1024
}

// MARK: - Pairing code

/// 4 address bytes + 6 secret bytes, in base32 without I, L, O and U.
struct PairingCode: Equatable {
    let address: [UInt8]
    let secret: Data

    private static let alphabet = Array("0123456789ABCDEFGHJKMNPQRSTVWXYZ")

    /// "XXXX-XXXX-XXXX-XXXX"
    var text: String {
        let bits = (address + secret).flatMap { byte in (0..<8).reversed().map { (byte >> $0) & 1 } }
        let chars = stride(from: 0, to: bits.count, by: 5).map { i in Self.alphabet[bits[i..<i + 5].reduce(0) { $0 << 1 | Int($1) }] }
        return stride(from: 0, to: chars.count, by: 4).map { String(chars[$0..<$0 + 4]) }.joined(separator: "-")
    }
}

// MARK: - Encrypted channel

enum SyncCryptoError: Error { case badFrame }

/// AES-256-GCM with a counter nonce: a frame that is changed, repeated, dropped or reordered fails to open.
struct SyncSealer {
    private let key: SymmetricKey
    private var n: UInt64 = 0
    init(key: SymmetricKey) { self.key = key }

    private mutating func nonce() throws -> AES.GCM.Nonce {
        let bytes = Data(count: 4) + withUnsafeBytes(of: n.bigEndian) { Data($0) }
        n += 1
        return try AES.GCM.Nonce(data: bytes)
    }

    mutating func seal(_ plain: Data) throws -> Data {
        let box = try AES.GCM.seal(plain, using: key, nonce: nonce())
        return box.ciphertext + box.tag
    }

    mutating func open(_ sealed: Data) throws -> Data {
        guard sealed.count >= 16 else { throw SyncCryptoError.badFrame }
        return try AES.GCM.open(AES.GCM.SealedBox(nonce: nonce(), ciphertext: sealed.dropLast(16), tag: sealed.suffix(16)), using: key)
    }
}

/// Keys for the two directions, bound to both greetings, so neither side can be fed another session's traffic.
func syncSessionKeys(mine: Curve25519.KeyAgreement.PrivateKey, theirs: Data, shared: Data, pcHello: Data, macHello: Data) throws -> (pcToMac: SymmetricKey, macToPC: SymmetricKey) {
    let dh = try mine.sharedSecretFromKeyAgreement(with: .init(rawRepresentation: theirs)).withUnsafeBytes { Data($0) }
    let salt = Data(SHA256.hash(data: pcHello + macHello))
    let okm = HKDF<SHA256>.deriveKey(inputKeyMaterial: SymmetricKey(data: dh + shared), salt: salt, info: Data("boo-sync-1".utf8), outputByteCount: 64)
        .withUnsafeBytes { Data($0) }
    return (SymmetricKey(data: okm.prefix(32)), SymmetricKey(data: okm.suffix(32)))
}

// MARK: - What is sent (times in epoch milliseconds, ids in lower case)

struct WireTask: Codable, Sendable {
    var id: String, title: String
    var notes: String?, urlString: String?
    var createdAt: Double, updatedAt: Double
    var completedAt: Double?, dueAt: Double?
    var isCompleted: Bool
    var sortOrder: Double, totalFocusSeconds: Double
}

struct WireNote: Codable, Sendable {
    var dayKey: String, content: String
    var updatedAt: Double
    /// PC → Mac: the text both had after the last sync.
    var base: String?
}

struct WireSession: Codable, Sendable {
    var id: String
    var taskID: String?
    var startedAt: Double
    var endedAt: Double?
    var plannedDurationSeconds: Double, actualFocusSeconds: Double
    var status: String, sessionType: String
}

struct WireFeed: Codable, Sendable, Equatable { var url: String?; var at: Double }

/// A provider sign-in the sender has itself. Only the access token BOO reads usage with, never a refresh token: those
/// are replaced on use, so a copy would sign the other computer out. `token` is nil while the sender has no fresh one.
struct WireSignIn: Codable, Sendable, Equatable {
    var token: String?
    var account: String?
    var exp: Double?
    func isUsable(at now: Date = Date()) -> Bool { token != nil && (exp ?? .infinity) > now.epochMs + 60_000 }
}

struct WireReminder: Codable, Sendable { var id: String, title: String; var isCompleted: Bool; var dueAt: Double?; var hasTime: Bool }
struct WireNewReminder: Codable, Sendable { var id: String, title: String; var dueAt: Double? }

/// A list that drops entries it can't read, so one odd record never stops everything else from syncing.
struct Lossy<T: Codable & Sendable>: Codable, Sendable {
    var items: [T]
    init(_ items: [T]) { self.items = items }
    private struct Entry: Decodable { let value: T?; init(from d: Decoder) throws { value = try? T(from: d) } }
    init(from d: Decoder) throws { items = try d.singleValueContainer().decode([Entry].self).compactMap(\.value) }
    func encode(to e: Encoder) throws { var c = e.singleValueContainer(); try c.encode(items) }
}

struct WireState: Codable, Sendable {
    var tasks: Lossy<WireTask>
    /// Deleted task id → when.
    var deleted: [String: Double]
    /// Deleted tasks that were completed: id → when. Missing from versions before 1.0.5.
    var fed: [String: Double]?
    var notes: Lossy<WireNote>
    var sessions: Lossy<WireSession>
    var feeds: [String: WireFeed]
    var signIns: [String: WireSignIn]
    /// Mac → PC: Apple Reminders, or nil while BOO has no access to them.
    var reminders: [WireReminder]?
    /// Mac → PC: which of the PC's new reminders are in Apple Reminders now (PC id → Apple id).
    var added: [String: String]?
    /// PC → Mac: reminders written on the PC, and ones ticked or unticked there.
    var newReminders: Lossy<WireNewReminder>?
    var doneReminders: [String: Bool]?
}

// MARK: - Merging: the same rules on both computers, so both end with the same data

enum SyncMerge {
    /// One day's note from two computers. Edited on both while apart, both texts are kept.
    static func text(mac: String, pc: String, base: String?) -> String {
        if mac == pc || pc == base { return mac }
        if mac == base || mac.isEmpty || pc.contains(mac) { return pc }
        if pc.isEmpty || mac.contains(pc) { return mac }
        return "\(mac)\n\n\(pc)"
    }

    /// The later change wins. Two links from before pairing both stay, each on its own computer.
    static func feed(mine: WireFeed, theirs: WireFeed?) -> WireFeed {
        guard let theirs else { return mine }
        if theirs.at != mine.at { return theirs.at > mine.at ? theirs : mine }
        return mine.url != nil ? mine : theirs
    }
}

extension Date {
    /// Whole milliseconds, so a time survives the trip to the PC and back unchanged.
    var epochMs: Double { (timeIntervalSince1970 * 1000).rounded() }
    init(epochMs: Double) { self.init(timeIntervalSince1970: epochMs / 1000) }
}

extension Int {
    /// Numbers from the network: never crash on one that doesn't fit.
    init(wire d: Double) { self = d.isFinite ? Int(Swift.max(-1e15, Swift.min(1e15, d))) : 0 }
}

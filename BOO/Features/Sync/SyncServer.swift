import CryptoKit
import Foundation
import Network
import SystemConfiguration

/// A PC this Mac is paired with. Kept in the Keychain.
struct SyncPeer: Codable, Identifiable, Equatable { var id: String, name: String, key: Data }

/// Listens for paired PCs on the local network. Nothing is read or answered until a PC has proved it holds the key
/// (or, while pairing, the code that is on screen).
@MainActor
final class SyncServer {
    /// The key for a paired PC's id.
    var key: (String) -> Data? = { _ in nil }
    /// The secret of the code on screen, or nil when there is none.
    var pairingSecret: () -> Data? = { nil }
    var onPairingFailed: () -> Void = {}
    /// A PC used the code: stores it and returns its new identity.
    var onPaired: (_ name: String) -> SyncPeer? = { _ in nil }
    var onSync: (_ peer: String, _ state: WireState) async -> WireState? = { _, _ in nil }
    var onRemoved: (_ peer: String) -> Void = { _ in }
    var onConnectionsChanged: () -> Void = {}
    var onListening: (_ error: String?) -> Void = { _ in }

    private var listener: NWListener?
    private var links: [SyncLink] = []
    private let port: UInt16
    init(port: UInt16 = SyncWire.port) { self.port = port }

    var connectedPeers: Set<String> { Set(links.compactMap(\.peer)) }

    func start() {
        guard listener == nil else { return }
        let options = NWProtocolTCP.Options()
        options.noDelay = true
        options.enableKeepalive = true
        let params = NWParameters(tls: nil, tcp: options)
        params.allowLocalEndpointReuse = true
        guard let port = NWEndpoint.Port(rawValue: port), let l = try? NWListener(using: params, on: port) else {
            onListening("BOO couldn’t open the sync port.")
            return
        }
        listener = l
        l.newConnectionHandler = { [weak self] c in MainActor.assumeIsolated { self?.accept(c) } }
        l.stateUpdateHandler = { [weak self, weak l] s in
            MainActor.assumeIsolated {
                guard let self, let l, self.listener === l else { return }
                switch s {
                case .ready: self.onListening(nil)
                case .failed:
                    self.onListening("Another app is using BOO’s sync port. BOO keeps trying.")
                    l.cancel()
                    self.listener = nil
                    DispatchQueue.main.asyncAfter(deadline: .now() + 10) { [weak self] in MainActor.assumeIsolated { if self?.wanted == true { self?.start() } } }
                default: break
                }
            }
        }
        wanted = true
        l.start(queue: .main)
    }
    private var wanted = false

    func stop() {
        wanted = false
        listener?.cancel()
        listener = nil
        links.forEach { $0.close() }
    }

    private func accept(_ c: NWConnection) {
        guard links.count < 16 else { c.cancel(); return }
        let link = SyncLink(c, server: self)
        links.append(link)
        link.start()
    }

    fileprivate func ended(_ link: SyncLink) {
        links.removeAll { $0 === link }
        if link.peer != nil { onConnectionsChanged() }
    }

    /// The PC came back on a new connection: the old one is dead even if TCP hasn't noticed.
    fileprivate func authenticated(_ link: SyncLink) {
        links.filter { $0 !== link && $0.peer == link.peer }.forEach { $0.close() }
        onConnectionsChanged()
    }

    /// Something changed on this Mac: every PC whose last copy is out of date asks for the new one.
    func announce(_ state: Data) { for l in links where l.peer != nil && l.lastSent != nil && l.lastSent != state { l.send(["t": "changed"]) } }

    /// The state a PC holds after a round.
    func remember(_ state: Data, for peer: String) { links.first { $0.peer == peer }?.lastSent = state }

    func remove(_ peer: String) { for l in links where l.peer == peer { l.send(["t": "bye"]); l.close() } }

    // MARK: This Mac on the network

    /// IPv4 addresses of Wi-Fi and Ethernet, the main one first.
    static func addresses() -> [String] {
        var list: UnsafeMutablePointer<ifaddrs>?
        guard getifaddrs(&list) == 0 else { return [] }
        defer { freeifaddrs(list) }
        var found: [(String, String)] = []
        for i in sequence(first: list, next: { $0?.pointee.ifa_next }) {
            guard let i = i?.pointee, let addr = i.ifa_addr, addr.pointee.sa_family == UInt8(AF_INET), i.ifa_flags & UInt32(IFF_UP) != 0 else { continue }
            let name = String(cString: i.ifa_name)
            guard name.hasPrefix("en") || name.hasPrefix("bridge") else { continue } // no VPN tunnels
            var host = [CChar](repeating: 0, count: Int(NI_MAXHOST))
            guard getnameinfo(addr, socklen_t(addr.pointee.sa_len), &host, socklen_t(host.count), nil, 0, NI_NUMERICHOST) == 0 else { continue }
            let ip = String(decoding: host.prefix { $0 != 0 }.map(UInt8.init(bitPattern:)), as: UTF8.self)
            if !ip.hasPrefix("169.254.") { found.append((name, ip)) }
        }
        let primary = (SCDynamicStoreCopyValue(nil, "State:/Network/Global/IPv4" as CFString) as? [String: Any])?["PrimaryInterface"] as? String
        return found.sorted { ($0.0 == primary ? "" : $0.0) < ($1.0 == primary ? "" : $1.0) }.map(\.1)
    }

    static var macInfo: [String: Any] {
        let host = (SCDynamicStoreCopyLocalHostName(nil) as String?).map { $0 + ".local" } ?? ""
        return ["name": (SCDynamicStoreCopyComputerName(nil, nil) as String?) ?? "Mac", "host": host, "addresses": addresses()]
    }
}

/// One connection from a PC: greeting, then sealed frames.
@MainActor
private final class SyncLink {
    private let conn: NWConnection
    private weak var server: SyncServer?
    private var buffer = Data()
    private var incoming: SyncSealer?
    private var outgoing: SyncSealer?
    private var claimed = ""
    private(set) var peer: String?
    var lastSent: Data?
    private var lastHeard = Date()
    private var watchdog: Task<Void, Never>?
    private var closed = false

    init(_ c: NWConnection, server: SyncServer) { conn = c; self.server = server }

    func start() {
        conn.stateUpdateHandler = { [weak self] s in
            MainActor.assumeIsolated {
                switch s {
                case .failed, .cancelled: self?.close()
                default: break
                }
            }
        }
        conn.start(queue: .main)
        receive()
        // 10 seconds to prove who it is; after that the PC pings every 25 seconds.
        watchdog = Task { [weak self] in
            try? await Task.sleep(for: .seconds(10))
            while let self, !Task.isCancelled {
                if self.peer == nil || Date().timeIntervalSince(self.lastHeard) > 80 { self.close(); return }
                try? await Task.sleep(for: .seconds(20))
            }
        }
    }

    func close() {
        guard !closed else { return }
        closed = true
        watchdog?.cancel()
        // Lets a last message leave before the connection goes away.
        conn.send(content: nil, contentContext: .finalMessage, isComplete: true, completion: .contentProcessed { [conn] _ in conn.cancel() })
        server?.ended(self)
    }

    private func receive() {
        conn.receive(minimumIncompleteLength: 1, maximumLength: 65_536) { [weak self] data, _, done, error in
            MainActor.assumeIsolated {
                guard let self, !self.closed else { return }
                if let data { self.buffer.append(data) }
                do { try self.drain() } catch { self.close(); return }
                if done || error != nil { self.close() } else if !self.closed { self.receive() }
            }
        }
    }

    private func drain() throws {
        while buffer.count >= 4, !closed {
            let n = buffer.prefix(4).reduce(0) { $0 << 8 | Int($1) }
            // A stranger can't make BOO hold more than a greeting.
            guard n <= (peer == nil ? 4096 : SyncWire.maxFrame) else { throw SyncCryptoError.badFrame }
            guard buffer.count >= 4 + n else { return }
            let body = Data(buffer.dropFirst(4).prefix(n))
            buffer = Data(buffer.dropFirst(4 + n))
            if incoming == nil { try greet(body) } else { try read(body) }
        }
    }

    private func write(_ body: Data) {
        conn.send(content: withUnsafeBytes(of: UInt32(body.count).bigEndian) { Data($0) } + body, completion: .idempotent)
    }

    private struct Hello: Decodable { let v: Int; let id: String; let pk: Data }

    private func greet(_ body: Data) throws {
        let hello = try JSONDecoder().decode(Hello.self, from: body)
        func refuse(_ why: String) { write(Data(#"{"error":"\#(why)"}"#.utf8)); close() }
        guard hello.v == SyncWire.version else { return refuse("version") }
        guard let server, let key = hello.id == "pair" ? server.pairingSecret() : server.key(hello.id) else { return refuse("unknown") }
        let mine = Curve25519.KeyAgreement.PrivateKey()
        let reply = try JSONSerialization.data(withJSONObject: ["v": SyncWire.version, "pk": mine.publicKey.rawRepresentation.base64EncodedString()])
        let keys = try syncSessionKeys(mine: mine, theirs: hello.pk, shared: key, pcHello: body, macHello: reply)
        incoming = SyncSealer(key: keys.pcToMac)
        outgoing = SyncSealer(key: keys.macToPC)
        claimed = hello.id
        write(reply)
    }

    func send(_ message: [String: Any]) {
        guard !closed, let plain = try? JSONSerialization.data(withJSONObject: message) else { return }
        seal(plain)
    }

    private func seal(_ plain: Data) {
        guard let frame = try? outgoing?.seal(plain) else { return }
        write(frame)
    }

    private struct Message: Decodable { let t: String; let name: String?; let state: WireState? }
    private struct StateReply: Encodable { let t = "state"; let state: WireState }

    private func read(_ frame: Data) throws {
        let plain: Data
        do { plain = try incoming!.open(frame) } catch {
            if claimed == "pair" { server?.onPairingFailed() }
            throw error
        }
        lastHeard = Date()
        let m = try JSONDecoder().decode(Message.self, from: plain)
        guard let server else { return }
        guard let peer else {
            guard m.t == "hi" else { throw SyncCryptoError.badFrame }
            if claimed == "pair" {
                // The code works once: a second PC that also proved it knows it is turned away.
                guard server.pairingSecret() != nil, let new = server.onPaired(String((m.name ?? "PC").prefix(64))) else { throw SyncCryptoError.badFrame }
                self.peer = new.id
                send(["t": "paired", "id": new.id, "key": new.key.base64EncodedString(), "mac": SyncServer.macInfo])
            } else {
                self.peer = claimed
                send(["t": "ok", "mac": SyncServer.macInfo])
            }
            server.authenticated(self)
            return
        }
        switch m.t {
        case "ping": send(["t": "pong"])
        case "bye": server.onRemoved(peer)
        case "sync":
            guard let state = m.state else { throw SyncCryptoError.badFrame }
            Task { [weak self] in
                guard let merged = await server.onSync(peer, state), let self, !self.closed, let out = try? JSONEncoder().encode(StateReply(state: merged)) else { return }
                self.seal(out)
            }
        default: break
        }
    }
}

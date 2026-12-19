import Foundation

/// A PDF the reader can hand to PDFKit. `pdf` is a whole document, never a
/// truncated download: a prefix is not a PDF unless its xref and trailer are
/// rebuilt into one.
public struct PaperPDFPageDocument: Equatable, Sendable {
  public let pdf: Data
  /// Pages in the paper. Not the page count of `pdf` when this is only an excerpt.
  public let pageCount: Int
  /// Paper pages (0-based) that `pdf` draws, in order. Empty when `complete`:
  /// page i of `pdf` is paper page i, and PDFKit is the authority for the count.
  public let pages: [Int]
  public let complete: Bool
}

public enum PaperPDFEvent: Equatable, Sendable {
  /// 0...1 while the length is known, nil while it is not.
  case progress(Double?)
  case opened(PaperPDFPageDocument)
}

struct PaperPDFLinearHint: Equatable, Sendable {
  /// Byte offset just past page 1. The spec's /E.
  var endOfFirstPage: Int
  var pageCount: Int
  var fileLength: Int
}

/// Decides when a download can draw a page, without PDFKit.
///
/// A linearized file (Fast Web View) stores page 1 and a xref before /E, so a
/// prefix can become a one-page PDF. A normal file stores the xref at the end,
/// so the same prefix must not be treated as a page: the tail and the objects
/// the page points at have to be read first, then assembled the same way.
/// xref streams and object streams are left unsupported: those files fall
/// through to the full download instead of a guessed page.
public enum PaperPDFPages {
  public static func pageOne(prefix: Data, fileLength: Int) -> PaperPDFPageDocument? {
    guard let hint = linearHint(in: prefix), prefix.count >= hint.endOfFirstPage, fileLength >= hint.endOfFirstPage
    else { return nil }
    let slice = Data(prefix.prefix(hint.endOfFirstPage))
    guard case .document(let doc) = assemble(length: slice.count, read: slice.read, pages: [0]) else { return nil }
    return PaperPDFPageDocument(
      pdf: doc.pdf, pageCount: max(doc.pageCount, hint.pageCount), pages: [0], complete: false)
  }

  /// `pageOne` over a download in progress. The hint is read from the first
  /// 8 KB and the prefix only once page 1's end (/E) has arrived, so a normal
  /// file is not read back whole on every chunk.
  static func pageOne(received: Int, fileLength: Int, read: (Range<Int>) -> Data?) -> PaperPDFPageDocument? {
    guard let head = read(0..<min(received, 8192)), let hint = linearHint(in: head),
      received >= hint.endOfFirstPage, let prefix = read(0..<hint.endOfFirstPage)
    else { return nil }
    return pageOne(prefix: prefix, fileLength: fileLength)
  }

  /// Page excerpts of a file whose bytes `read` can already see. Nil when the
  /// xref or a needed object is missing, so a short prefix of a normal PDF
  /// does not come back as a page.
  public static func excerpt(_ file: Data, pages: [Int]) -> PaperPDFPageDocument? {
    guard case .document(let doc) = assemble(length: file.count, read: file.read, pages: pages) else { return nil }
    return doc
  }

  static func linearHint(in data: Data) -> PaperPDFLinearHint? {
    let window = data.prefix(8192)
    let head: Data
    if let stream = window.range(of: Data("stream".utf8)) {
      head = Data(window[..<stream.lowerBound])
    } else {
      head = Data(window)
    }
    guard head.range(of: Data("/Linearized".utf8)) != nil else { return nil }
    guard let end = head.int(afterName: "E"), let pages = head.int(afterName: "N"), let length = head.int(afterName: "L"),
      end > 0, pages > 0, length >= end
    else { return nil }
    return PaperPDFLinearHint(endOfFirstPage: end, pageCount: pages, fileLength: length)
  }

  static func assemble(length: Int, read: (Range<Int>) -> Data?, pages requested: [Int]) -> PDFAssembly {
    let pages = requested.reduce(into: [Int]()) { if $1 >= 0, !$0.contains($1) { $0.append($1) } }
    guard length > 0, !pages.isEmpty else { return .unsupported }
    let tailCount = min(length, 64 * 1024)
    let tailStart = length - tailCount
    guard read(tailStart..<length) != nil else { return .missing([tailStart..<length]) }
    guard let tail = read(tailStart..<length), let xrefAt = startXref(in: tail, length: length)
    else { return .unsupported }
    guard let xrefBlob = read(xrefAt..<length) else {
      return xrefAt < tailStart ? .missing([xrefAt..<tailStart]) : .unsupported
    }
    guard xrefBlob.looksLikeXref else { return .unsupported }
    switch xrefChain(xrefBlob, at: xrefAt, length: length, read: read) {
    case .missing(let ranges):
      return .missing(ranges)
    case .unsupported:
      return .unsupported
    case .table(let entries, let root):
      switch pageList(entries: entries, root: root, xrefAt: xrefAt, length: length, read: read) {
      case .missing(let ranges):
        return .missing(ranges)
      case .unsupported:
        return .unsupported
      case .found(let found, let count):
        guard pages.allSatisfy({ $0 < found.count }) else { return .unsupported }
        let objects = pages.map { found[$0] }
        switch closure(of: objects, entries: entries, xrefAt: xrefAt, length: length, read: read) {
        case .missing(let ranges):
          return .missing(ranges)
        case .unsupported:
          return .unsupported
        case .objects(let have):
          guard objects.allSatisfy({ have[$0] != nil }), let pdf = assemblePDF(have, pages: objects), pdf.hasClassicTrailer
          else { return .unsupported }
          return .document(PaperPDFPageDocument(pdf: pdf, pageCount: count, pages: pages, complete: false))
        }
      }
    }
  }

  static func coalesce(_ ranges: [Range<Int>], gap: Int = 2048, limit: Int) -> [Range<Int>] {
    let clipped = ranges.compactMap { range -> Range<Int>? in
      let lower = max(0, range.lowerBound)
      let upper = min(limit, range.upperBound)
      return lower < upper ? lower..<upper : nil
    }.sorted { $0.lowerBound < $1.lowerBound }
    var out: [Range<Int>] = []
    for range in clipped {
      if let last = out.last, range.lowerBound <= last.upperBound + gap {
        out[out.count - 1] = last.lowerBound..<max(last.upperBound, range.upperBound)
      } else {
        out.append(range)
      }
    }
    return out
  }
}

enum PDFAssembly: Equatable {
  case document(PaperPDFPageDocument)
  case missing([Range<Int>])
  case unsupported
}

/// Names whose targets are not needed to paint a page, and which would pull
/// the rest of the paper (the other pages, the outline, annotations) in with them.
private let skippedPDFKeys: Set<String> = [
  "Parent", "Prev", "Annots", "StructParents", "Metadata", "PieceInfo", "AF", "Outlines", "Names", "OpenAction",
  "Dest", "StructTreeRoot", "OCProperties", "Threads", "AA", "AcroForm", "MarkInfo", "OutputIntents", "Dests",
]

private enum XRefLoad {
  case table([Int: Int], root: Int)
  case missing([Range<Int>])
  case unsupported
}

private enum PageList {
  case found([Int], count: Int)
  case missing([Range<Int>])
  case unsupported
}

private enum ObjectClosure {
  case objects([Int: Data])
  case missing([Range<Int>])
  case unsupported
}

private func startXref(in tail: Data, length: Int) -> Int? {
  let bytes = Data(tail)
  let needle = Data("startxref".utf8)
  var upper = bytes.count
  while upper > 0 {
    let window = Data(bytes.prefix(upper))
    guard let found = window.range(of: needle, options: .backwards) else { return nil }
    let at = found.upperBound - window.startIndex
    if let n = bytes.asciiInt(from: bytes.startIndex + at), (0..<length).contains(n) { return n }
    let next = found.lowerBound - window.startIndex
    if next >= upper { return nil }
    upper = next
  }
  return nil
}

/// The newest xref wins. An older /Prev that sits outside `length` is the main
/// xref of a linearized prefix: page 1 does not need it, so it is ignored. A
/// /Prev inside the file whose bytes are not loaded yet is a hole to fetch.
private func xrefChain(_ blob: Data, at origin: Int, length: Int, read: (Range<Int>) -> Data?) -> XRefLoad {
  guard let parsed = parseXref(blob, objectDelta: 0) else { return .unsupported }
  var entries = parsed.entries
  guard let root = parsed.root else { return .unsupported }
  if let prev = parsed.prev, (0..<origin).contains(prev) {
    let span = prev..<origin
    if span.count > 2 * 1024 * 1024 { return .unsupported }
    guard let older = read(span) else { return .missing([span]) }
    guard let parsedOlder = parseXref(older, objectDelta: 0) else { return .unsupported }
    for (number, offset) in parsedOlder.entries where entries[number] == nil {
      entries[number] = offset
    }
  }
  return .table(entries, root: root)
}

private func pageList(
  entries: [Int: Int], root: Int, xrefAt: Int, length: Int, read: (Range<Int>) -> Data?
) -> PageList {
  guard let rootRange = objectSpan(root, entries: entries, xrefAt: xrefAt, length: length) else { return .unsupported }
  guard let rootBytes = read(rootRange) else { return .missing([rootRange]) }
  guard let catalog = parseObject(rootBytes), case .dict(let catalogDict) = catalog,
    let pagesRef = pdfRef(catalogDict["Pages"])
  else { return .unsupported }
  var found: [Int] = []
  var declared: Int?
  var missing: [Range<Int>] = []
  var visiting: Set<Int> = []
  func walk(_ number: Int) {
    if visiting.contains(number) { return }
    visiting.insert(number)
    guard let span = objectSpan(number, entries: entries, xrefAt: xrefAt, length: length) else { return }
    guard let bytes = read(span) else {
      missing.append(span)
      return
    }
    guard bytes.containsEndobj, let value = parseObject(bytes), case .dict(let dict) = value else { return }
    if pdfName(dict["Type"]) == "Page" {
      found.append(number)
      return
    }
    if declared == nil, let count = pdfInt(dict["Count"]) { declared = count }
    if let kids = pdfArray(dict["Kids"]) {
      for kid in kids {
        if let number = pdfRef(Optional(kid)) { walk(number) }
      }
    }
  }
  walk(pagesRef)
  if !missing.isEmpty { return .missing(missing) }
  guard !found.isEmpty else { return .unsupported }
  return .found(found, count: max(declared ?? found.count, found.count))
}

private func closure(
  of roots: [Int], entries: [Int: Int], xrefAt: Int, length: Int, read: (Range<Int>) -> Data?
) -> ObjectClosure {
  var have: [Int: Data] = [:]
  var missing: [Range<Int>] = []
  var stack = roots
  var seen: Set<Int> = []
  while let number = stack.popLast() {
    if seen.contains(number) { continue }
    seen.insert(number)
    guard let span = objectSpan(number, entries: entries, xrefAt: xrefAt, length: length) else { continue }
    guard let bytes = read(span) else {
      missing.append(span)
      continue
    }
    guard bytes.containsEndobj else { return .unsupported }
    have[number] = bytes
    guard let value = parseObject(bytes) else { continue }
    for ref in refs(in: value, key: nil) where !seen.contains(ref) {
      stack.append(ref)
    }
  }
  if !missing.isEmpty { return .missing(missing) }
  guard roots.allSatisfy({ have[$0] != nil }) else { return .unsupported }
  return .objects(have)
}

/// The byte range of one object. Objects that follow a linearized first-page
/// xref must not be cut off at that xref; objects that precede it end there.
private func objectSpan(_ number: Int, entries: [Int: Int], xrefAt: Int, length: Int) -> Range<Int>? {
  guard let start = entries[number], (0..<length).contains(start) else { return nil }
  var ends = entries.values.filter { $0 > start && $0 <= length }
  if xrefAt > start { ends.append(xrefAt) }
  ends.append(length)
  guard let end = ends.min(), end > start else { return nil }
  return start..<end
}

private func assemblePDF(_ have: [Int: Data], pages: [Int]) -> Data? {
  guard let maxObject = have.keys.max(), !pages.isEmpty else { return nil }
  let pagesID = maxObject + 1
  let catalogID = pagesID + 1
  var out = Data("%PDF-1.4\n%".utf8)
  out.append(contentsOf: [0xE2, 0xE3, 0xCF, 0xD3, 0x0A])
  var at: [Int: Int] = [:]
  for number in have.keys.sorted() {
    guard var blob = have[number] else { continue }
    if pages.contains(number) { blob = rewriteParent(blob, to: pagesID) }
    if blob.last != 0x0A { blob.append(0x0A) }
    at[number] = out.count
    out.append(blob)
  }
  let kids = pages.map { "\($0) 0 R" }.joined(separator: " ")
  let pagesObject = "\(pagesID) 0 obj\n<< /Type /Pages /Count \(pages.count) /Kids [ \(kids) ] >>\nendobj\n"
  let catalog = "\(catalogID) 0 obj\n<< /Type /Catalog /Pages \(pagesID) 0 R >>\nendobj\n"
  at[pagesID] = out.count
  out.append(Data(pagesObject.utf8))
  at[catalogID] = out.count
  out.append(Data(catalog.utf8))
  let size = catalogID + 1
  let xrefAt = out.count
  var xref = "xref\n0 \(size)\n" + xrefEntry(0, 65535, "f")
  for number in 1..<size {
    xref += at[number].map { xrefEntry($0, 0, "n") } ?? xrefEntry(0, 0, "f")
  }
  xref += "trailer\n<< /Size \(size) /Root \(catalogID) 0 R >>\nstartxref\n\(xrefAt)\n%%EOF\n"
  out.append(Data(xref.utf8))
  return out
}

private func xrefEntry(_ offset: Int, _ generation: Int, _ kind: String) -> String {
  String(format: "%010d %05d \(kind) \n", offset, generation)
}

private func rewriteParent(_ blob: Data, to parent: Int) -> Data {
  let bytes = Data(blob)
  let limit = bytes.range(of: Data("stream".utf8))?.lowerBound ?? bytes.endIndex
  guard let key = bytes.range(of: Data("/Parent".utf8), in: bytes.startIndex..<limit) else { return bytes }
  var index = key.upperBound
  if index < bytes.endIndex, !pdfIsDelim(bytes[index]) { return bytes }
  func skipWS() {
    while index < bytes.endIndex, pdfIsWS(bytes[index]) { index += 1 }
  }
  func skipNumber() -> Bool {
    let start = index
    while index < bytes.endIndex, bytes[index].isASCIIDigit { index += 1 }
    return index > start
  }
  skipWS()
  guard skipNumber() else { return bytes }
  skipWS()
  guard skipNumber() else { return bytes }
  skipWS()
  guard index < bytes.endIndex, bytes[index] == UInt8(ascii: "R") else { return bytes }
  index += 1
  var out = Data(bytes[bytes.startIndex..<key.lowerBound])
  out.append(Data("/Parent \(parent) 0 R".utf8))
  out.append(bytes[index...])
  return out
}

private struct ParsedXref {
  var entries: [Int: Int]
  var root: Int?
  var prev: Int?
}

private func parseXref(_ data: Data, objectDelta: Int) -> ParsedXref? {
  var scan = PDFScan(data: data)
  guard scan.match("xref") else { return nil }
  var entries: [Int: Int] = [:]
  while true {
    scan.skip()
    if scan.match("trailer") { break }
    guard let start = scan.integer(), let count = scan.integer(), count >= 0, count < 1_000_000 else { return nil }
    for offset in 0..<count {
      guard let at = scan.integer(), scan.integer() != nil else { return nil }
      scan.skip()
      guard let kind = scan.pop() else { return nil }
      if kind == UInt8(ascii: "n") { entries[start + offset] = at + objectDelta }
    }
  }
  guard let trailerValue = scan.value(), case .dict(let trailer) = trailerValue else { return nil }
  return ParsedXref(entries: entries, root: pdfRef(trailer["Root"]), prev: pdfInt(trailer["Prev"]))
}

private func parseObject(_ data: Data) -> PDFVal? {
  var scan = PDFScan(data: data)
  guard scan.integer() != nil, scan.integer() != nil, scan.match("obj") else { return nil }
  return scan.value()
}

private func pdfRef(_ value: PDFVal?) -> Int? {
  if case .ref(let number) = value { return number }
  return nil
}

private func pdfInt(_ value: PDFVal?) -> Int? {
  if case .int(let number) = value { return number }
  return nil
}

private func pdfName(_ value: PDFVal?) -> String? {
  if case .name(let name) = value { return name }
  return nil
}

private func pdfArray(_ value: PDFVal?) -> [PDFVal]? {
  if case .array(let items) = value { return items }
  return nil
}

private func refs(in value: PDFVal, key: String?) -> [Int] {
  if let key, skippedPDFKeys.contains(key) { return [] }
  switch value {
  case .ref(let number):
    return [number]
  case .array(let items):
    return items.flatMap { refs(in: $0, key: key) }
  case .dict(let pairs):
    return pairs.flatMap { refs(in: $0.value, key: $0.key) }
  default:
    return []
  }
}

private enum PDFVal {
  case null
  case bool(Bool)
  case int(Int)
  case real
  case name(String)
  case string
  case ref(Int)
  indirect case array([PDFVal])
  indirect case dict([String: PDFVal])
}

private struct PDFScan {
  let data: Data
  var i: Int = 0

  init(data: Data) { self.data = Data(data) }

  mutating func skip() {
    while i < data.count {
      let byte = data[i]
      if byte == 0x25 {
        while i < data.count, data[i] != 0x0A, data[i] != 0x0D { i += 1 }
        continue
      }
      if pdfIsWS(byte) {
        i += 1
        continue
      }
      break
    }
  }

  mutating func match(_ text: String) -> Bool {
    skip()
    let raw = Array(text.utf8)
    guard i + raw.count <= data.count else { return false }
    for (offset, byte) in raw.enumerated() where data[i + offset] != byte { return false }
    let next = i + raw.count
    if let first = text.utf8.first, (65...90).contains(first) || (97...122).contains(first), next < data.count, !pdfIsDelim(data[next]) {
      return false
    }
    i = next
    return true
  }

  mutating func pop() -> UInt8? {
    guard i < data.count else { return nil }
    let byte = data[i]
    i += 1
    return byte
  }

  /// An integer, or nil. A real (the linearization version) is consumed so the
  /// scanner stays aligned, and reported as nil to the integer-only callers.
  mutating func integer() -> Int? {
    switch number() {
    case .some(.int(let value)):
      return value
    case .some(.real), .none:
      return nil
    }
  }

  private enum Number { case int(Int), real }

  private mutating func number() -> Number? {
    skip()
    let start = i
    if i < data.count, data[i] == UInt8(ascii: "+") || data[i] == UInt8(ascii: "-") { i += 1 }
    let digits = i
    var counted = 0
    while i < data.count, data[i].isASCIIDigit, counted < 10 {
      i += 1
      counted += 1
    }
    if i < data.count, data[i].isASCIIDigit {
      while i < data.count, data[i].isASCIIDigit { i += 1 }
      return nil
    }
    if i == digits {
      i = start
      return nil
    }
    let endInt = i
    var real = false
    if i < data.count, data[i] == UInt8(ascii: ".") {
      real = true
      i += 1
      while i < data.count, data[i].isASCIIDigit { i += 1 }
    }
    guard let value = Int(String(decoding: data[start..<endInt], as: UTF8.self)) else { return nil }
    return real ? .real : .int(value)
  }

  mutating func value() -> PDFVal? {
    skip()
    guard i < data.count else { return nil }
    let byte = data[i]
    if byte == UInt8(ascii: "/") { return .name(name()) }
    if byte == UInt8(ascii: "[") { return array() }
    if byte == UInt8(ascii: "(") {
      literal()
      return .string
    }
    if byte == UInt8(ascii: "<") {
      if i + 1 < data.count, data[i + 1] == UInt8(ascii: "<") { return dict() }
      hex()
      return .string
    }
    if match("null") { return .null }
    if match("true") { return .bool(true) }
    if match("false") { return .bool(false) }
    guard let first = number() else { return nil }
    guard case .int(let number) = first else { return .real }
    let after = i
    if let second = self.number(), case .int = second, match("R") { return .ref(number) }
    i = after
    return .int(number)
  }

  private mutating func name() -> String {
    if i < data.count, data[i] == UInt8(ascii: "/") { i += 1 }
    var out = ""
    while i < data.count, !pdfIsDelim(data[i]) {
      let byte = data[i]
      i += 1
      if byte == UInt8(ascii: "#"), i + 1 < data.count, let hi = hexDigit(data[i]), let lo = hexDigit(data[i + 1]) {
        out.append(Character(UnicodeScalar(UInt8(hi << 4 | lo))))
        i += 2
      } else {
        out.append(Character(UnicodeScalar(byte)))
      }
    }
    return out
  }

  private mutating func array() -> PDFVal? {
    guard pop() == UInt8(ascii: "[") else { return nil }
    var items: [PDFVal] = []
    while true {
      skip()
      if match("]") { return .array(items) }
      guard let item = value() else { return nil }
      items.append(item)
    }
  }

  private mutating func dict() -> PDFVal? {
    guard match("<<") else { return nil }
    var pairs: [String: PDFVal] = [:]
    while true {
      skip()
      if match(">>") { return .dict(pairs) }
      guard i < data.count, data[i] == UInt8(ascii: "/") else { return nil }
      let key = name()
      guard let item = value() else { return nil }
      pairs[key] = item
    }
  }

  private mutating func literal() {
    guard pop() == UInt8(ascii: "(") else { return }
    var depth = 1
    while i < data.count, depth > 0 {
      let byte = pop()
      if byte == UInt8(ascii: "\\") {
        _ = pop()
      } else if byte == UInt8(ascii: "(") {
        depth += 1
      } else if byte == UInt8(ascii: ")") {
        depth -= 1
      }
    }
  }

  private mutating func hex() {
    _ = pop()
    while i < data.count, data[i] != UInt8(ascii: ">") { i += 1 }
    if i < data.count { i += 1 }
  }
}

private func pdfIsWS(_ byte: UInt8) -> Bool {
  byte == 0x00 || byte == 0x09 || byte == 0x0A || byte == 0x0C || byte == 0x0D || byte == 0x20
}

private func pdfIsDelim(_ byte: UInt8) -> Bool {
  pdfIsWS(byte) || byte == UInt8(ascii: "(") || byte == UInt8(ascii: ")") || byte == UInt8(ascii: "<")
    || byte == UInt8(ascii: ">") || byte == UInt8(ascii: "[") || byte == UInt8(ascii: "]") || byte == UInt8(ascii: "{")
    || byte == UInt8(ascii: "}") || byte == UInt8(ascii: "/") || byte == UInt8(ascii: "%")
}

private func hexDigit(_ byte: UInt8) -> Int? {
  if byte.isASCIIDigit { return Int(byte - 48) }
  if (65...70).contains(byte) { return Int(byte - 55) }
  if (97...102).contains(byte) { return Int(byte - 87) }
  return nil
}

extension Data {
  fileprivate var read: (Range<Int>) -> Data? {
    { range in
      guard range.lowerBound >= 0, range.upperBound <= count else { return nil }
      let lower = startIndex + range.lowerBound
      let upper = startIndex + range.upperBound
      guard lower <= upper, upper <= endIndex else { return nil }
      return Data(self[lower..<upper])
    }
  }

  fileprivate var looksLikeXref: Bool {
    var scan = PDFScan(data: self)
    return scan.match("xref")
  }

  fileprivate var containsEndobj: Bool { range(of: Data("endobj".utf8)) != nil }

  fileprivate var hasClassicTrailer: Bool {
    guard starts(with: Data("%PDF-".utf8)), let marker = range(of: Data("startxref".utf8), options: .backwards),
      let at = asciiInt(from: marker.upperBound), at >= 0, at + 4 <= count
    else { return false }
    let start = startIndex + at
    return self[start..<start + 4] == Data("xref".utf8)
  }

  fileprivate func int(afterName name: String) -> Int? {
    let needle = Data("/\(name)".utf8)
    var from = startIndex
    while let found = range(of: needle, in: from..<endIndex) {
      let after = found.upperBound
      if after < endIndex, !pdfIsDelim(self[after]) {
        from = after
        continue
      }
      return asciiInt(from: after)
    }
    return nil
  }

  fileprivate func asciiInt(from index: Data.Index) -> Int? {
    var cursor = index
    while cursor < endIndex, pdfIsWS(self[cursor]) { cursor += 1 }
    var value = 0
    var digits = 0
    while cursor < endIndex, self[cursor].isASCIIDigit, digits < 10 {
      value = value * 10 + Int(self[cursor] - 48)
      cursor += 1
      digits += 1
    }
    return digits > 0 ? value : nil
  }
}

private extension UInt8 {
  var isASCIIDigit: Bool { (48...57).contains(self) }
}

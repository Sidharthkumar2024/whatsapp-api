// Turns a recording of the signed-in app into the finished film: places each
// captured picture on a plain background, moves the camera, and adds the captions.
//   swift compose.swift <timeline.json> <output.mp4> [bits per second]
// timeline.json is written by record-app.mjs.
import AVFoundation
import ImageIO

struct Shot: Decodable { let t: Double; let file: String }
struct Caption: Decodable { let t: Double; let file: String }
struct Move: Decodable { let t: Double; let zoom: Double; let x: Double; let y: Double }
struct Point: Decodable { let t: Double; let x: Double; let y: Double }
struct Film: Decodable { let length: Double; let shots: [Shot]; let captions: [Caption]; let camera: [Move]; let cursor: [Point]; let clicks: [Double] }

let args = CommandLine.arguments
let source = URL(fileURLWithPath: args[1])
let folder = source.deletingLastPathComponent()
let film = try JSONDecoder().decode(Film.self, from: Data(contentsOf: source))
let rate = Int(args.count > 3 ? args[3] : "2200000")!
let (width, height, fps) = (1920, 1080, 30)
let full = CGRect(x: 0, y: 0, width: width, height: height)
// The app window: 16:9, centred, with the caption band underneath.
let window = CGRect(x: 128, y: 116, width: 1664, height: 936)
let space = CGColorSpace(name: CGColorSpace.sRGB)!

func picture(_ name: String) throws -> CGImage {
  guard let file = CGImageSourceCreateWithURL(folder.appendingPathComponent(name) as CFURL, nil), let image = CGImageSourceCreateImageAtIndex(file, 0, nil) else { throw NSError(domain: "Unreadable picture " + name, code: 1) }
  return image
}
let captions = try film.captions.map { ($0.t, try picture($0.file)) }
func ease(_ value: Double) -> Double { let v = min(1, max(0, value)); return v * v * (3 - 2 * v) }
// The camera glides to each new position over 0.9 seconds.
func camera(_ time: Double) -> (Double, Double, Double) {
  var now = (1.0, 0.5, 0.5)
  for move in film.camera where move.t <= time {
    let part = ease((time - move.t) / 0.9)
    now = (now.0 + (move.zoom - now.0) * part, now.1 + (move.x - now.1) * part, now.2 + (move.y - now.2) * part)
  }
  return now
}

// The pointer is drawn here so it stays sharp and above dialogs. Positions are in 1280 by 720 page units.
func drawPointer(_ context: CGContext, at time: Double, step: Int, left: Double, bottom: Double, scale: Double) {
  guard step >= 0 else { return }
  let place = film.cursor[step]
  let x = left + place.x * scale, y = bottom + (720 - place.y) * scale
  if let press = film.clicks.last(where: { $0 <= time }), time - press < 0.45 {
    let part = (time - press) / 0.45, radius = 10 + 34 * part
    context.setStrokeColor(CGColor(colorSpace: space, components: [0.04, 0.52, 0.38, 0.8 * (1 - part)])!)
    context.setLineWidth(5)
    context.strokeEllipse(in: CGRect(x: x - radius, y: y - radius, width: radius * 2, height: radius * 2))
  }
  let shape = CGMutablePath()
  for (index, corner) in [(0.0, 0.0), (0.0, 33.0), (7.6, 26.0), (12.6, 37.6), (18.0, 35.2), (13.0, 24.0), (23.4, 23.4)].enumerated() {
    let spot = CGPoint(x: x + corner.0, y: y - corner.1)
    if index == 0 { shape.move(to: spot) } else { shape.addLine(to: spot) }
  }
  shape.closeSubpath()
  context.saveGState()
  context.setShadow(offset: CGSize(width: 0, height: -3), blur: 7, color: CGColor(gray: 0, alpha: 0.4))
  context.addPath(shape); context.setFillColor(CGColor(gray: 0.05, alpha: 1)); context.fillPath()
  context.restoreGState()
  context.addPath(shape); context.setStrokeColor(CGColor(gray: 1, alpha: 1)); context.setLineWidth(2.6); context.setLineJoin(.round); context.strokePath()
}

let output = URL(fileURLWithPath: args[2])
try? FileManager.default.removeItem(at: output)
let writer = try AVAssetWriter(outputURL: output, fileType: .mp4)
writer.shouldOptimizeForNetworkUse = true
let input = AVAssetWriterInput(mediaType: .video, outputSettings: [
  AVVideoCodecKey: AVVideoCodecType.h264, AVVideoWidthKey: width, AVVideoHeightKey: height,
  AVVideoColorPropertiesKey: [AVVideoColorPrimariesKey: AVVideoColorPrimaries_ITU_R_709_2, AVVideoTransferFunctionKey: AVVideoTransferFunction_ITU_R_709_2, AVVideoYCbCrMatrixKey: AVVideoYCbCrMatrix_ITU_R_709_2],
  AVVideoCompressionPropertiesKey: [AVVideoAverageBitRateKey: rate, AVVideoMaxKeyFrameIntervalKey: fps * 2, AVVideoProfileLevelKey: AVVideoProfileLevelH264HighAutoLevel]])
input.expectsMediaDataInRealTime = false
let adaptor = AVAssetWriterInputPixelBufferAdaptor(assetWriterInput: input, sourcePixelBufferAttributes: [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA, kCVPixelBufferWidthKey as String: width, kCVPixelBufferHeightKey as String: height])
writer.add(input); writer.startWriting(); writer.startSession(atSourceTime: .zero)

var shot = -1
var step = -1
var image: CGImage?
for index in 0..<Int(film.length * Double(fps)) {
  try autoreleasepool {
    let time = Double(index) / Double(fps)
    var wanted = max(shot, 0)
    while wanted + 1 < film.shots.count && film.shots[wanted + 1].t <= time { wanted += 1 }
    if wanted != shot { shot = wanted; image = try picture(film.shots[wanted].file) }
    while !input.isReadyForMoreMediaData { usleep(1000) }
    var buffer: CVPixelBuffer?
    CVPixelBufferPoolCreatePixelBuffer(nil, adaptor.pixelBufferPool!, &buffer)
    CVPixelBufferLockBaseAddress(buffer!, [])
    let context = CGContext(data: CVPixelBufferGetBaseAddress(buffer!), width: width, height: height, bitsPerComponent: 8, bytesPerRow: CVPixelBufferGetBytesPerRow(buffer!), space: space, bitmapInfo: CGImageAlphaInfo.noneSkipFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue)!
    context.interpolationQuality = .high
    context.setFillColor(CGColor(colorSpace: space, components: [0.031, 0.165, 0.122, 1])!)
    context.fill(full)
    let (zoom, x, y) = camera(time)
    let size = CGSize(width: window.width * zoom, height: window.height * zoom)
    let left = min(window.minX, max(window.maxX - size.width, window.midX - size.width * x))
    let bottom = min(window.minY, max(window.maxY - size.height, window.midY - size.height * (1 - y)))
    context.saveGState()
    context.addPath(CGPath(roundedRect: window, cornerWidth: 16, cornerHeight: 16, transform: nil))
    context.clip()
    context.draw(image!, in: CGRect(origin: CGPoint(x: left, y: bottom), size: size))
    while step + 1 < film.cursor.count && film.cursor[step + 1].t <= time { step += 1 }
    drawPointer(context, at: time, step: step, left: Double(left), bottom: Double(bottom), scale: Double(size.width) / 1280)
    context.restoreGState()
    if let current = captions.lastIndex(where: { $0.0 <= time }) {
      let shown = ease((time - captions[current].0) / 0.35)
      if current > 0 && shown < 1 { context.setAlpha(1 - shown); context.draw(captions[current - 1].1, in: full) }
      context.setAlpha(shown); context.draw(captions[current].1, in: full); context.setAlpha(1)
    }
    CVPixelBufferUnlockBaseAddress(buffer!, [])
    if !adaptor.append(buffer!, withPresentationTime: CMTime(value: Int64(index), timescale: Int32(fps))) { throw writer.error ?? NSError(domain: "Could not add frame", code: 2) }
  }
}
input.markAsFinished()
let done = DispatchSemaphore(value: 0)
writer.finishWriting { done.signal() }
done.wait()
print(writer.status == .completed ? "saved \(film.length) seconds from \(film.shots.count) pictures" : "failed: \(String(describing: writer.error))")

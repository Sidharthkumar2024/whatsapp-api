// Writes an original background track for the product film, then joins it to
// the video without encoding the picture again. Every sound is made here from
// sine waves and noise, so there is nothing to license.
// With a timeline, the narration is mixed in and the music drops while it speaks.
// Usage: swift music.swift film.mp4 output.mp4 [timeline.json]
import AVFoundation

let args = CommandLine.arguments
guard args.count == 3 || args.count == 4 else { fatalError("Usage: music.swift film.mp4 output.mp4 [timeline.json]") }
let film = AVURLAsset(url: URL(fileURLWithPath: args[1]))
let length = CMTimeGetSeconds(film.duration)
let rate = 44100.0
let frames = Int(length * rate)
var left = [Float](repeating: 0, count: frames), right = left
var wet = left

let beat = 60.0 / 96.0, bar = beat * 4
let hz = { (note: Int) in 440 * pow(2, Double(note - 69) / 12) }
// Dmaj9, Bm7, Gmaj7, A6 and a second turn with Em7.
let chords: [[Int]] = [[50, 57, 61, 64, 66], [47, 57, 59, 62, 66], [43, 55, 59, 62, 66], [45, 57, 61, 64, 66], [50, 57, 61, 64, 69], [47, 57, 59, 62, 64], [40, 55, 59, 62, 66], [45, 55, 59, 62, 64]]
let tune: [[Int?]] = [[78, nil, nil, 76, nil, 74, nil, nil], [nil, nil, 73, 74, nil, nil, 69, nil], [71, nil, nil, 74, nil, 78, nil, nil], [nil, 76, nil, nil, 73, nil, nil, nil]]

/// Adds one note. `shape` gets the time since the start and returns the sample.
func add(at start: Double, for time: Double, pan: Double, echo: Double, _ shape: (Double) -> Double) {
  let first = Int(start * rate); guard first < frames else { return }
  let l = Float(cos((pan + 1) * .pi / 4)), r = Float(sin((pan + 1) * .pi / 4))
  for i in 0..<min(Int(time * rate), frames - first) {
    let value = Float(shape(Double(i) / rate))
    left[first + i] += value * l; right[first + i] += value * r; wet[first + i] += value * Float(echo)
  }
}
func ramp(_ t: Double, _ up: Double, _ total: Double, _ down: Double) -> Double { min(1, t / up) * min(1, max(0, (total - t) / down)) }

var seed: UInt64 = 7
func noise() -> Double { seed = seed &* 6364136223846793005 &+ 1442695040888963407; return Double(Int64(bitPattern: seed) >> 32) / 2147483648 }

let bars = Int(ceil(length / bar))
for index in 0..<bars {
  let start = Double(index) * bar, chord = chords[index % 8]
  let intro = index < 4, outro = index >= bars - 4
  let calm = index % 16 >= 12          // Four quiet bars in every sixteen.
  for (n, note) in chord.dropFirst().enumerated() { // Soft pad.
    let f = hz(note), total = bar + 0.9
    add(at: start, for: total, pan: Double(n) * 0.4 - 0.6, echo: 0.5) { t in
      ramp(t, 0.7, total, 1.1) * 0.022 * (sin(2 * .pi * f * t) + sin(2 * .pi * f * 1.003 * t) + 0.25 * sin(4 * .pi * f * t)) }
  }
  if !intro { for (at, gain) in [(0.0, 1.0), (2.5, 0.65)] { // Round bass.
    let f = hz(chord[0] - (chord[0] > 47 ? 12 : 0)), total = beat * 1.4
    add(at: start + at * beat, for: total, pan: 0, echo: 0) { t in ramp(t, 0.012, total, 0.25) * exp(-t * 1.7) * 0.15 * gain * (sin(2 * .pi * f * t) + 0.35 * sin(4 * .pi * f * t)) } } }
  for step in 0..<8 where !(calm && step % 2 == 1) { // Plucked pattern.
    let note = chord[1 + [0, 2, 1, 3, 2, 1, 3, 2][step]] + 12, f = hz(note)
    add(at: start + Double(step) * beat / 2 + (step % 2 == 1 ? 0.018 : 0), for: 1.1, pan: step % 2 == 0 ? -0.35 : 0.35, echo: 0.7) { t in
      min(1, t / 0.004) * exp(-t * 5.5) * (step % 4 == 0 ? 0.075 : 0.05) * (sin(2 * .pi * f * t) + 0.3 * exp(-t * 9) * sin(6 * .pi * f * t)) }
  }
  if index >= 8 && !calm && !outro { for (step, note) in tune[index % 4].enumerated() { // Bell tune.
    guard let note else { continue }; let f = hz(note)
    add(at: start + Double(step) * beat / 2, for: 1.8, pan: 0.15, echo: 1) { t in min(1, t / 0.006) * exp(-t * 3.2) * 0.05 * (sin(2 * .pi * f * t) + 0.22 * exp(-t * 6) * sin(2 * .pi * f * 3.01 * t)) } } }
  if !intro && !outro { for step in 0..<8 { // Light drums.
    let at = start + Double(step) * beat / 2
    if step == 0 || step == 4 || (step == 5 && index % 2 == 1) { add(at: at, for: 0.28, pan: 0, echo: 0) { t in exp(-t * 15) * 0.2 * sin(2 * .pi * (48 * t + 3.4 * (1 - exp(-t * 26)))) } }
    if !calm && (step == 2 || step == 6) { var last = 0.0; add(at: at, for: 0.16, pan: 0.1, echo: 0.4) { t in let n = noise(); let v = n - last; last = n; return exp(-t * 30) * 0.03 * v } }
    var last = 0.0; add(at: at + (step % 2 == 1 ? 0.018 : 0), for: 0.07, pan: -0.25, echo: 0) { t in let n = noise(); let v = n - last; last = n; return exp(-t * 75) * (step % 2 == 1 ? 0.018 : 0.009) * v }
  } }
}

// A small room: four feedback delays for each side.
for (side, taps) in [[1557, 1973, 2467, 3011], [1617, 2053, 2399, 3163]].enumerated() {
  var room = [Float](repeating: 0, count: frames)
  for tap in taps { var line = [Float](repeating: 0, count: tap), dull: Float = 0
    for i in 0..<frames { let out = line[i % tap]; dull = dull * 0.45 + out * 0.55; line[i % tap] = wet[i] + dull * 0.8; room[i] += out * 0.1 } }
  for i in 0..<frames { if side == 0 { left[i] += room[i] } else { right[i] += room[i] } }
}
var peak: Float = 0
for i in 0..<frames {
  let t = Double(i) / rate, fade = Float(min(1, t / 1.5) * min(1, max(0, (length - t) / 4)))
  left[i] = tanh(left[i] * fade * 1.15); right[i] = tanh(right[i] * fade * 1.15); peak = max(peak, abs(left[i]), abs(right[i]))
}
let gain = Float(0.5) / peak // Quiet enough to sit behind the pictures.
for i in 0..<frames { left[i] *= gain; right[i] *= gain }

// Narration: 44.1 kHz single channel files, placed at their times.
struct Voice: Decodable { let t: Double; let file: String }
struct Timeline: Decodable { let voices: [Voice] }
if args.count == 4 {
  let voices = try JSONDecoder().decode(Timeline.self, from: Data(contentsOf: URL(fileURLWithPath: args[3]))).voices
  var speech = [Float](repeating: 0, count: frames), speaking = [Float](repeating: 0, count: frames)
  for voice in voices {
    let file = try AVAudioFile(forReading: URL(fileURLWithPath: voice.file))
    guard file.processingFormat.sampleRate == rate else { fatalError("Narration must be 44.1 kHz: " + voice.file) }
    let part = AVAudioPCMBuffer(pcmFormat: file.processingFormat, frameCapacity: AVAudioFrameCount(file.length))!
    try file.read(into: part)
    let first = Int(voice.t * rate), count = min(Int(part.frameLength), frames - first)
    guard count > 0 else { continue }
    for i in 0..<count { speech[first + i] += part.floatChannelData![0][i]; speaking[first + i] = 1 }
  }
  let loudest = speech.reduce(Float(0)) { max($0, abs($1)) }
  var level: Float = 1
  for i in 0..<frames {
    let wanted: Float = speaking[min(frames - 1, i + Int(rate * 0.2))] > 0 ? 0.22 : 0.6
    level += (wanted - level) * (wanted < level ? 0.00012 : 0.00004)
    let voice = speech[i] / max(loudest, 0.001) * 0.85
    left[i] = max(-0.98, min(0.98, left[i] * level + voice)); right[i] = max(-0.98, min(0.98, right[i] * level + voice))
  }
}

let sound = FileManager.default.temporaryDirectory.appendingPathComponent("film-music-\(ProcessInfo.processInfo.processIdentifier).m4a")
let format = AVAudioFormat(standardFormatWithSampleRate: rate, channels: 2)!
do {
  let file = try AVAudioFile(forWriting: sound, settings: [AVFormatIDKey: kAudioFormatMPEG4AAC, AVSampleRateKey: rate, AVNumberOfChannelsKey: 2, AVEncoderBitRateKey: 128_000])
  let buffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: AVAudioFrameCount(frames))!
  buffer.frameLength = AVAudioFrameCount(frames)
  var power = 0.0
  for i in 0..<frames { buffer.floatChannelData![0][i] = left[i]; buffer.floatChannelData![1][i] = right[i]; power += Double(left[i] * left[i]) }
  try file.write(from: buffer)
  print("average level \(Int(10 * log10(power / Double(frames)))) dB")
}
let mix = AVMutableComposition()
let whole = CMTimeRange(start: .zero, duration: film.duration)
let audio = AVURLAsset(url: sound)
try mix.addMutableTrack(withMediaType: .video, preferredTrackID: kCMPersistentTrackID_Invalid)!.insertTimeRange(whole, of: film.tracks(withMediaType: .video)[0], at: .zero)
try mix.addMutableTrack(withMediaType: .audio, preferredTrackID: kCMPersistentTrackID_Invalid)!.insertTimeRange(CMTimeRange(start: .zero, duration: min(film.duration, audio.duration)), of: audio.tracks(withMediaType: .audio)[0], at: .zero)
let output = URL(fileURLWithPath: args[2])
try? FileManager.default.removeItem(at: output)
let export = AVAssetExportSession(asset: mix, presetName: AVAssetExportPresetPassthrough)!
export.outputURL = output; export.outputFileType = .mp4; export.shouldOptimizeForNetworkUse = true
let done = DispatchSemaphore(value: 0)
export.exportAsynchronously { done.signal() }
done.wait()
try? FileManager.default.removeItem(at: sound)
print(export.status == .completed ? "saved" : "failed: \(String(describing: export.error))")
